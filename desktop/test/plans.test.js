// Plans, feature access, custom packages and end dates, end to end through the
// cloud API's real routes (and the admin panel's), on the local database.
// Cashfree is replaced by a stand-in that says "paid" when the test pays.
// Run with: npm run prepare:backend && ELECTRON_RUN_AS_NODE=1 electron --test test/plans.test.js
const test = require("node:test");
const assert = require("node:assert");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const Module = require("module");

const root = path.join(__dirname, "..");
const backendDir = path.join(root, "backend");
const adminDir = path.join(root, "..", "admin-backend");
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-plans-"));
const DAY = 864e5;

// The cloud, not the desktop app
delete process.env.DAVADESK_DESKTOP;
process.env.JWT_SECRET = crypto.randomBytes(32).toString("hex");
process.env.NODE_ENV = "test";
{
  const { privateKey } = crypto.generateKeyPairSync("ed25519");
  process.env.DESKTOP_LICENCE_PRIVATE_KEY = Buffer.from(privateKey.export({ type: "pkcs8", format: "pem" })).toString("base64");
}

require("../server/hooks").install(backendDir);
// The admin panel's backend has no packages of its own installed here: use the desktop's
process.env.NODE_PATH = path.join(root, "node_modules");
Module._initPaths();
const { DocDb } = require("../server/docdb");
const db = new DocDb(path.join(dataDir, "cloud.db"), "ab".repeat(32));
require("mongoose").connection.db = db;
require("../server/stubs/files").setRoot(path.join(dataDir, "files"));

// Admin routes read the environment's database from req.db
const adminConnections = path.join(adminDir, "db", "connections.js");
const original = Module._resolveFilename;
const adminStub = path.join(dataDir, "adminDb.js");
fs.writeFileSync(adminStub, `module.exports = { resolveDbEnv: (req, res, next) => { req.db = global.__testDb; req.dbEnv = "dev"; next(); } };`);
// ...and the admin sign-in check (the app below signs in a super admin itself)
const adminAuth = path.join(adminDir, "middleware", "auth.js");
const adminAuthStub = path.join(dataDir, "adminAuth.js");
fs.writeFileSync(
  adminAuthStub,
  `const superOnly = (req, res, next) => (req.adminUser?.role === "SUPERADMIN" ? next() : res.status(403).json({ error: "Superadmin only" }));
module.exports = { requireAdminAuth: (req, res, next) => next(), requireSuperAdmin: superOnly, requireRole: () => (req, res, next) => next(), requireSessionAdmin: (req, res, next) => next() };`
);
global.__testDb = db;
Module._resolveFilename = function (request, parent, ...rest) {
  const resolved = original.call(this, request, parent, ...rest);
  if (resolved === adminConnections) return adminStub;
  if (resolved === adminAuth) return adminAuthStub;
  return resolved;
};

const backend = (rel) => require(path.join(backendDir, rel));
const admin = (rel) => require(path.join(adminDir, rel));

// ---- Cashfree stand-in ------------------------------------------------------------
const cf = { amounts: {}, paid: new Set() };
const cashfree = backend("services/billing/cashfree");
cashfree.createOrder = async ({ orderId, amountPaise }) => {
  cf.amounts[orderId] = amountPaise;
  return { cf_order_id: `cf_${orderId}`, payment_session_id: `sess_${orderId}` };
};
cashfree.fetchOrder = async (orderId) => ({ order_status: cf.paid.has(orderId) ? "PAID" : "ACTIVE", order_amount: cf.amounts[orderId] / 100, order_currency: "INR" });
cashfree.fetchPayments = async (orderId) => (cf.paid.has(orderId) ? [{ payment_status: "SUCCESS", cf_payment_id: 42, payment_time: new Date().toISOString() }] : []);
cashfree.mode = () => "sandbox";

const pricing = backend("services/billing/pricing");
const subscriptions = backend("services/billing/subscriptions");
const tokens = backend("services/auth/tokens");
const features = backend("services/access/features");

let server, base;
const tokenFor = {};

