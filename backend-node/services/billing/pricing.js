// Plan catalogue and server-side price computation.
//
// Prices live in the `plans` collection (managed from the admin panel) in
// paise. The client never sends an amount: every checkout is re-quoted here.
const { BillingError } = require("./errors");
const features = require("../access/features");

// On sale: COMPLETE (everything) and ESSENTIAL, shown as "DavaDesk Basic" (the
// whole app without AI). The older BASIC, ADVANCED and AGENTIC stay for
// existing subscribers and are closed to new purchases (see ensureLaunchCatalogue).
// What each plan includes is plans.access, a rule set on the feature tree.
const PLAN_CODES = ["COMPLETE", "ESSENTIAL", "BASIC", "ADVANCED", "AGENTIC"];
const LAUNCH_PLAN = "COMPLETE";
const ESSENTIAL_PLAN = "ESSENTIAL";
const CONFIG_ID = "global";
const PLANS_CACHE_MS = 30 * 1000;

const rupeesFromEnv = (key, fallback) => {
  const n = parseInt(process.env[key], 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

// Seed values, used only when the collection is empty (see migration script).
const launchPlan = () => ({
  code: LAUNCH_PLAN,
  name: "DavaDesk Complete",
  rank: 10,
  price_paise: rupeesFromEnv("PLAN_COMPLETE_PRICE", 3999) * 100,
  duration_days: 365,
  description: "Everything DavaDesk does, for one pharmacy, for a year.",
  features: [
    "2 logins: one on a computer browser, one on a phone",
    "Desktop app for offline billing, with free automatic cloud sync",
    "1 pharmacist user login with access management",
    "20 complimentary AI credits every day",
    "Billing, purchases, inventory, expiry and returns",
    "Customers, suppliers, credit ledgers and reports",
    "AI bill scanning, assistant and WhatsApp sharing",
    "Every other feature, with free updates",
  ],
  access: features.DEFAULT_PLAN_RULES.COMPLETE,
  highlight: true,
  is_active: true,
});

// The full manual software, no AI (₹1,999 + GST a year)
const essentialPlan = () => ({
  code: ESSENTIAL_PLAN,
  name: "DavaDesk Basic",
  rank: 5,
  price_paise: rupeesFromEnv("PLAN_ESSENTIAL_PRICE", 1999) * 100,
  duration_days: 365,
  description: "The complete pharmacy software without AI, for one pharmacy, for a year.",
  features: [
    "2 logins: one on a computer browser, one on a phone",
    "Desktop app for offline billing, with free automatic cloud sync",
    "1 pharmacist user login with access management",
    "Billing, purchases, inventory, expiry and returns",
    "Customers, suppliers, credit ledgers and reports",
    "WhatsApp bill sharing, CSV invoice import",
    "No AI features: upgrade to Complete any time, paying only the difference",
  ],
  access: features.DEFAULT_PLAN_RULES.ESSENTIAL,
  highlight: false,
  is_active: true,
});

const defaultPlans = () => [
  launchPlan(),
  essentialPlan(),
  {
    code: "BASIC",
    name: "Basic (old plan)",
    rank: 1,
    price_paise: rupeesFromEnv("PLAN_BASIC_PRICE", 2499) * 100,
    duration_days: 365,
    description: "Essential tools for small pharmacies to streamline operations.",
    features: [
      "Up to 1,000 Invoices per year",
      "Standard Inventory Management",
      "Basic Analytics Dashboard",
      "Email Support",
    ],
    highlight: false,
    is_active: false,
  },
  {
    code: "ADVANCED",
    name: "Advanced",
    rank: 2,
    price_paise: rupeesFromEnv("PLAN_ADV_PRICE", 5499) * 100,
    duration_days: 365,
    description: "Advanced tracking and metrics for growing pharmacy businesses.",
    features: [
      "Unlimited Invoices",
      "Real-time Inventory Alerts",
      "Advanced Sales Forecasting",
      "Priority 24/7 Support",
      "Multi-user Access",
    ],
    highlight: false,
    is_active: false,
  },
  {
    code: "AGENTIC",
    name: "Agentic",
    rank: 3,
    price_paise: rupeesFromEnv("PLAN_AGENTIC_PRICE", 7499) * 100,
    duration_days: 365,
    description: "AI-powered automation for maximum efficiency and growth.",
    features: [
      "Everything in Advanced",
      "AI Inventory Predictions",
      "Automated Supplier Reordering",
      "Custom Data Integrations",
      "Dedicated Account Manager",
    ],
    highlight: false,
    is_active: false,
  },
];

// Add-ons, priced before GST. A seat lets one more pharmacist user sign in; a
// pharmacy add-on links one more pharmacy to the account.
const defaultAddons = () => ({
  included_users: 1,
  user_seat: { enabled: true, monthly_paise: 19900, yearly_paise: 199000, max_per_order: 20 },
  pharmacy: { enabled: true, yearly_paise: 349900, max_linked: 20 },
});

// Launch prices that were replaced before launch; a stored value still equal
// to one of these is moved to the current default once (see ensureLaunchCatalogue)
const SUPERSEDED = {
  addons: { user_seat: { monthly_paise: 7900, yearly_paise: 79000 }, pharmacy: { yearly_paise: 200000 } },
  feature: { from: "One login session across the platform", to: "2 logins: one on a computer browser, one on a phone" },
};

// Seller details printed on GST invoices (editable from the admin panel)
const defaultInvoiceConfig = () => ({
  prefix: "DD",
  seller_name: process.env.INVOICE_SELLER_NAME || "DavaDesk",
  seller_address: process.env.INVOICE_SELLER_ADDRESS || "Uttar Pradesh, India",
  seller_gstin: process.env.INVOICE_SELLER_GSTIN || "09AAMCD7026N1Z2",
  seller_email: process.env.INVOICE_SELLER_EMAIL || "support@davadesk.in",
  seller_phone: process.env.INVOICE_SELLER_PHONE || "",
  // SAC 998314: IT design and development services (software as a service)
  sac: "998314",
  sac_description: "Software as a service (SaaS) subscription",
});

const defaultPricingConfig = () => ({
  _id: CONFIG_ID,
  offer: {
    enabled: false,
    label: "",
    type: "PERCENT", // PERCENT | FLAT (paise)
    value: 0,
    plans: [], // empty = all plans
    starts_at: null,
    ends_at: null,
  },
  trial: { enabled: true, days: 7, plan: "BEST" }, // BEST = highest-ranked active plan
  // Before prices are announced (early access): plans show without prices and
  // can't be bought; access codes still work. Toggled from the admin panel.
  display: { hide_prices: true, label: "Launching soon" },
  // Prices above are before GST; GST is added on the amount after discounts
  gst_percent: 18,
  addons: defaultAddons(),
  invoice: defaultInvoiceConfig(),
  updated_at: new Date(),
});

let plansCache = { at: 0, plans: null, config: null };
const invalidatePricingCache = () => {
  plansCache = { at: 0, plans: null, config: null };
};

async function loadCatalogue(db) {
  if (plansCache.plans && Date.now() - plansCache.at < PLANS_CACHE_MS) return plansCache;
  const [plans, config] = await Promise.all([
    db.collection("plans").find({}, { projection: { _id: 0 } }).sort({ rank: 1 }).toArray(),
    db.collection("pricing_config").findOne({ _id: CONFIG_ID }),
  ]);
  plansCache = {
    at: Date.now(),
    plans: plans.length ? plans : defaultPlans(),
    config: config || defaultPricingConfig(),
  };
  return plansCache;
}

const isOfferLive = (offer, now = new Date()) =>
  !!offer &&
  offer.enabled &&
  offer.value > 0 &&
  (!offer.starts_at || new Date(offer.starts_at) <= now) &&
  (!offer.ends_at || new Date(offer.ends_at) > now);

const offerAppliesTo = (offer, planCode) =>
  !offer.plans || offer.plans.length === 0 || offer.plans.includes(planCode);

// Discount in paise for a percent/flat rule on `amount`, never more than amount.
const discountFor = (type, value, amount, capPaise) => {
  let d = type === "PERCENT" ? Math.round((amount * Math.min(value, 100)) / 100) : Math.round(value);
  if (capPaise && capPaise > 0) d = Math.min(d, capPaise);
  return Math.max(0, Math.min(d, amount));
};

async function getPlan(db, code) {
  const { plans } = await loadCatalogue(db);
  return plans.find((p) => p.code === code) || null;
}

async function getBestPlan(db) {
  const { plans } = await loadCatalogue(db);
  return [...plans].filter((p) => p.is_active).sort((a, b) => b.rank - a.rank)[0] || null;
}

async function getTrialConfig(db) {
  const { config } = await loadCatalogue(db);
  return { ...defaultPricingConfig().trial, ...(config.trial || {}) };
}

/**
 * Price breakdown for one plan with the live global offer and an optional
 * discount promo applied (promo validation happens in promos.js).
 */
const clampGst = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 28 ? n : 18;
};
const gstOn = (taxablePaise, gstPercent) => Math.round((taxablePaise * clampGst(gstPercent)) / 100);

// credit: { credit_paise, ... } unused value of the current plan (upgrades), taken
// off after offers and codes. Whatever doesn't fit becomes extra days.
function priceBreakdown(plan, offer, promo, now = new Date(), gstPercent = 18, credit = null) {
  const base = plan.price_paise;
  let offerDiscount = 0;
  let appliedOffer = null;
  if (isOfferLive(offer, now) && offerAppliesTo(offer, plan.code)) {
    offerDiscount = discountFor(offer.type, offer.value, base);
    appliedOffer = { label: offer.label, type: offer.type, value: offer.value, discount_paise: offerDiscount, ends_at: offer.ends_at || null };
  }
  const afterOffer = base - offerDiscount;

  let promoDiscount = 0;
  let appliedPromo = null;
  if (promo) {
    promoDiscount = discountFor(promo.discount.type, promo.discount.value, afterOffer, promo.discount.max_discount_paise);
    appliedPromo = { code: promo.code, type: promo.discount.type, value: promo.discount.value, discount_paise: promoDiscount };
  }

  const afterPromo = afterOffer - promoDiscount;
  let upgrade = null;
  let taxable = afterPromo;
  if (credit && credit.credit_paise > 0) {
    const applied = Math.min(credit.credit_paise, afterPromo);
    const leftover = credit.credit_paise - applied;
    const extraDays = leftover > 0 && plan.price_paise > 0 ? Math.floor((leftover / plan.price_paise) * plan.duration_days) : 0;
    taxable = afterPromo - applied;
    upgrade = { ...credit, applied_paise: applied, extra_days: extraDays };
  }
  const gst = gstOn(taxable, gstPercent);
  return {
    base_paise: base,
    offer: appliedOffer,
    promo: appliedPromo,
    upgrade_credit: upgrade,
    taxable_paise: taxable,
    gst_percent: clampGst(gstPercent),
    gst_paise: gst,
    // What is charged: the taxable value plus GST
    amount_paise: taxable + gst,
  };
}

// What a plan includes, in words, and whether it has AI
function planAccessView(plan) {
  const rules = features.planRulesFor(plan.code, plan.access || null);
  const r = features.resolve({ subscription: { plan: plan.code }, plan_access: { plan: plan.code, rules } });
  return { includes_ai: features.AI_LEAVES.some((l) => r.granted.has(l)), includes: features.describeRules(rules) };
}

async function getDisplay(db) {
  const { config } = await loadCatalogue(db);
  return { ...defaultPricingConfig().display, ...(config.display || {}) };
}

// Public catalogue for the upgrade page. While prices are hidden no amount
// leaves the server (not even in the API response).
async function getPublicPlans(db) {
  const { plans, config } = await loadCatalogue(db);
  const now = new Date();
  const display = { ...defaultPricingConfig().display, ...(config.display || {}) };
  if (display.hide_prices) {
    return {
      prices_hidden: true,
      launch_label: display.label || "Launching soon",
      plans: plans
        .filter((p) => p.is_active)
        .map((p) => ({ code: p.code, name: p.name, rank: p.rank, description: p.description, features: p.features || [], highlight: !!p.highlight, duration_days: p.duration_days, ...planAccessView(p) })),
      offer: null,
      trial: (() => {
        const t = { ...defaultPricingConfig().trial, ...(config.trial || {}) };
        return { enabled: !!t.enabled, days: t.days };
      })(),
    };
  }
  return {
    prices_hidden: false,
    plans: plans
      .filter((p) => p.is_active)
      .map((p) => ({
        code: p.code,
        name: p.name,
        rank: p.rank,
        description: p.description,
        features: p.features || [],
        highlight: !!p.highlight,
        duration_days: p.duration_days,
        ...planAccessView(p),
        ...priceBreakdown(p, config.offer, null, now, config.gst_percent ?? 18),
      })),
    gst_percent: clampGst(config.gst_percent ?? 18),
    addons: publicAddons(config),
    offer: isOfferLive(config.offer, now)
      ? { label: config.offer.label, type: config.offer.type, value: config.offer.value, plans: config.offer.plans || [], ends_at: config.offer.ends_at || null }
      : null,
    trial: (() => {
      const t = { ...defaultPricingConfig().trial, ...(config.trial || {}) };
      return { enabled: !!t.enabled, days: t.days };
    })(),
  };
}

async function requireActivePlan(db, code) {
  if (!PLAN_CODES.includes(code)) throw new BillingError("INVALID_PLAN", "Invalid plan");
  const plan = await getPlan(db, code);
  if (!plan || !plan.is_active) throw new BillingError("PLAN_UNAVAILABLE", "This plan is not available right now");
  return plan;
}

async function getGstPercent(db) {
  const { config } = await loadCatalogue(db);
  return clampGst(config.gst_percent ?? 18);
}

const mergeAddons = (config) => {
  const d = defaultAddons();
  const a = config?.addons || {};
  return {
    included_users: Number.isInteger(a.included_users) ? a.included_users : d.included_users,
    user_seat: { ...d.user_seat, ...(a.user_seat || {}) },
    pharmacy: { ...d.pharmacy, ...(a.pharmacy || {}) },
  };
};

function publicAddons(config) {
  const a = mergeAddons(config);
  return {
    included_users: a.included_users,
    user_seat: a.user_seat.enabled ? { monthly_paise: a.user_seat.monthly_paise, yearly_paise: a.user_seat.yearly_paise } : null,
    pharmacy: a.pharmacy.enabled ? { yearly_paise: a.pharmacy.yearly_paise } : null,
  };
}

async function getAddonConfig(db) {
  const { config } = await loadCatalogue(db);
  return mergeAddons(config);
}

async function getInvoiceConfig(db) {
  const { config } = await loadCatalogue(db);
  return { ...defaultInvoiceConfig(), ...(config.invoice || {}) };
}

// One-time switch to the launch catalogue: adds the COMPLETE plan and, the
// first time it is added, stops new purchases of the older plans. Existing
// subscriptions on those plans run on unchanged. Safe to call on every start.
async function ensureLaunchCatalogue(db) {
  const count = await db.collection("plans").countDocuments({});
  if (!count) {
    await db.collection("plans").insertMany(defaultPlans().map((p) => ({ ...p, created_at: new Date(), updated_at: new Date() }))).catch((err) => {
      if (err.code !== 11000) throw err;
    });
    await ensurePlanAccess(db);
    invalidatePricingCache();
    return { created: true };
  }
  const res = await db.collection("plans").updateOne(
    { code: LAUNCH_PLAN },
    { $setOnInsert: { ...launchPlan(), created_at: new Date(), updated_at: new Date() } },
    { upsert: true }
  );
  if (res.upsertedCount) {
    await db.collection("plans").updateMany({ code: { $ne: LAUNCH_PLAN } }, { $set: { is_active: false, highlight: false, updated_at: new Date() } });
    await db.collection("pricing_config").updateOne(
      { _id: CONFIG_ID },
      { $set: { "trial.plan": "BEST" }, $setOnInsert: { display: defaultPricingConfig().display } },
      { upsert: true }
    );
    console.log("[Billing] Launch plan added; older plans closed to new purchases");
  }
  await applyPriceRevision(db);
  await ensurePlanAccess(db);
  invalidatePricingCache();
  return { created: !!res.upsertedCount };
}

// The Basic plan and plan contents (feature rules), added once per environment.
// Plans without rules get their built-in ones; the old BASIC is renamed so it
// can't be mistaken for the new Basic in lists.
async function ensurePlanAccess(db) {
  const now = new Date();
  const added = await db.collection("plans").updateOne(
    { code: ESSENTIAL_PLAN },
    { $setOnInsert: { ...essentialPlan(), access_version: 1, created_at: now, updated_at: now } },
    { upsert: true }
  );
  if (added.upsertedCount) console.log("[Billing] DavaDesk Basic plan added (no AI)");
  for (const code of PLAN_CODES) {
    await db.collection("plans").updateOne(
      { code, access: { $exists: false } },
      { $set: { access: features.DEFAULT_PLAN_RULES[code] || features.emptyRules(), access_version: 1, updated_at: now } }
    );
  }
  await db.collection("plans").updateOne({ code: "BASIC", name: "Basic", is_active: false }, { $set: { name: "Basic (old plan)", updated_at: now } });
  await syncPlanAccess(db);
}

/**
 * Bring every pharmacy's copy of its plan's rules up to date (pharmacies
 * .plan_access, read by the desktop app offline). Runs at start-up and from
 * the cron, which catches anything a direct refresh missed.
 */
async function syncPlanAccess(db) {
  const plans = await db.collection("plans").find({}, { projection: { _id: 0, code: 1, access: 1, access_version: 1 } }).toArray();
  let changed = 0;
  for (const plan of plans) {
    const version = plan.access_version || 1;
    const planAccess = { plan: plan.code, rules: features.planRulesFor(plan.code, plan.access || null), version, synced_at: new Date() };
    const r = await db.collection("pharmacies").updateMany(
      { "subscription.plan": plan.code, $or: [{ "plan_access.plan": { $ne: plan.code } }, { "plan_access.version": { $ne: version } }] },
      { $set: { plan_access: planAccess } }
    );
    changed += r.modifiedCount || 0;
  }
  // Custom packages carry their own rules; the plan layer stays empty
  const c = await db.collection("pharmacies").updateMany(
    { "subscription.plan": "CUSTOM", "plan_access.plan": { $ne: "CUSTOM" } },
    { $set: { plan_access: { plan: "CUSTOM", rules: features.emptyRules(), version: 1, synced_at: new Date() } } }
  );
  return changed + (c.modifiedCount || 0);
}

// Pre-launch revision: extra users ₹199/month (₹1,990/year), linked pharmacy
// ₹3,499/year, two logins per user. Runs once per environment and only
// replaces values nobody has changed from the old defaults.
async function applyPriceRevision(db) {
  const claim = await db.collection("pricing_config").updateOne(
    { _id: CONFIG_ID, "launch_migrations.prices_v2_at": { $exists: false } },
    { $set: { "launch_migrations.prices_v2_at": new Date() } }
  );
  if (!claim.modifiedCount) {
    const exists = await db.collection("pricing_config").countDocuments({ _id: CONFIG_ID });
    if (exists) return;
    await db.collection("pricing_config").updateOne({ _id: CONFIG_ID }, { $setOnInsert: { launch_migrations: { prices_v2_at: new Date() } } }, { upsert: true });
  }
  const cfg = (await db.collection("pricing_config").findOne({ _id: CONFIG_ID })) || {};
  const d = defaultAddons();
  const set = {};
  const old = SUPERSEDED.addons;
  if (cfg.addons?.user_seat?.monthly_paise === old.user_seat.monthly_paise) set["addons.user_seat.monthly_paise"] = d.user_seat.monthly_paise;
  if (cfg.addons?.user_seat?.yearly_paise === old.user_seat.yearly_paise) set["addons.user_seat.yearly_paise"] = d.user_seat.yearly_paise;
  if (cfg.addons?.pharmacy?.yearly_paise === old.pharmacy.yearly_paise) set["addons.pharmacy.yearly_paise"] = d.pharmacy.yearly_paise;
  if (Object.keys(set).length) await db.collection("pricing_config").updateOne({ _id: CONFIG_ID }, { $set: set });
  await db.collection("plans").updateOne(
    { code: LAUNCH_PLAN, features: SUPERSEDED.feature.from },
    { $set: { "features.$": SUPERSEDED.feature.to, updated_at: new Date() } }
  );
  console.log("[Billing] Launch prices revised (extra user ₹199/month, linked pharmacy ₹3,499/year, 2 logins)");
}

async function getOffer(db) {
  const { config } = await loadCatalogue(db);
  return config.offer;
}

module.exports = {
  PLAN_CODES,
  LAUNCH_PLAN,
  ESSENTIAL_PLAN,
  planAccessView,
  defaultAddons,
  defaultInvoiceConfig,
  getGstPercent,
  getAddonConfig,
  getInvoiceConfig,
  mergeAddons,
  gstOn,
  clampGst,
  ensureLaunchCatalogue,
  syncPlanAccess,
  CONFIG_ID,
  defaultPlans,
  defaultPricingConfig,
  invalidatePricingCache,
  getPlan,
  getBestPlan,
  getTrialConfig,
  getOffer,
  getDisplay,
  getPublicPlans,
  priceBreakdown,
  requireActivePlan,
  discountFor,
};
