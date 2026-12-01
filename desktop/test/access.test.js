// The pharmacy's features on the desktop app with no internet: the plan,
// custom package and DavaDesk's overrides come down with the pharmacy record,
// and the local server enforces them on every request, as the cloud does.
// Run with: npm run prepare:backend && ELECTRON_RUN_AS_NODE=1 electron --test test/access.test.js
const test = require("node:test");
const assert = require("node:assert");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { startServer, WINDOW_HEADER } = require("../server");

const root = path.join(__dirname, "..");
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-access-"));
const quiet = { warn() {}, error: console.error, log() {} };
let s, base, token;

const call = async (method, url, body) => {
  const res = await fetch(base + url, {
    method,
    headers: { [WINDOW_HEADER]: "win", ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = text;
  try {
    data = JSON.parse(text);
  } catch {}
  return { status: res.status, data };
};
const ok = async (method, url, body) => {
  const r = await call(method, url, body);
  assert.ok(r.status < 400, `${method} ${url} -> ${r.status} ${JSON.stringify(r.data).slice(0, 300)}`);
  return r.data;
};
// What a sync pull would bring down
const setPharmacy = (fields) => s.db.collection("pharmacies").updateOne({ id: "ph1" }, { $set: fields });

test.before(async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const config = { cloudUrl: "http://127.0.0.1:9", licencePublicKey: publicKey.export({ type: "spki", format: "pem" }) };
  s = await startServer({ dataDir, backendDir: path.join(root, "backend"), webDir: null, dbKey: "ab".repeat(32), catalogKey: "cd".repeat(32), windowSecret: "win", config, port: 0, log: quiet });
  const body = Buffer.from(JSON.stringify({ device_id: "d1", pharmacy_id: "ph1", user_id: "u1", plan: "ESSENTIAL", valid_until: Date.now() + 86400000 })).toString("base64url");
  const licence = `${body}.${crypto.sign(null, Buffer.from(body), privateKey).toString("base64url")}`;
  for (const [k, v] of Object.entries({ device_token: "t", device_id: "d1", pharmacy_id: "ph1", user_id: "u1", licence, snapshot_done: "1" })) s.db.setMeta(k, v);
  const sub = { plan: "ESSENTIAL", kind: "PAID", status: "ACTIVE", starts_at: new Date().toISOString(), ends_at: new Date(Date.now() + 864e5).toISOString() };
  await s.db.collection("pharmacies")._putRaw({ _id: "a".repeat(24), id: "ph1", name: "Test Shop", subscription: sub, plan_access: { plan: "ESSENTIAL", rules: { grant: ["*"], revoke: ["ai"] }, version: 1 } });
  await s.db.collection("users")._putRaw({ _id: "b".repeat(24), id: "u1", name: "Owner", email: "o@example.test", role: "ADMIN", pharmacy_id: "ph1", is_primary_admin: true, verified: true, token_version: 0 });
  base = `http://127.0.0.1:${s.port}`;
  token = (await ok("POST", "/api/auth/refresh")).token;
});

test.after(async () => {
  await s.stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test("Basic offline: manual features work, the app knows there's no AI", async () => {
  await ok("GET", "/api/bills");
  await ok("GET", "/api/inventory");
  await ok("POST", "/api/suppliers", { name: "Sai Distributors", contact: "9000000001" });
  const me = await ok("GET", "/api/auth/me");
  assert.strictEqual(me.user.features.plan, "ESSENTIAL");
  assert.strictEqual(me.user.features.ai, false);
  assert.ok(me.user.features.upgradeable.includes("ai.assistant.use"));
  // AI lives in the cloud: offline it says so instead of answering locally
  for (const url of ["/api/assistant/conversations", "/api/credits"]) assert.strictEqual((await call("GET", url)).data.code, "NEEDS_INTERNET");
});

test("DavaDesk's overrides apply offline, from the pulled pharmacy record", async () => {
  await setPharmacy({ access_overrides: { grant: [], revoke: ["billing.bills.delete", "customers"] } });
  const del = await call("DELETE", "/api/bills/nope");
  assert.strictEqual(del.status, 403);
  assert.strictEqual(del.data.code, "FEATURE_LOCKED");
  assert.strictEqual(del.data.feature, "billing.bills.delete");
  assert.strictEqual(del.data.upgrade, false);
  // Customer lookups still work for making bills (billing is on)...
  await ok("GET", "/api/customers");
  // ...but editing a customer on the Customers page is refused
  assert.strictEqual((await call("PUT", "/api/customers/x", { name: "A" })).data.code, "FEATURE_LOCKED");
  await setPharmacy({ access_overrides: null });
  assert.notStrictEqual((await call("DELETE", "/api/bills/nope")).data.code, "FEATURE_LOCKED");
});

test("a custom package offline is exactly the package", async () => {
  // Without the desktop app in it, the desktop app stops
  await setPharmacy({ "subscription.plan": "CUSTOM", "subscription.package": { name: "Billing Lite", rules: { grant: ["billing", "inventory"], revoke: [] } }, plan_access: { plan: "CUSTOM", rules: { grant: [], revoke: [] }, version: 1 } });
  assert.strictEqual((await call("GET", "/api/bills")).data.feature, "desktop.app.use");
  await setPharmacy({ "subscription.package": { name: "Billing Lite", rules: { grant: ["billing", "inventory", "desktop"], revoke: [] } } });
  await ok("GET", "/api/bills");
  const pur = await call("GET", "/api/purchases");
  assert.strictEqual(pur.data.code, "FEATURE_LOCKED");
  assert.strictEqual(pur.data.upgrade, true, "a higher plan has purchases");
  const me = await ok("GET", "/api/auth/me");
  assert.strictEqual(me.user.features.package_name, "Billing Lite");
  await setPharmacy({ "subscription.plan": "ESSENTIAL", plan_access: { plan: "ESSENTIAL", rules: { grant: ["*"], revoke: ["ai"] }, version: 1 } });
});

test("a pharmacy record without the plan's copy falls back to the plan's built-in contents", async () => {
  await s.db.collection("pharmacies").updateOne({ id: "ph1" }, { $unset: { plan_access: "" } });
  const me = await ok("GET", "/api/auth/me");
  assert.strictEqual(me.user.features.ai, false, "Basic without its copy still has no AI");
  assert.ok(me.user.features.granted.includes("billing.bills.create"));
  await setPharmacy({ plan_access: { plan: "ESSENTIAL", rules: { grant: ["*"], revoke: ["ai"] }, version: 1 } });
});

test("the desktop app switched off: nothing local answers", async () => {
  await setPharmacy({ access_overrides: { grant: [], revoke: ["desktop"] } });
  const r = await call("GET", "/api/bills");
  assert.strictEqual(r.status, 403);
  assert.strictEqual(r.data.code, "FEATURE_LOCKED");
  assert.strictEqual(r.data.feature, "desktop.app.use");
  // Sign-in state and notices still load, so the app can say why
  await ok("GET", "/api/auth/me");
  await setPharmacy({ access_overrides: null });
  await ok("GET", "/api/bills");
});
