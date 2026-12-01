// Checkout and payment finalisation.
//
// payment_orders.status: CREATED → PAID | EXPIRED | SUPERSEDED | AMOUNT_MISMATCH
// payment_orders.purpose: (none) = plan subscription, "CREDITS" = AI credit pack,
// "ADDON" = pharmacist seats / linked pharmacy / renewals of those
// finalizeOrder() is the only place that activates a paid plan. It always
// re-reads the order from Cashfree, checks the amount against our snapshot,
// and flips the status atomically, so webhook + return page + reconcile can
// all call it concurrently without double-activating.
const crypto = require("crypto");
const { BillingError } = require("./errors");
const pricing = require("./pricing");
const promos = require("./promos");
const subscriptions = require("./subscriptions");
const cashfree = require("./cashfree");
const creditConfig = require("../credits/config");
const creditWallet = require("../credits/wallet");
const invoices = require("./invoices");
const gst = require("./gst");
const features = require("../access/features");

const ORDER_TTL_MS = 30 * 60 * 1000;

const newOrderId = () => `dd_${Date.now().toString(36)}_${crypto.randomBytes(6).toString("hex")}`;

const trimUrl = (u) => (u || "").replace(/\/+$/, "");

// A 10-digit Indian mobile (Cashfree needs one), from "+91 98765 43210",
// "098765...", etc. Returns null when it isn't one.
const normalizePhone = (v) => {
  let d = String(v || "").replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
};
const customerPhone = (mobile) => {
  const digits = normalizePhone(mobile);
  if (!digits) throw new BillingError("PHONE_REQUIRED", "Enter a 10-digit mobile number for this payment", 400);
  return digits;
};

/**
 * Buyer details for the GST invoice. `input` comes from the checkout request
 * and is validated here; missing fields fall back to what the account saved
 * last time. Returns the profile to snapshot on the order.
 */