const call = async (method, url, body, { as = "u1", admin: isAdmin = false } = {}) => {
  const res = await fetch(base + url, {
    method,
    headers: { ...(isAdmin ? {} : { authorization: `Bearer ${tokenFor[as]}` }), ...(body !== undefined ? { "content-type": "application/json" } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = text;
  try {
    data = JSON.parse(text);
  } catch {}
  return { status: res.status, data };
};
const ok = async (method, url, body, opts) => {
  const r = await call(method, url, body, opts);
  assert.ok(r.status < 400, `${method} ${url} -> ${r.status} ${JSON.stringify(r.data).slice(0, 500)}`);
  return r.data;
};
const adminCall = (method, url, body) => call(method, `/admin${url}`, body, { admin: true });
const adminOk = (method, url, body) => ok(method, `/admin${url}`, body, { admin: true });
const pharmacy = (id) => db.collection("pharmacies").findOne({ id });
const locked = (r, feature, upgrade) => {
  assert.strictEqual(r.status, 403, JSON.stringify(r.data).slice(0, 300));
  assert.strictEqual(r.data.code, "FEATURE_LOCKED", JSON.stringify(r.data));
  if (feature) assert.strictEqual(r.data.feature, feature);
  if (upgrade !== undefined) assert.strictEqual(r.data.upgrade, upgrade, JSON.stringify(r.data));
};

async function addShop(id, { owner = `u_${id}`, account = null } = {}) {
  await db.collection("pharmacies").insertOne({ id, name: `Shop ${id}`, location: "Pune", created_at: new Date().toISOString(), ...(account ? { account_id: account } : {}) });
  await db.collection("users").insertOne({
    id: owner,
    name: `Owner ${id}`,
    email: `${owner}@example.test`,
    mobile: "9876543210",
    role: "ADMIN",
    pharmacy_id: account || id,
    is_primary_admin: !account,
    verified: true,
    token_version: 0,
    active_sessions: { pc: `s_${owner}` },
  });
  tokenFor[owner] = tokens.signAccess({ id: owner, token_version: 0 }, { sid: `s_${owner}`, pid: id });
}

// Pay for whatever checkout returned (Cashfree says PAID, the return page confirms)
async function pay(checkout, as) {
  assert.ok(checkout.order_id, JSON.stringify(checkout));
  if (checkout.free) return;
  cf.paid.add(checkout.order_id);
  const r = await ok("POST", `/api/billing/orders/${checkout.order_id}/confirm`, {}, { as });
  assert.strictEqual(r.status, "PAID", JSON.stringify(r));
}
const BILLING = { legal_name: "Test Pharmacy", state_code: "27", address: "Pune", phone: "9876543210" };

test.before(async () => {
  const express = require("express");
  const app = express();
  app.use(express.json({ limit: "5mb" }));
  for (const [mount, file] of Object.entries({
    "/api/auth": "routes/auth",
    "/api/billing": "routes/billing",
    "/api/credits": "routes/credits",
    "/api/assistant": "routes/assistant",
    "/api/bills": "routes/bills",
    "/api/purchases": "routes/purchases",
    "/api/dashboard": "routes/dashboard",
    "/api/medicines": "routes/medicines",
    "/api/imports": "routes/imports",
    "/api/inventory": "routes/inventory",
    "/api/customers": "routes/customers",
    "/api/suppliers": "routes/suppliers",
    "/api/users": "routes/users",
    "/api/desktop": "routes/desktop",
    "/api/notifications": "routes/notifications",
  })) {
    app.use(mount, backend(file));
  }
  // The admin panel's routes, signed in as a super admin
  app.use("/admin", (req, res, next) => {
    req.adminUser = { _id: "adm1", email: "admin@davadesk.test", name: "Admin", role: "SUPERADMIN" };
    next();
  });
  app.use("/admin/access", admin("routes/access"));
  app.use("/admin/subscriptions", admin("routes/subscriptions"));
  app.use("/admin/pricing", admin("routes/pricing"));
  app.use("/admin/promos", admin("routes/promos"));
  app.use((err, req, res, next) => res.status(err.status || 500).json({ detail: err.message }));
  await new Promise((resolve) => (server = app.listen(0, "127.0.0.1", resolve)));
  base = `http://127.0.0.1:${server.address().port}`;

  await backend("services/billing/indexes").ensureCoreIndexes(db).catch((err) => console.warn("indexes:", err.message));
  await pricing.ensureLaunchCatalogue(db);
  // Prices are public (not early access)
  await db.collection("pricing_config").updateOne({ _id: "global" }, { $set: { "display.hide_prices": false } }, { upsert: true });
  pricing.invalidatePricingCache();

  await addShop("ph1", { owner: "u1" });
  await addShop("ph2", { owner: "u2" });
  await addShop("ph4", { owner: "u4" });
  await addShop("ph5", { owner: "u5" });
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  db.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test("the catalogue has Basic (no AI) at ₹1,999 next to Complete", async () => {
  const plans = await db.collection("plans").find({}).toArray();
  const basic = plans.find((p) => p.code === "ESSENTIAL");
  assert.ok(basic && basic.is_active, "Basic is on sale");
  assert.strictEqual(basic.price_paise, 199900);
  assert.deepStrictEqual(basic.access, { grant: ["*"], revoke: ["ai"] });
  assert.deepStrictEqual(plans.find((p) => p.code === "COMPLETE").access, { grant: ["*"], revoke: [] });
  assert.strictEqual(plans.find((p) => p.code === "BASIC").name, "Basic (old plan)");
  const pub = await pricing.getPublicPlans(db);
  const b = pub.plans.find((p) => p.code === "ESSENTIAL");
  assert.strictEqual(b.includes_ai, false);
  assert.strictEqual(b.amount_paise, 235882, "₹1,999 + 18% GST");
  assert.strictEqual(pub.plans.find((p) => p.code === "COMPLETE").includes_ai, true);
  // The free trial is the best plan, with AI
  assert.strictEqual((await pricing.getBestPlan(db)).code, "COMPLETE");
});

test("buying Basic: paid checkout with GST, then no AI anywhere", async () => {
  const q = await ok("POST", "/api/billing/quote", { plan: "ESSENTIAL" });
  assert.strictEqual(q.taxable_paise, 199900);
  assert.strictEqual(q.gst_paise, 35982);
  const co = await ok("POST", "/api/billing/checkout", { plan: "ESSENTIAL", billing: BILLING });
  assert.strictEqual(cf.amounts[co.order_id], 235882);
  await pay(co, "u1");
  const p = await pharmacy("ph1");
  assert.strictEqual(p.subscription.plan, "ESSENTIAL");
  assert.strictEqual(p.subscription.kind, "PAID");
  assert.strictEqual(p.plan_access.plan, "ESSENTIAL");
  assert.strictEqual(p.subscription.taxable_paise, 199900);
  const inv = await db.collection("billing_invoices").findOne({ order_id: co.order_id });
  assert.ok(inv, "GST invoice made");
  assert.strictEqual(inv.taxable_paise, 199900);

  const me = await ok("GET", "/api/auth/me");
  assert.strictEqual(me.user.features.ai, false);
  assert.ok(me.user.features.granted.includes("billing.bills.create"));
  assert.ok(me.user.features.upgradeable.includes("ai.assistant.use"));
});

test("Basic: every AI route is refused by the server with an upgrade offer", async () => {
  const blocked = [
    ["POST", "/api/assistant/chat", { message: "hi" }, "ai.assistant.use"],
    ["GET", "/api/assistant/conversations", undefined, "ai.assistant.use"],
    ["GET", "/api/assistant/lookup?q=dolo", undefined, "ai.assistant.use"],
    ["POST", "/api/assistant/tts", { text: "hi" }, "ai.voice.use"],
    ["GET", "/api/assistant/transcribe/status", undefined, "ai.voice.use"],
    ["POST", "/api/purchases/scan-bill", {}, "ai.scan_purchase.use"],
    ["POST", "/api/purchases/scan-image", {}, "ai.scan_purchase.use"],
    ["GET", "/api/purchases/scan-status/abc", undefined, "ai.scan_purchase.use"],
    ["POST", "/api/bills/scan-product", {}, "ai.scan_billing.use"],
    ["GET", "/api/dashboard/ai-tips", undefined, "ai.tips.view"],
    ["POST", "/api/medicines/enrich", { product_name: "Dolo 650" }, "ai.enrich.use"],
    ["GET", "/api/imports", undefined, "ai.data_import.view"],
    ["POST", "/api/imports", {}, "ai.data_import.use"],
    ["POST", "/api/credits/checkout", { pack_id: "pack_99" }, "ai.credits.use"],
    ["PUT", "/api/credits/engine", { engine: "pro" }, "ai.assistant.use"],
  ];
  for (const [method, url, body, feature] of blocked) locked(await call(method, url, body), feature, true);

  // The plan's other features work as usual
  await ok("GET", "/api/bills");
  await ok("GET", "/api/inventory");
  await ok("GET", "/api/dashboard/overview");
  await ok("GET", "/api/billing/status");
  await ok("POST", "/api/suppliers", { name: "Sai Distributors", contact: "9000000001" });
  const credits = await ok("GET", "/api/credits");
  assert.strictEqual(credits.ai_included, false);
  assert.strictEqual(credits.plan_daily, 0, "no daily AI credits on Basic");
});

test("Basic: AI is also refused below the routes (services that would call a model)", async () => {
  const credits = backend("services/credits");
  const cfg = await credits.config.getConfig(db);
  const p = await pharmacy("ph1");
  const turn = await credits.policy.decideTurn(db, cfg, { pharmacy: { id: "ph1", subscription: p.subscription }, hasPhotos: false });
  assert.strictEqual(turn.mode, "blocked");
  assert.strictEqual(turn.reason, "PLAN_NO_AI");
  const voice = await credits.policy.canSpend(db, cfg, { id: "ph1" }, "ai.voice.use");
  assert.strictEqual(voice.ok, false);
  assert.ok(voice.locked);
  const entitlements = backend("services/access/entitlements");
  await assert.rejects(entitlements.assertFeature(db, "ph1", "ai.scan_purchase.use"), (err) => err.code === "FEATURE_LOCKED");
  const { readLayout } = backend("services/migration/aiLayout");
  process.env.GEMINI_API_KEY = "test-key-not-used";
  await assert.rejects(
    readLayout(db, { entity: "products", rows: [["Name", "Qty"], ["Dolo", "1"]], actor: { type: "user", id: "u1" }, pharmacyId: "ph1", jobId: "j1", fresh: true }),
    (err) => err.category === "plan"
  );
  delete process.env.GEMINI_API_KEY;
  // A wallet with bought credits still gets no daily allowance on Basic
  assert.strictEqual(credits.wallet.allowanceCredits(cfg, p, {}), 0);
  // Buying a credit pack is refused in the service too
  await assert.rejects(
    backend("services/billing/orders").createCreditCheckout(db, { user: { id: "u1", role: "ADMIN" }, pharmacy: p, packId: "pack_99", billing: BILLING }),
    (err) => err.code === "FEATURE_LOCKED"
  );
});

test("upgrading Basic to Complete mid-term charges only the difference, plus GST", async () => {
  // 100 days into the year
  const now = Date.now();
  await db.collection("pharmacies").updateOne({ id: "ph1" }, { $set: { "subscription.starts_at": new Date(now - 100 * DAY), "subscription.ends_at": new Date(now + 265 * DAY + 3600e3) } });
  const q = await ok("POST", "/api/billing/quote", { plan: "COMPLETE" });
  assert.ok(q.upgrade_credit, "upgrade credit shown");
  assert.strictEqual(q.upgrade_credit.days_left, 265);
  assert.strictEqual(q.upgrade_credit.term_days, 365);
  const credit = Math.floor((199900 * 265) / 365);
  assert.strictEqual(q.upgrade_credit.applied_paise, credit);
  assert.strictEqual(q.taxable_paise, 399900 - credit);
  assert.strictEqual(q.gst_paise, Math.round(((399900 - credit) * 18) / 100));
  assert.strictEqual(q.credit_days, 0, "no extra days on top of the money credit");
  assert.strictEqual(q.total_days, 365);

  // A lower plan can't be bought over a paid higher one later; Complete -> Basic now is fine to quote? No: Basic is lower than Complete only once on Complete.
  const co = await ok("POST", "/api/billing/checkout", { plan: "COMPLETE", billing: BILLING });
  assert.strictEqual(cf.amounts[co.order_id], q.amount_paise, "Cashfree is asked for exactly the quoted difference");
  await pay(co, "u1");
  const p = await pharmacy("ph1");
  assert.strictEqual(p.subscription.plan, "COMPLETE");
  const days = (new Date(p.subscription.ends_at) - Date.now()) / DAY;
  assert.ok(days > 364.9 && days < 365.1, `a full year from today, got ${days}`);
  assert.strictEqual(p.subscription.taxable_paise, 399900, "the term's value counts the credit");
  const inv = await db.collection("billing_invoices").findOne({ order_id: co.order_id });
  assert.strictEqual(inv.taxable_paise, 399900 - credit);
  assert.match(inv.lines[0].description, /less Rs\. .* for 265 unused day\(s\) of DavaDesk Basic/);
  const ledger = await db.collection("subscriptions").findOne({ source_ref: `order:${co.order_id}` });
  assert.strictEqual(ledger.credit_days, 0);

  // AI is on at once, with the same sign-in
  await ok("GET", "/api/assistant/conversations");
  const me = await ok("GET", "/api/auth/me");
  assert.strictEqual(me.user.features.ai, true);
  // Moving down while Complete runs isn't allowed
  const down = await call("POST", "/api/billing/quote", { plan: "ESSENTIAL" });
  assert.strictEqual(down.data.code, "DOWNGRADE_NOT_ALLOWED");
});

test("renewing the same plan carries the unused days over (no money credit)", async () => {
  const q = await ok("POST", "/api/billing/quote", { plan: "COMPLETE" });
  assert.strictEqual(q.upgrade_credit, null);
  assert.ok(q.credit_days >= 364, `remaining days carried: ${q.credit_days}`);
  assert.strictEqual(q.taxable_paise, 399900);
});

test("admin access: revoke and grant any node, applied on the next request, no sign-out", async () => {
  // Take away deleting bills and voice, from the main pharmacy
  const saved = await adminOk("PUT", "/access/pharmacies/ph1", { grant: [], revoke: ["billing.bills.delete", "ai.voice"], note: "test" });
  assert.strictEqual(saved.leaves["billing.bills.delete"].on, false);
  assert.strictEqual(saved.leaves["billing.bills.delete"].by, "pharmacy");
  assert.ok(saved.tree?.length, "the save answer carries the tree, for the editor to re-render");
  locked(await call("DELETE", "/api/bills/nope"), "billing.bills.delete", false);
  locked(await call("POST", "/api/assistant/tts", { text: "hi" }), "ai.voice.use", false);
  await ok("GET", "/api/assistant/conversations");
  await ok("GET", "/api/bills");
  // A whole module
  await adminOk("PUT", "/access/pharmacies/ph1", { grant: [], revoke: ["purchases"], note: "" });
  locked(await call("GET", "/api/purchases"), "purchases.bills.view", false);
  // ...but stock lookups for billing still work
  await ok("GET", "/api/inventory");
  const me = await ok("GET", "/api/auth/me");
  assert.ok(!me.user.features.granted.includes("purchases.bills.view"));
  // Unknown nodes are refused
  const bad = await adminCall("PUT", "/access/pharmacies/ph1", { grant: ["purchases.rockets"], revoke: [], note: "" });
  assert.strictEqual(bad.status, 400);
  // Back to the plan
  await adminOk("PUT", "/access/pharmacies/ph1", { grant: [], revoke: [], note: "" });
  await ok("GET", "/api/purchases");
  assert.strictEqual((await pharmacy("ph1")).access_overrides, undefined);
  const audit = await db.collection("admin_audit_log").find({ action: "ACCESS_OVERRIDES_UPDATED" }).toArray();
  assert.ok(audit.length >= 3, "every change audited");
});

test("admin access: grant AI to a Basic pharmacy on top of its plan", async () => {
  await adminOk("POST", "/subscriptions/ph2/grant", { plan: "ESSENTIAL", days: 30, reason: "test grant" });
  locked(await call("GET", "/api/assistant/conversations", undefined, { as: "u2" }), "ai.assistant.use", true);
  await adminOk("PUT", "/access/pharmacies/ph2", { grant: ["ai.assistant"], revoke: [], note: "AI trial" });
  await ok("GET", "/api/assistant/conversations", undefined, { as: "u2" });
  locked(await call("POST", "/api/purchases/scan-bill", {}, { as: "u2" }), "ai.scan_purchase.use", true);
  const view = await adminOk("GET", "/access/pharmacies/ph2");
  assert.strictEqual(view.leaves["ai.assistant.use"].by, "pharmacy");
  assert.strictEqual(view.plan.code, "ESSENTIAL");
  await adminOk("PUT", "/access/pharmacies/ph2", { grant: [], revoke: [], note: "" });
});

test("linked pharmacies follow the account's plan and its overrides", async () => {
  await addShop("ph1b", { owner: "u1b", account: "ph1" });
  await db.collection("pharmacies").updateOne({ id: "ph1b" }, { $set: { addon_id: "addon-ph1b" } });
  await db.collection("account_addons").insertOne({ id: "addon-ph1b", account_id: "ph1", type: "PHARMACY", kind: "PAID", status: "ACTIVE", pharmacy_id: "ph1b", starts_at: new Date(), ends_at: new Date(Date.now() + 400 * DAY) });
  await subscriptions.syncLinkedPharmacies(db, "ph1");
  let linked = await pharmacy("ph1b");
  assert.strictEqual(linked.subscription.plan, "COMPLETE");
  assert.strictEqual(linked.plan_access.plan, "COMPLETE");
  // The linked shop's user is the account's (a pharmacist with the default full access)
  await db.collection("users").updateOne({ id: "u1b" }, { $set: { pharmacy_id: "ph1", role: "ADMIN", seat_exempt: "LEGACY" } });
  backend("middleware/auth").invalidateAccessCache(); // the account just gained a pharmacy
  await ok("GET", "/api/assistant/conversations", undefined, { as: "u1b" });
  await adminOk("PUT", "/access/pharmacies/ph1", { grant: [], revoke: ["ai"], note: "account-wide" });
  linked = await pharmacy("ph1b");
  assert.deepStrictEqual(linked.account_overrides.revoke, ["ai"]);
  locked(await call("GET", "/api/assistant/conversations", undefined, { as: "u1b" }), "ai.assistant.use", false);
  await adminOk("PUT", "/access/pharmacies/ph1", { grant: [], revoke: [], note: "" });
  await ok("GET", "/api/assistant/conversations", undefined, { as: "u1b" });
});

test("editing what a plan includes applies to every pharmacy on it at once", async () => {
  await ok("GET", "/api/dashboard/sales-trend?days=7", undefined, { as: "u2" });
  const pr = await adminOk("GET", "/pricing");
  const basic = pr.plans.find((p) => p.code === "ESSENTIAL");
  assert.ok(pr.feature_tree.length > 5);
  const res = await adminOk("PUT", "/pricing/plans/ESSENTIAL", {
    name: basic.name,
    description: basic.description,
    features: basic.features,
    price_rupees: 1999,
    duration_days: 365,
    is_active: true,
    highlight: false,
    access: { grant: ["*"], revoke: ["ai", "dashboard.reports"] },
  });
  assert.match(res.message, /1 pharmacy/);
  const p = await pharmacy("ph2");
  assert.strictEqual(p.plan_access.version, 2);
  // No waiting for the 30-second price cache: the pharmacy's own copy is newer
  locked(await call("GET", "/api/dashboard/sales-trend?days=7", undefined, { as: "u2" }), "dashboard.reports.view", true);
  await ok("GET", "/api/dashboard/overview", undefined, { as: "u2" });
  // The cron finds nothing left to do
  assert.strictEqual(await pricing.syncPlanAccess(db), 0);
  // Put it back
  await adminOk("PUT", "/pricing/plans/ESSENTIAL", { name: basic.name, description: basic.description, features: basic.features, price_rupees: 1999, duration_days: 365, is_active: true, highlight: false, access: { grant: ["*"], revoke: ["ai"] } });
  await ok("GET", "/api/dashboard/sales-trend?days=7", undefined, { as: "u2" });
});

test("custom package code: admin builds it, the pharmacy sees it, pays, and gets exactly it", async () => {
  const gen = await adminOk("POST", "/promos/generate", {
    type: "PACKAGE",
    code: "LITE-PH4",
    usage_limit: 1,
    valid_until: new Date(Date.now() + 7 * DAY).toISOString(),
    locked_to_pharmacy_id: "ph4",
    package: { name: "Billing Lite", description: "Bills, stock and customers", grant: ["billing", "inventory", "customers", "ai.assistant"], revoke: ["billing.bills.delete"], price_rupees: 999, duration_days: 180 },
  });
  assert.strictEqual(gen.promo.package.price_paise, 99900);
  // Another pharmacy can't use a code locked to ph4
  const other = await call("POST", "/api/billing/code", { code: "LITE-PH4" }, { as: "u5" });
  assert.strictEqual(other.data.code, "INVALID_CODE");
  // ph4 sees what it is
  assert.strictEqual((await ok("POST", "/api/billing/code", { code: "lite-ph4" }, { as: "u4" })).type, "PACKAGE");
  const q = await ok("POST", "/api/billing/quote", { package_code: "LITE-PH4" }, { as: "u4" });
  assert.strictEqual(q.plan.code, "CUSTOM");
  assert.strictEqual(q.plan.name, "Billing Lite");
  assert.strictEqual(q.taxable_paise, 99900);
  assert.strictEqual(q.amount_paise, 117882);
  assert.strictEqual(q.total_days, 180);
  assert.ok(q.package.includes.includes("Customers"));
  assert.ok(q.package.includes.some((x) => /Sale bills/.test(x)));
  // Discount and access paths refuse a package code with a clear message
  assert.strictEqual((await call("POST", "/api/billing/redeem", { code: "LITE-PH4" }, { as: "u4" })).data.code, "PACKAGE_CODE");
  assert.strictEqual((await call("POST", "/api/billing/quote", { plan: "COMPLETE", code: "LITE-PH4" }, { as: "u4" })).data.code, "PACKAGE_CODE");

  const co = await ok("POST", "/api/billing/checkout", { package_code: "LITE-PH4", billing: BILLING }, { as: "u4" });
  assert.strictEqual(cf.amounts[co.order_id], 117882);
  await pay(co, "u4");
  const p = await pharmacy("ph4");
  assert.strictEqual(p.subscription.plan, "CUSTOM");
  assert.strictEqual(p.subscription.package.name, "Billing Lite");
  const days = (new Date(p.subscription.ends_at) - Date.now()) / DAY;
  assert.ok(days > 179.9 && days < 180.1, `180 days, got ${days}`);
  const inv = await db.collection("billing_invoices").findOne({ order_id: co.order_id });
  assert.match(inv.lines[0].description, /Billing Lite \(custom package\) subscription \(180 days\)/);

  // Exactly the package
  await ok("GET", "/api/bills", undefined, { as: "u4" });
  await ok("GET", "/api/assistant/conversations", undefined, { as: "u4" });
  locked(await call("DELETE", "/api/bills/x", undefined, { as: "u4" }), "billing.bills.delete", true);
  locked(await call("GET", "/api/purchases", undefined, { as: "u4" }), "purchases.bills.view", true);
  locked(await call("POST", "/api/purchases/scan-bill", {}, { as: "u4" }), "ai.scan_purchase.use", true);
  const me = await ok("GET", "/api/auth/me", undefined, { as: "u4" });
  assert.strictEqual(me.user.subscription.package_name, "Billing Lite");
  // Used up: not again
  assert.strictEqual((await call("POST", "/api/billing/quote", { package_code: "LITE-PH4" }, { as: "u4" })).data.code, "CODE_ALREADY_USED");
  // The admin list shows it
  const promos = await adminOk("GET", "/promos?type=PACKAGE");
  const row = promos.promo_codes.find((x) => x.code === "LITE-PH4");
  assert.strictEqual(row.redemptions.length, 1);
  assert.ok(row.package.includes.length);
  const subs = await adminOk("GET", "/subscriptions");
  assert.strictEqual(subs.pharmacies.find((r) => r.pharmacy_id === "ph4").plan_name, "Billing Lite");

  // Moving from the package to Complete credits the unused package time
  const up = await ok("POST", "/api/billing/quote", { plan: "COMPLETE" }, { as: "u4" });
  assert.strictEqual(up.upgrade_credit.from_name, "Billing Lite");
  assert.ok(up.upgrade_credit.applied_paise > 99000 && up.upgrade_credit.applied_paise <= 99900);
});

test("expired package codes and empty packages are refused", async () => {
  await adminOk("POST", "/promos/generate", { type: "PACKAGE", code: "OLD-PKG", usage_limit: 0, package: { name: "Old", grant: ["billing"], revoke: [], price_rupees: 10, duration_days: 30 } });
  await db.collection("promo_codes").updateOne({ code: "OLD-PKG" }, { $set: { valid_until: new Date(Date.now() - 1000) } });
  assert.strictEqual((await call("POST", "/api/billing/quote", { package_code: "OLD-PKG" }, { as: "u5" })).data.code, "INVALID_CODE");
  const empty = await adminCall("POST", "/promos/generate", { type: "PACKAGE", package: { name: "Nothing", grant: [], revoke: [], price_rupees: 10, duration_days: 30 } });
  assert.strictEqual(empty.status, 400);
});

test("admin sets the end date earlier and later; everything follows it", async () => {
  // ph1 is on Complete with a linked pharmacy (ph1b)
  const later = new Date(Date.now() + 500 * DAY);
  let r = await adminOk("POST", "/subscriptions/ph1/set-end-date", { ends_at: later.toISOString(), reason: "goodwill" });
  assert.strictEqual(r.subscription.status, "ACTIVE");
  let p = await pharmacy("ph1");
  assert.strictEqual(new Date(p.subscription.ends_at).getTime(), later.getTime());
  const u1 = await db.collection("users").findOne({ id: "u1" });
  assert.strictEqual(u1.subscription_expiry, later.toISOString(), "users' mirror follows");
  // The linked pharmacy ends with the plan or its add-on, whichever is first
  const linked = await pharmacy("ph1b");
  assert.strictEqual(new Date(linked.subscription.ends_at).getTime(), new Date((await db.collection("account_addons").findOne({ id: "addon-ph1b" })).ends_at).getTime());
  const ledger = await db.collection("subscriptions").findOne({ "metadata.action": "SET_END_DATE" });
  assert.strictEqual(ledger.metadata.to, later.toISOString());
  assert.strictEqual(ledger.actor.admin_email, "admin@davadesk.test");

  // Earlier, in two days: the D3 reminder goes out for the new date
  const soon = new Date(Date.now() + 2 * DAY);
  await adminOk("POST", "/subscriptions/ph1/set-end-date", { ends_at: soon.toISOString(), reason: "test reminders" });
  const sent = await backend("services/billing/expiry").sendNotices(db);
  assert.ok(sent >= 1);
  const notice = await db.collection("billing_notices").findOne({ item: "plan:ph1" });
  assert.strictEqual(notice.stage, "D3");
  assert.strictEqual(new Date(notice.ends_at).getTime(), soon.getTime());
  // The desktop licence never outlives the new date
  const licence = backend("services/desktop/licence");
  p = await pharmacy("ph1");
  const lic = licence.issue({ device: { id: "d1", pharmacy_id: "ph1" }, user: { id: "u1" }, subscription: p.subscription });
  const payload = JSON.parse(Buffer.from(lic.split(".")[0], "base64url").toString());
  assert.strictEqual(payload.valid_until, soon.getTime());
  // Daily AI credits: the plan year ends with the plan
  const wallet = backend("services/credits/wallet");
  assert.strictEqual(wallet.planYear(p.subscription).end, wallet.todayIst(new Date(soon.getTime() + DAY)));

  // In the past (the plan started a month ago): access stops now, paying still works
  await db.collection("pharmacies").updateOne({ id: "ph1" }, { $set: { "subscription.starts_at": new Date(Date.now() - 30 * DAY) } });
  const past = new Date(Date.now() - 3600e3);
  r = await adminOk("POST", "/subscriptions/ph1/set-end-date", { ends_at: past.toISOString(), reason: "test end" });
  assert.strictEqual(r.subscription.status, "EXPIRED");
  const blocked = await call("GET", "/api/bills");
  assert.strictEqual(blocked.data.code, "SUBSCRIPTION_EXPIRED");
  await ok("GET", "/api/billing/status");
  assert.strictEqual((await db.collection("users").findOne({ id: "u1" })).subscription_expiry, null);
  assert.strictEqual((await pharmacy("ph1b")).subscription.status, "EXPIRED");
  // The expiry cron has nothing to undo
  assert.strictEqual(await subscriptions.expireDue(db), 0);

  // Before the plan started: refused
  const tooEarly = await adminCall("POST", "/subscriptions/ph1/set-end-date", { ends_at: new Date(Date.now() - 400 * DAY).toISOString(), reason: "oops" });
  assert.strictEqual(tooEarly.status, 400);

  // Later again: back on, same sign-in
  await adminOk("POST", "/subscriptions/ph1/set-end-date", { ends_at: new Date(Date.now() + 30 * DAY).toISOString(), reason: "restore" });
  await ok("GET", "/api/bills");
  assert.strictEqual((await pharmacy("ph1b")).subscription.status, "ACTIVE");
  const main = await db.collection("subscriptions").findOne({ id: (await pharmacy("ph1")).subscription.ledger_id });
  assert.strictEqual(main.status, "ACTIVE");
});

test("a trial's reminder is sent again for a new trial end date", async () => {
  await addShop("ph6", { owner: "u6" });
  await subscriptions.activate(db, { pharmacyId: "ph6", plan: { code: "COMPLETE", price_paise: 0, duration_days: 7 }, days: 7, kind: "TRIAL", sourceRef: "trial:ph6" });
  await db.collection("pharmacies").updateOne({ id: "ph6" }, { $set: { "subscription.reminder_sent_for": "x" } });
  await adminOk("POST", "/subscriptions/ph6/set-end-date", { ends_at: new Date(Date.now() + 20 * 3600e3).toISOString(), reason: "shorter trial" });
  assert.strictEqual((await pharmacy("ph6")).subscription.reminder_sent_for, undefined);
});

test("the desktop app's sign-in follows the desktop feature", async () => {
  await adminOk("PUT", "/access/pharmacies/ph5", { grant: [], revoke: ["desktop"], note: "" });
  await adminOk("POST", "/subscriptions/ph5/grant", { plan: "COMPLETE", days: 30, reason: "test" });
  locked(await call("POST", "/api/desktop/authorize", { code_challenge: "a".repeat(43), device_name: "PC" }, { as: "u5" }), "desktop.app.use", false);
  await adminOk("PUT", "/access/pharmacies/ph5", { grant: [], revoke: [], note: "" });
  await ok("POST", "/api/desktop/authorize", { code_challenge: "a".repeat(43), device_name: "PC" }, { as: "u5" });
});

test("every API mount of the server is in the feature route map", () => {
  const serverJs = fs.readFileSync(path.join(root, "..", "backend-node", "server.js"), "utf8");
  const mounts = [...serverJs.matchAll(/app\.use\("(\/api\/[a-z-]+)"/g)].map((m) => m[1]).filter((m) => !["/api/auth/refresh"].includes(m));
  for (const m of new Set(mounts)) assert.ok(features.MOUNTS[m], `${m} is missing from services/access/features.js MOUNTS`);
});

test("the admin panel's copies of shared files match the API's", () => {
  const same = (a, b) => fs.readFileSync(path.join(root, "..", a), "utf8") === fs.readFileSync(path.join(root, "..", b), "utf8");
  assert.ok(same("backend-node/services/access/features.js", "admin-backend/services/access/features.js"), "features.js differs");
  const strip = (f) => fs.readFileSync(path.join(root, "..", f), "utf8").split("\n").filter((l) => !l.includes("KEEP IN SYNC")).join("\n");
  assert.strictEqual(strip("backend-node/services/billing/subscriptions.js"), strip("admin-backend/services/billing/subscriptions.js"));
});