async function billingProfile(db, pharmacy, input, user = null) {
  const saved = pharmacy.billing_profile || {};
  const merged = { ...saved, ...(input || {}) };
  // Payment contact: what was typed at checkout, else last time's, else the profile's
  const phone = normalizePhone(input?.phone) || (input?.phone ? null : normalizePhone(saved.phone) || normalizePhone(user?.mobile));
  if (!phone) throw new BillingError("PHONE_REQUIRED", "Enter a 10-digit mobile number for this payment", 400);
  const gstin = merged.gstin ? gst.normalizeGstin(merged.gstin) : "";
  if (gstin && !gst.isValidGstin(gstin)) throw new BillingError("INVALID_GSTIN", "That GSTIN doesn't look right. Check it, or leave it empty.");
  let stateCode = gstin ? gstin.slice(0, 2) : String(merged.state_code || "");
  if (!stateCode && pharmacy.gst_no && gst.isValidGstin(pharmacy.gst_no)) stateCode = gst.normalizeGstin(pharmacy.gst_no).slice(0, 2);
  if (!gst.stateName(stateCode)) throw new BillingError("STATE_REQUIRED", "Choose your state for the GST invoice", 400);
  const clean = (v, n) => String(v || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);
  const profile = {
    legal_name: clean(merged.legal_name, 120) || pharmacy.name || "",
    gstin: gstin || null,
    state_code: stateCode,
    address: clean(merged.address, 300) || pharmacy.location || "",
    phone,
  };
  await db.collection("pharmacies").updateOne({ id: pharmacy.id }, { $set: { billing_profile: { ...profile, updated_at: new Date() } } });
  return profile;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Unused value of the current paid plan, for moving to a different plan or a
 * custom package: what was paid before GST x unused days / days bought. null for
 * trials, free grants, the same plan (its days carry over instead) and lapsed plans.
 */
function upgradeCredit(current, targetCode, now = new Date()) {
  if (!subscriptions.isActive(current, now) || current.kind !== "PAID") return null;
  if (current.plan === targetCode && targetCode !== "CUSTOM") return null;
  const ends = new Date(current.ends_at).getTime();
  const starts = new Date(current.starts_at || now).getTime();
  const span = Math.max(1, Math.round((ends - starts) / DAY_MS));
  const term = current.term_days || span;
  const paidDays = current.paid_days || span;
  const daysLeft = Math.min(paidDays, Math.max(0, Math.floor((ends - now.getTime()) / DAY_MS)));
  const gstPct = current.gst_percent ?? 18;
  const paid = current.taxable_paise ?? Math.round(((current.amount_paise || 0) * 100) / (100 + gstPct));
  if (!(paid > 0) || !(daysLeft > 0)) return null;
  return {
    from_plan: current.plan,
    from_name: current.plan === "CUSTOM" ? current.package?.name || "Custom package" : null,
    days_left: daysLeft,
    term_days: term,
    paid_taxable_paise: paid,
    credit_paise: Math.floor((paid * daysLeft) / term),
  };
}

async function planContext(db, { pharmacy, planCode, promoCode, allowOwnReservation = false }) {
  const plan = await pricing.requireActivePlan(db, planCode);
  const current = pharmacy.subscription || null;

  if (subscriptions.isActive(current) && current.kind === "PAID" && current.plan !== plan.code) {
    const currentPlan = await pricing.getPlan(db, current.plan);
    if (currentPlan && plan.rank < currentPlan.rank) {
      throw new BillingError(
        "DOWNGRADE_NOT_ALLOWED",
        `You're on ${currentPlan.name} until ${new Date(current.ends_at).toLocaleDateString("en-IN")}. You can move to a lower plan after it ends.`
      );
    }
  }

  let promo = null;
  if (promoCode) {
    promo = await promos.findUsable(db, promoCode, { pharmacyId: pharmacy.id, allowOwnReservation });
    promos.assertDiscountFor(promo, plan.code);
  }

  const offer = await pricing.getOffer(db);
  const gstPercent = await pricing.getGstPercent(db);
  const up = upgradeCredit(current, plan.code);
  if (up) up.from_name = up.from_name || (await pricing.getPlan(db, up.from_plan))?.name || up.from_plan;
  const breakdown = pricing.priceBreakdown(plan, offer, promo, new Date(), gstPercent, up);
  // An upgrade takes the unused value off the price; otherwise unused days carry over
  const credit = up ? breakdown.upgrade_credit.extra_days : subscriptions.creditDays(current, plan);
  return { plan, promo, breakdown, credit, upgrade: !!up };
}

// A custom package from a PACKAGE code: its own price, length and features
async function packageContext(db, { pharmacy, promoCode, allowOwnReservation = false }) {
  if (!promoCode) throw new BillingError("INVALID_CODE", "Enter your package code");
  const promo = await promos.findUsable(db, promoCode, { pharmacyId: pharmacy.id, allowOwnReservation });
  promos.assertPackage(promo);
  const pkg = promo.package;
  const plan = {
    code: "CUSTOM",
    name: pkg.name,
    rank: 0,
    price_paise: pkg.price_paise,
    duration_days: pkg.duration_days,
    package: { name: pkg.name, description: pkg.description || "", rules: features.cleanRules(pkg.rules), code: promo.code },
  };
  const current = pharmacy.subscription || null;
  const gstPercent = await pricing.getGstPercent(db);
  const up = upgradeCredit(current, "CUSTOM");
  if (up) up.from_name = up.from_name || (await pricing.getPlan(db, up.from_plan))?.name || up.from_plan;
  // The package price is fixed by DavaDesk: no store-wide offer on top
  const breakdown = pricing.priceBreakdown(plan, null, null, new Date(), gstPercent, up);
  const credit = up ? breakdown.upgrade_credit.extra_days : 0;
  return { plan, promo, breakdown, credit, upgrade: !!up };
}

const contextFor = (db, { pharmacy, planCode, promoCode, packageCode, allowOwnReservation = false }) =>
  packageCode ? packageContext(db, { pharmacy, promoCode: packageCode, allowOwnReservation }) : planContext(db, { pharmacy, planCode, promoCode, allowOwnReservation });

function quoteView(plan, breakdown, credit) {
  return {
    plan: { code: plan.code, name: plan.name, duration_days: plan.duration_days },
    ...(plan.package ? { package: { name: plan.package.name, description: plan.package.description, code: plan.package.code, includes: features.describeRules(plan.package.rules), includes_ai: features.has(features.resolve({ subscription: { plan: "CUSTOM", package: plan.package } }), "ai") } } : {}),
    ...breakdown,
    credit_days: credit,
    total_days: plan.duration_days + credit,
  };
}

async function quote(db, { pharmacy, planCode, promoCode, packageCode = null }) {
  const { plan, breakdown, credit } = await contextFor(db, { pharmacy, planCode, promoCode, packageCode, allowOwnReservation: true });
  return quoteView(plan, breakdown, credit);
}

// A new checkout replaces an unfinished one of the same kind (plan or credits)
async function supersedeOpenOrders(db, pharmacyId, purpose = null) {
  const open = await db
    .collection("payment_orders")
    .find({ pharmacy_id: pharmacyId, status: "CREATED", purpose: purpose ? purpose : { $nin: ["CREDITS", "ADDON"] } }, { projection: { order_id: 1 } })
    .toArray();
  for (const o of open) {
    const res = await db
      .collection("payment_orders")
      .updateOne({ order_id: o.order_id, status: "CREATED" }, { $set: { status: "SUPERSEDED", updated_at: new Date() } });
    if (res.modifiedCount) await promos.releaseForOrder(db, o.order_id);
  }
}

async function createCheckout(db, { user, pharmacy, planCode, promoCode, packageCode = null, billing = null }) {
  if (user.role !== "ADMIN") {
    throw new BillingError("OWNER_ONLY", "Only the pharmacy admin can manage the subscription", 403);
  }
  // Validate cheaply first (own pending reservation allowed), then release
  // any open checkout so its reserved code can be claimed again here.
  await contextFor(db, { pharmacy, planCode, promoCode, packageCode, allowOwnReservation: true });
  await supersedeOpenOrders(db, pharmacy.id);
  const { plan, promo, breakdown, credit, upgrade } = await contextFor(db, { pharmacy, planCode, promoCode, packageCode });
  const profile = breakdown.amount_paise > 0 ? await billingProfile(db, pharmacy, billing, user) : null;
  const phone = profile?.phone || null;

  const now = new Date();
  const orderId = newOrderId();
  const order = {
    order_id: orderId,
    pharmacy_id: pharmacy.id,
    user_id: user.id,
    plan: plan.code,
    plan_snapshot: { code: plan.code, name: plan.name, price_paise: plan.price_paise, duration_days: plan.duration_days, rank: plan.rank, ...(plan.package ? { package: plan.package } : {}) },
    pricing: breakdown,
    tax: { gst_percent: breakdown.gst_percent, gst_paise: breakdown.gst_paise, taxable_paise: breakdown.taxable_paise },
    billing_profile: profile,
    account_id: pharmacy.id,
    amount_paise: breakdown.amount_paise,
    credit_days_quoted: credit,
    // An upgrade's credit is already off the price: no day credit on activation
    credit_mode: upgrade ? "none" : "days",
    upgrade_from: upgrade ? breakdown.upgrade_credit.from_plan : null,
    promo_code: promo?.code || null,
    status: "CREATED",
    gateway: breakdown.amount_paise > 0 ? "CASHFREE" : "NONE",
    created_at: now,
    updated_at: now,
    expires_at: new Date(now.getTime() + ORDER_TTL_MS),
  };
  await db.collection("payment_orders").insertOne(order);

  try {
    if (promo) await promos.reserve(db, promo, { pharmacyId: pharmacy.id, userId: user.id, orderId });
  } catch (err) {
    await db.collection("payment_orders").updateOne({ order_id: orderId }, { $set: { status: "SUPERSEDED", updated_at: new Date() } });
    throw err;
  }

  // 100% discount: nothing to collect, activate straight away.
  if (breakdown.amount_paise === 0) {
    const result = await settlePaid(db, order, { source: "FREE_CHECKOUT", paymentId: null });
    return { order_id: orderId, free: true, status: "PAID", subscription: result.subscription };
  }

  try {
    const cf = await cashfree.createOrder({
      orderId,
      amountPaise: breakdown.amount_paise,
      customer: { customer_id: user.id, customer_email: user.email, customer_phone: phone, customer_name: user.name || undefined },
      returnUrl: `${trimUrl(process.env.FRONTEND_URL)}/payment-success?order_id={order_id}`,
      notifyUrl: process.env.BACKEND_URL ? `${trimUrl(process.env.BACKEND_URL)}/api/webhook/cashfree` : undefined,
      tags: { plan: plan.code, pharmacy_id: pharmacy.id },
      expiresAt: order.expires_at,
    });
    await db.collection("payment_orders").updateOne(
      { order_id: orderId },
      { $set: { cf_order_id: cf.cf_order_id, payment_session_id: cf.payment_session_id, updated_at: new Date() } }
    );
    return {
      order_id: orderId,
      free: false,
      payment_session_id: cf.payment_session_id,
      mode: cashfree.mode(),
      amount_paise: breakdown.amount_paise,
    };
  } catch (err) {
    console.error("[Billing] Cashfree create order failed:", err.response?.data || err.message);
    await db.collection("payment_orders").updateOne(
      { order_id: orderId },
      { $set: { status: "GATEWAY_ERROR", gateway_error: err.response?.data?.message || err.message, updated_at: new Date() } }
    );
    await promos.releaseForOrder(db, orderId);
    throw new BillingError("GATEWAY_ERROR", "Could not start the payment. Please try again in a moment.", 502);
  }
}

// The account's saved invoice details, if any (credit packs don't ask again)
async function savedProfile(db, pharmacy) {
  const accountId = pharmacy.account_id || pharmacy.id;
  const acc = accountId === pharmacy.id ? pharmacy : await db.collection("pharmacies").findOne({ id: accountId }, { projection: { billing_profile: 1 } });
  return acc?.billing_profile || null;
}

// Checkout for an AI credit pack. The pack (price and credits) is snapshotted
// on the order, so later price changes don't affect a payment in flight.
async function createCreditCheckout(db, { user, pharmacy, packId, billing = null }) {
  if (user.role !== "ADMIN") throw new BillingError("OWNER_ONLY", "Only the pharmacy admin can buy credits. Ask your admin to top up.", 403);
  // Credits are only of use with AI in the plan
  const aiOk = await require("../access/entitlements").allows(db, pharmacy.account_id || pharmacy.id, "ai.credits.use");
  if (!aiOk.ok) throw new BillingError("FEATURE_LOCKED", aiOk.body.detail, 403);
  const cfg = await creditConfig.getConfig(db);
  const pack = (cfg.packs || []).find((p) => p.id === packId && p.active !== false);
  if (!pack) throw new BillingError("PACK_NOT_FOUND", "That credit pack isn't available any more. Refresh and pick another.", 404);
  if (!(pack.price_paise >= 100)) throw new BillingError("PACK_NOT_FOUND", "That credit pack isn't available", 404);
  // Credits are invoiced to the account (linked pharmacies use the main one's details)
  const accountId = pharmacy.account_id || pharmacy.id;
  const account = accountId === pharmacy.id ? pharmacy : await db.collection("pharmacies").findOne({ id: accountId });
  const profile = await billingProfile(db, account, billing, user);
  const phone = profile.phone;
  await supersedeOpenOrders(db, pharmacy.id, "CREDITS");

  const now = new Date();
  const orderId = newOrderId();
  const creditsGiven = creditConfig.packCredits(cfg, pack);
  const order = {
    order_id: orderId,
    purpose: "CREDITS",
    pharmacy_id: pharmacy.id,
    user_id: user.id,
    plan: null,
    pack_snapshot: { id: pack.id, label: pack.label, price_paise: pack.price_paise, credits: creditsGiven, bonus_credits: pack.bonus_credits || 0, gst_percent: cfg.gst_percent },
    account_id: pharmacy.account_id || pharmacy.id,
    billing_profile: profile,
    amount_paise: pack.price_paise,
    status: "CREATED",
    gateway: "CASHFREE",
    created_at: now,
    updated_at: now,
    expires_at: new Date(now.getTime() + ORDER_TTL_MS),
  };
  await db.collection("payment_orders").insertOne(order);
  try {
    const cf = await cashfree.createOrder({
      orderId,
      amountPaise: pack.price_paise,
      customer: { customer_id: user.id, customer_email: user.email, customer_phone: phone, customer_name: user.name || undefined },
      returnUrl: `${trimUrl(process.env.FRONTEND_URL)}/payment-success?order_id={order_id}`,
      notifyUrl: process.env.BACKEND_URL ? `${trimUrl(process.env.BACKEND_URL)}/api/webhook/cashfree` : undefined,
      tags: { purpose: "CREDITS", pack: pack.id, pharmacy_id: pharmacy.id },
      expiresAt: order.expires_at,
    });
    await db.collection("payment_orders").updateOne(
      { order_id: orderId },
      { $set: { cf_order_id: cf.cf_order_id, payment_session_id: cf.payment_session_id, updated_at: new Date() } }
    );
    return { order_id: orderId, payment_session_id: cf.payment_session_id, mode: cashfree.mode(), amount_paise: pack.price_paise, credits: creditsGiven };
  } catch (err) {
    console.error("[Billing] Cashfree create order (credits) failed:", err.response?.data || err.message);
    await db.collection("payment_orders").updateOne(
      { order_id: orderId },
      { $set: { status: "GATEWAY_ERROR", gateway_error: err.response?.data?.message || err.message, updated_at: new Date() } }
    );
    throw new BillingError("GATEWAY_ERROR", "Could not start the payment. Please try again in a moment.", 502);
  }
}

// Start a Cashfree order for an order row already inserted
async function openGatewayOrder(db, order, user, tags) {
  const phone = order.billing_profile?.phone || customerPhone(user.mobile);
  try {
    const cf = await cashfree.createOrder({
      orderId: order.order_id,
      amountPaise: order.amount_paise,
      customer: { customer_id: user.id, customer_email: user.email, customer_phone: phone, customer_name: user.name || undefined },
      returnUrl: `${trimUrl(process.env.FRONTEND_URL)}/payment-success?order_id={order_id}`,
      notifyUrl: process.env.BACKEND_URL ? `${trimUrl(process.env.BACKEND_URL)}/api/webhook/cashfree` : undefined,
      tags,
      expiresAt: order.expires_at,
    });
    await db.collection("payment_orders").updateOne(
      { order_id: order.order_id },
      { $set: { cf_order_id: cf.cf_order_id, payment_session_id: cf.payment_session_id, updated_at: new Date() } }
    );
    return { order_id: order.order_id, free: false, payment_session_id: cf.payment_session_id, mode: cashfree.mode(), amount_paise: order.amount_paise };
  } catch (err) {
    console.error("[Billing] Cashfree create order failed:", err.response?.data || err.message);
    await db.collection("payment_orders").updateOne(
      { order_id: order.order_id },
      { $set: { status: "GATEWAY_ERROR", gateway_error: err.response?.data?.message || err.message, updated_at: new Date() } }
    );
    throw new BillingError("GATEWAY_ERROR", "Could not start the payment. Please try again in a moment.", 502);
  }
}

// Add a paid credit pack to the wallet (idempotent on the order)
async function settleCredits(db, order, { source, paymentId }) {
  const snap = order.pack_snapshot;
  const r = await creditWallet.credit(db, order.pharmacy_id, {
    milli: creditWallet.toMilli(snap.credits),
    type: "PURCHASE",
    ref: `order:${order.order_id}`,
    userId: order.user_id,
    note: `${snap.label} pack: ${snap.credits} credits`,
    meta: { order_id: order.order_id, payment_id: paymentId, source, price_paise: snap.price_paise },
  });
  await db.collection("payment_orders").updateOne(
    { order_id: order.order_id },
    { $set: { status: "PAID", activated: true, paid_at: order.paid_at || new Date(), payment_id: paymentId, finalized_by: source, updated_at: new Date() } }
  );
  return { wallet: r.wallet };
}

// Activate the plan for a paid order (idempotent; safe to retry).
async function settlePaid(db, order, { source, paymentId }) {
  let result;
  if (order.purpose === "CREDITS") result = await settleCredits(db, order, { source, paymentId });
  else if (order.purpose === "ADDON") result = await require("./addons").settle(db, order, { source, paymentId });
  else result = await settlePlan(db, order, { source, paymentId });
  await afterSettle(db, { ...order, payment_id: paymentId || order.payment_id || null, paid_at: order.paid_at || new Date() }, result);
  return result;
}

// Invoice and receipt email. Never fails the settlement: the cron retries.
async function afterSettle(db, order, result) {
  if (!(order.amount_paise > 0)) {
    if (!order.purpose) require("./receipts").sendPaymentEmail(db, order, null, result).catch((err) => console.warn("[Billing] receipt email failed:", err.message));
    return;
  }
  let invoice = null;
  try {
    invoice = await invoices.createForOrder(db, order);
  } catch (err) {
    console.error(`[Billing] Invoice for ${order.order_id} failed:`, err);
    return;
  }
  require("./receipts")
    .sendPaymentEmail(db, order, invoice, result)
    .catch((err) => console.warn(`[Billing] receipt email for ${order.order_id} failed:`, err.message));
}

async function settlePlan(db, order, { source, paymentId }) {
  const snap = order.plan_snapshot;
  const up = order.pricing?.upgrade_credit || null;
  const result = await subscriptions.activate(db, {
    pharmacyId: order.pharmacy_id,
    plan: { code: snap.code, price_paise: snap.price_paise, duration_days: snap.duration_days, ...(snap.package ? { package: snap.package } : {}) },
    // Credit worth more than the new price comes as extra days
    days: snap.duration_days + (order.credit_mode === "none" && up ? up.extra_days || 0 : 0),
    creditMode: order.credit_mode === "none" ? "none" : "days",
    kind: "PAID",
    sourceRef: `order:${order.order_id}`,
    amountPaise: order.amount_paise,
    // The term's value before GST, the credit included: what a later move credits
    taxablePaise: (order.pricing?.taxable_paise ?? order.amount_paise) + (up?.applied_paise || 0),
    gstPercent: order.pricing?.gst_percent ?? 18,
    actor: { user_id: order.user_id },
    meta: { order_id: order.order_id, payment_id: paymentId, source, promo_code: order.promo_code },
  });
  await promos.markRedeemedForOrder(db, order.order_id);
  await db.collection("payment_orders").updateOne(
    { order_id: order.order_id },
    { $set: { status: "PAID", activated: true, paid_at: order.paid_at || new Date(), payment_id: paymentId, finalized_by: source, updated_at: new Date() } }
  );
  return result;
}

/**
 * Bring our order in line with Cashfree. Returns { status, plan, subscription? }.
 * status: PAID | PENDING | FAILED | EXPIRED | NOT_FOUND
 */
async function finalizeOrder(db, orderId, { source }) {
  const order = await db.collection("payment_orders").findOne({ order_id: orderId });
  if (!order) return { status: "NOT_FOUND" };
  const kind = { purpose: order.purpose || "PLAN", credits: order.pack_snapshot?.credits || null };
  if (order.status === "PAID" && order.activated) return { status: "PAID", plan: order.plan, already: true, ...kind };
  if (order.gateway !== "CASHFREE") return { status: order.status, plan: order.plan, ...kind };

  const cf = await cashfree.fetchOrder(orderId);

  if (cf.order_status === "PAID") {
    const paidPaise = Math.round(Number(cf.order_amount) * 100);
    if (paidPaise !== order.amount_paise || cf.order_currency !== "INR") {
      await db.collection("payment_orders").updateOne(
        { order_id: orderId },
        { $set: { status: "AMOUNT_MISMATCH", cf_amount: cf.order_amount, updated_at: new Date() } }
      );
      console.error(`[Billing] Amount mismatch on ${orderId}: expected ${order.amount_paise}p, Cashfree says ${cf.order_amount}`);
      return { status: "FAILED", plan: order.plan, reason: "AMOUNT_MISMATCH", ...kind };
    }

    // Claim the transition; whoever wins activates. A PAID-but-not-activated
    // order (crash mid-way) is re-activated idempotently.
    const claimed = await db.collection("payment_orders").findOneAndUpdate(
      { order_id: orderId, $or: [{ status: { $in: ["CREATED", "SUPERSEDED", "EXPIRED"] } }, { status: "PAID", activated: { $ne: true } }] },
      { $set: { status: "PAID", paid_at: new Date(), updated_at: new Date() } },
      { returnDocument: "after" }
    );
    if (!claimed) return { status: "PAID", plan: order.plan, already: true, ...kind };

    const payments = await cashfree.fetchPayments(orderId).catch(() => []);
    const success = payments.find((p) => p.payment_status === "SUCCESS");
    const result = await settlePaid(db, claimed, { source, paymentId: success?.cf_payment_id ? String(success.cf_payment_id) : null });
    return { status: "PAID", plan: order.plan, subscription: result.subscription, ...kind };
  }

  if (["EXPIRED", "TERMINATED"].includes(cf.order_status)) {
    const res = await db.collection("payment_orders").updateOne(
      { order_id: orderId, status: { $in: ["CREATED", "SUPERSEDED"] } },
      { $set: { status: "EXPIRED", updated_at: new Date() } }
    );
    if (res.modifiedCount) await promos.releaseForOrder(db, orderId);
    return { status: "EXPIRED", plan: order.plan, ...kind };
  }

  // Order still ACTIVE at Cashfree: report the latest attempt, if any.
  const payments = await cashfree.fetchPayments(orderId).catch(() => []);
  const latest = payments.sort((a, b) => new Date(b.payment_time || 0) - new Date(a.payment_time || 0))[0];
  const last = latest?.payment_status || null;
  if (last) {
    await db.collection("payment_orders").updateOne({ order_id: orderId }, { $set: { last_payment_status: last, updated_at: new Date() } });
  }
  if (last === "FAILED" || last === "USER_DROPPED" || last === "CANCELLED") {
    return { status: "FAILED", plan: order.plan, reason: last, ...kind };
  }
  return { status: "PENDING", plan: order.plan, ...kind };
}

// Cron: catch missed webhooks and close abandoned orders.
async function reconcile(db) {
  const now = Date.now();
  const candidates = await db
    .collection("payment_orders")
    .find({
      gateway: "CASHFREE",
      $or: [
        { status: { $in: ["CREATED", "SUPERSEDED"] }, created_at: { $lte: new Date(now - 5 * 60 * 1000), $gte: new Date(now - 3 * 24 * 60 * 60 * 1000) } },
        { status: "PAID", activated: { $ne: true } },
      ],
    })
    .limit(200)
    .toArray();
  let changed = 0;
  for (const o of candidates) {
    try {
      const r = await finalizeOrder(db, o.order_id, { source: "RECONCILE" });
      if (r.status === "PAID" && !r.already) changed++;
      // Past our own TTL with no payment: close it locally too.
      if (r.status !== "PAID" && o.expires_at && new Date(o.expires_at).getTime() + 10 * 60 * 1000 < now) {
        const res = await db.collection("payment_orders").updateOne(
          { order_id: o.order_id, status: { $in: ["CREATED", "SUPERSEDED"] } },
          { $set: { status: "EXPIRED", updated_at: new Date() } }
        );
        if (res.modifiedCount) await promos.releaseForOrder(db, o.order_id);
      }
    } catch (err) {
      console.warn(`[Billing] Reconcile ${o.order_id} failed:`, err.message);
    }
  }
  return { checked: candidates.length, activated: changed };
}

module.exports = { upgradeCredit, quote, createCheckout, createCreditCheckout, finalizeOrder, reconcile, settlePaid, billingProfile, openGatewayOrder, supersedeOpenOrders, newOrderId, ORDER_TTL_MS, customerPhone };
