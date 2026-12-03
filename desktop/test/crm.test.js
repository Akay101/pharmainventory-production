// The admin panel's CRM, end to end through its real routes on the local
// database: who is a lead, what counts as paid, weekly contacts, lead types.
// Run with: ELECTRON_RUN_AS_NODE=1 electron --test test/crm.test.js
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const Module = require("module");

const root = path.join(__dirname, "..");
const adminDir = path.join(root, "..", "admin-backend");
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-crm-"));
const DAY = 864e5;

process.env.JWT_SECRET = "crm-test";
// The release build installs the desktop app and the API, not the admin server:
// its libraries come from those two
process.env.NODE_PATH = [path.join(root, "node_modules"), path.join(root, "..", "backend-node", "node_modules")].join(path.delimiter);
Module._initPaths();
const { DocDb } = require("../server/docdb");
const db = new DocDb(path.join(dataDir, "dev.db"), "ab".repeat(32));
const prod = new DocDb(path.join(dataDir, "prod.db"), "cd".repeat(32));

const ADMINS = {
  asha: { _id: "a1", name: "Asha", email: "asha@example.test", role: "SUPERADMIN" },
  ravi: { _id: "a2", name: "Ravi", email: "ravi@example.test", role: "OPERATOR" },
  sam: { _id: "a3", name: "Sam", email: "sam@example.test", role: "SUPPORT" },
};
global.__crm = { db, prod, adminDb: { collection: () => ({ find: () => ({ toArray: async () => Object.values(ADMINS) }) }) } };
const stub = path.join(dataDir, "connections.js");
fs.writeFileSync(stub, `module.exports = { getAdminDb: () => global.__crm.adminDb, resolveDbEnv: (req, res, next) => { req.dbEnv = req.headers["x-admin-env"] === "prod" ? "prod" : "dev"; req.db = global.__crm[req.dbEnv === "prod" ? "prod" : "db"]; next(); } };`);
const offerStub = path.join(dataDir, "offer.js");
fs.writeFileSync(offerStub, `module.exports = { SOURCE: "OFFER", offerIndex: async () => ({ rows: [], match: (email) => (email === "owner.granted@example.test" ? { lead_id: "offer:1" } : null) }) };`);
const original = Module._resolveFilename;
Module._resolveFilename = function (request, parent, ...rest) {
  const r = original.call(this, request, parent, ...rest);
  if (r === path.join(adminDir, "db", "connections.js")) return stub;
  if (r === path.join(adminDir, "services", "offerLeads.js")) return offerStub;
  return r;
};

let server, base;
const call = async (method, url, body, { as = "asha", env = "dev" } = {}) => {
  const res = await fetch(`${base}${url}`, { method, headers: { "x-as": as, "x-admin-env": env, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => null) };
};
const ok = async (...a) => {
  const r = await call(...a);
  assert.ok(r.status < 400, `${a[0]} ${a[1]} -> ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
};
const lead = async (id, opts) => (await ok("GET", "/crm/leads", undefined, opts)).leads.find((l) => l.lead_id === id);

async function shop(target, id, { name = `Shop ${id}`, sub = null, account = null, days = 20 } = {}) {
  const created = new Date(Date.now() - days * DAY).toISOString();
  await target.collection("pharmacies").insertOne({ id, name, location: "Pune", created_at: created, ...(sub ? { subscription: sub } : {}), ...(account ? { account_id: account } : {}) });
  if (!account) await target.collection("users").insertOne({ id: `u_${id}`, name: `Owner ${id}`, email: `owner.${id}@example.test`, mobile: "9876543210", role: "ADMIN", pharmacy_id: id, is_primary_admin: true, verified: true, created_at: created });
}
const plan = (kind, left) => ({ plan: "COMPLETE", kind, status: "ACTIVE", starts_at: new Date(Date.now() - 5 * DAY), ends_at: new Date(Date.now() + left * DAY) });
const order = (target, id, pharmacy_id, amount, extra = {}) => target.collection("payment_orders").insertOne({ order_id: id, pharmacy_id, status: "PAID", amount_paise: amount, gateway: "CASHFREE", plan: "COMPLETE", paid_at: new Date().toISOString(), created_at: new Date().toISOString(), ...extra });

test.before(async () => {
  await shop(db, "paid", { sub: plan("PAID", 300) });
  await order(db, "o1", "paid", 1180000, { tax: { taxable_paise: 1000000 } });
  await shop(db, "branch", { account: "paid" });
  await db.collection("users").insertOne({ id: "staff1", name: "Staff", email: "staff@example.test", role: "STAFF", pharmacy_id: "paid", is_primary_admin: false, created_at: new Date().toISOString() });
  // Labelled PAID, but the checkout was free
  await shop(db, "granted", { sub: plan("PAID", 100) });
  await order(db, "o2", "granted", 0, { gateway: "NONE", promo_code: "FREE100" });
  await shop(db, "trial", { sub: plan("TRIAL", 3) });
  await order(db, "o3", "trial", 99900, { status: "ACTIVE", paid_at: null });
  await shop(db, "ended", { sub: { ...plan("TRIAL", -2) } });
  await shop(db, "none");
  await db.collection("pending_registrations").insertOne({ id: "p1", name: "Half Way", email: "half@example.test", mobile: "9000000001", pharmacy: { name: "Half Shop" }, created_at: new Date().toISOString() });

  const express = require("express");
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.adminUser = ADMINS[req.headers["x-as"]];
    next();
  });
  for (const r of ["crm", "leads", "dashboard", "analytics", "users"]) app.use(`/${r}`, require(path.join(adminDir, "routes", r)));
  app.use((err, req, res, next) => {
    console.error(err);
    res.status(500).json({ error: err.message });
  });
  await new Promise((r) => (server = app.listen(0, "127.0.0.1", r)));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

test("one lead per account, and only money received makes a paid customer", async () => {
  const { leads } = await ok("GET", "/crm/leads");
  assert.deepStrictEqual(leads.map((l) => l.lead_id).sort(), ["p1", "u_ended", "u_granted", "u_none", "u_paid", "u_trial"]);
  const status = Object.fromEntries(leads.map((l) => [l.lead_id, l.status]));
  assert.deepStrictEqual(status, { p1: "UNFINISHED", u_ended: "TRIAL_ENDED", u_granted: "GRANTED", u_none: "NO_PLAN", u_paid: "PAID", u_trial: "TRIAL" });
  const paid = leads.find((l) => l.lead_id === "u_paid");
  assert.deepStrictEqual([paid.revenue_paise, paid.taxable_paise, paid.users.map((u) => u.id), paid.linked_pharmacies.map((p) => p.id)], [1180000, 1000000, ["staff1"], ["branch"]]);
  assert.ok(leads.find((l) => l.lead_id === "u_trial").abandoned_checkout_at);
  assert.strictEqual(leads.find((l) => l.lead_id === "u_granted").offer_5050, true);
  assert.ok(!("_orders" in paid));

  const o = await ok("GET", "/crm/overview");
  assert.strictEqual(o.revenue.total_paise, 1180000);
  assert.deepStrictEqual([o.leads.total, o.leads.converted, o.leads.granted, o.leads.conversion_rate], [6, 1, 1, 20]);
  assert.deepStrictEqual([o.contacts.to_contact, o.contacts.planned, o.contacts.left], [5, 15, 15]);
  assert.strictEqual(o.attention.trials_ending, 1);

  const m = (await ok("GET", "/dashboard/metrics")).metrics;
  assert.deepStrictEqual([m.paid_customers, m.granted, m.total_leads, m.revenue_paise], [1, 1, 5, 1180000]);
  const f = await ok("GET", "/analytics/funnel");
  assert.deepStrictEqual(f.funnel.map((s) => s.count), [6, 5, 4, 1]);
  assert.strictEqual((await ok("GET", "/dashboard/trends")).timeline.reduce((s, d) => s + d.subscriptions, 0), 1);
  const users = (await ok("GET", "/users")).users;
  assert.strictEqual(users.find((u) => u.id === "u_granted").total_paid_paise, 0);
  assert.strictEqual((await ok("GET", "/users/u_granted")).stage.code, "COMPLIMENTARY");
  assert.strictEqual((await ok("GET", "/users/u_paid")).stage.code, "PAYING");
});

test("contacting: checkpoint, finish once, count of three", async () => {
  const a = await ok("POST", "/crm/leads/u_trial/contacts", { channel: "CALL" }, { as: "ravi" });
  assert.strictEqual(a.contact.status, "OPEN");
  // Pressed again, or reloaded: the same checkpoint
  const again = await ok("POST", "/crm/leads/u_trial/contacts", {}, { as: "ravi" });
  assert.deepStrictEqual([again.resumed, again.contact.id], [true, a.contact.id]);
  assert.strictEqual((await ok("GET", "/crm/contacts/open", undefined, { as: "ravi" })).contacts.length, 1);
  assert.strictEqual((await ok("GET", "/crm/contacts/open")).contacts.length, 0);
  const busy = await call("POST", "/crm/leads/u_trial/contacts", {});
  assert.deepStrictEqual([busy.status, busy.data.code, busy.data.by.name], [409, "IN_PROGRESS", "Ravi"]);
  // An open contact isn't a count yet
  assert.strictEqual((await lead("u_trial")).week.done, 0);

  const url = `/crm/contacts/${a.contact.id}/finish`;
  assert.strictEqual((await call("POST", url, { outcome: "ANSWERED" }, { as: "ravi" })).status, 400);
  const done = await ok("POST", url, { outcome: "ANSWERED", new_stage: { label: "Wants a discount", tone: "cyan" }, note: "Asked for a yearly price", next_follow_up_at: new Date(Date.now() - 36e5).toISOString() }, { as: "ravi" });
  assert.strictEqual(done.duplicate, false);
  assert.deepStrictEqual([done.lead.week.done, done.lead.week.left, done.lead.stage.label, done.lead.stage.by.name, done.lead.stage.custom], [1, 2, "Wants a discount", "Ravi", true]);
  const twice = await ok("POST", url, { outcome: "NO_ANSWER" }, { as: "ravi" });
  assert.deepStrictEqual([twice.duplicate, twice.contact.outcome, twice.lead.week.done], [true, "ANSWERED", 1]);

  // Not answered: the time it rang is kept, no type needed, still one contact
  const b = await ok("POST", "/crm/leads/u_trial/contacts", {});
  const rang = new Date(Date.now() - 6e5).toISOString();
  const missed = await ok("POST", `/crm/contacts/${b.contact.id}/finish`, { outcome: "NO_ANSWER", rang_at: rang });
  assert.deepStrictEqual([new Date(missed.contact.rang_at).toISOString(), missed.lead.week.done, missed.lead.week.missed, missed.lead.stage.label], [rang, 2, 1, "Wants a discount"]);
  await ok("POST", "/crm/leads/u_trial/whatsapp", { text: "I tried to call you", template: "missed", contact_id: b.contact.id });
  assert.strictEqual((await lead("u_trial")).week.done, 2);

  const c = await ok("POST", "/crm/leads/u_trial/contacts", {});
  const third = await ok("POST", `/crm/contacts/${c.contact.id}/finish`, { outcome: "NOT_CONNECTED" });
  assert.deepStrictEqual([third.lead.week.done, third.lead.week.left], [3, 0]);

  const d = await ok("GET", "/crm/leads/u_trial");
  assert.deepStrictEqual([d.weeks.length, d.weeks[0].done, d.weeks[0].answered], [1, 3, 1]);
  assert.deepStrictEqual([d.notes[0].text, d.notes[0].author], ["Asked for a yearly price", "Ravi"]);
  assert.ok(d.weeks[0].contacts.find((x) => x.id === b.contact.id).whatsapp_sent_at);
  assert.deepStrictEqual([...new Set(d.events.map((e) => e.type))].sort(), ["CONTACT", "FOLLOW_UP", "NOTE", "STAGE", "WHATSAPP"]);
  const o = await ok("GET", "/crm/overview");
  assert.deepStrictEqual([o.contacts.made, o.contacts.answered, o.contacts.missed, o.contacts.left, o.contacts.progress[3].leads], [3, 1, 2, 12, 1]);
  assert.deepStrictEqual(o.contacts.by_admin.map((x) => [x.name, x.contacts]), [["Asha", 2], ["Ravi", 1]]);
  assert.strictEqual(o.attention.follow_ups_due, 1);

  // A mistake can be taken back by its author or a manager, not by others
  assert.strictEqual((await call("DELETE", `/crm/contacts/${c.contact.id}`, undefined, { as: "ravi" })).status, 403);
  assert.strictEqual((await ok("DELETE", `/crm/contacts/${c.contact.id}`)).lead.week.done, 2);
});

test("a new week starts at zero and the old one stays", async () => {
  const { weekOf, shiftWeek } = require(path.join(adminDir, "services", "crm", "week"));
  assert.strictEqual(weekOf("2026-12-06T18:29:00Z"), "2026-11-30"); // Sunday 23:59 in India
  assert.strictEqual(weekOf("2026-12-06T18:31:00Z"), "2026-12-07"); // Monday 00:01
  const last = shiftWeek(weekOf(), -1);
  await db.collection("crm_contacts").insertOne({ id: "old", lead_id: "u_ended", status: "DONE", outcome: "ANSWERED", week: last, started_at: new Date(Date.now() - 7 * DAY), ended_at: new Date(Date.now() - 7 * DAY), by: { id: "a1", name: "Asha" } });
  assert.strictEqual((await lead("u_ended")).week.done, 0);
  const before = (await ok("GET", `/crm/leads?week=${last}`)).leads.find((l) => l.lead_id === "u_ended");
  assert.deepStrictEqual([before.week.key, before.week.done], [last, 1]);
  assert.strictEqual((await ok("GET", "/crm/leads/u_ended")).weeks[0].week, last);
});

test("lead types, roles and assignment", async () => {
  const r = await ok("PUT", "/crm/leads/u_none/stage", { stage: "NOT_INTERESTED" });
  assert.deepStrictEqual([r.lead.week.in_list, r.lead.week.left, r.lead.stage.by.name], [false, 0, "Asha"]);
  assert.strictEqual((await call("PUT", "/crm/leads/u_none/stage", { stage: "NOPE" })).status, 400);
  // The same name again is the same type
  await ok("PUT", "/crm/leads/u_none/stage", { new_stage: { label: "wants a  DISCOUNT" } });
  const s = await ok("GET", "/crm/settings");
  assert.strictEqual(s.stages.filter((x) => x.custom).length, 1);
  assert.strictEqual(s.stages.find((x) => x.custom).created_by.name, "Ravi");
  // Archived, then named again
  const id = s.stages.find((x) => x.custom).id;
  await ok("PUT", `/crm/settings/stages/${id}`, { archived: true });
  assert.strictEqual((await call("PUT", "/crm/leads/u_none/stage", { stage: id })).status, 400);
  await ok("PUT", "/crm/leads/u_none/stage", { new_stage: { label: "Wants a discount" } });

  assert.strictEqual((await ok("PUT", "/crm/leads/u_none/assign", { admin_id: "a2" })).lead.assigned_to.name, "Ravi");
  for (const [m, u, b] of [["POST", "/crm/leads/u_none/contacts", {}], ["POST", "/crm/leads/u_none/notes", { text: "x" }], ["PUT", "/crm/leads/u_none/stage", { stage: "HOT" }], ["POST", "/leads/offer:1/note", { text: "x" }]])
    assert.strictEqual((await call(m, u, b, { as: "sam" })).status, 403, u);
  assert.strictEqual((await call("POST", "/crm/leads/u_none/convert", { type: "PLAN", amount: 5, paid_on: "2026-01-01" }, { as: "ravi" })).status, 403);
  // Opening a staff member leads to the owner
  assert.strictEqual((await ok("GET", "/crm/leads/staff1")).lead.lead_id, "u_paid");
  // Notes are signed by the session, whatever the browser sends
  const n = await ok("POST", "/leads/offer:1/note", { text: "Called", author: "Someone Else" }, { as: "ravi" });
  assert.strictEqual(n.note.author, "Ravi");
});

test("converted by hand, and payments that were not sales", async () => {
  const r = await ok("POST", "/crm/leads/u_ended/convert", { type: "ADDON", amount: 2500, paid_on: "2026-11-01", note: "Bank transfer" });
  assert.deepStrictEqual([r.lead.status, r.lead.conversion, r.lead.revenue_paise, r.lead.week.in_list], ["PAID_LAPSED", "MANUAL", 250000, false]);
  assert.strictEqual((await ok("GET", "/crm/overview")).revenue.total_paise, 1430000);
  assert.strictEqual((await call("POST", "/crm/leads/p1/convert", { type: "PLAN", amount: 5, paid_on: "2026-01-01" })).status, 400);
  await ok("DELETE", "/crm/leads/u_ended/convert");
  assert.strictEqual((await lead("u_ended")).converted, false);

  const off = await ok("PUT", "/crm/payments/o1/sale", { counts: false, reason: "Test payment" });
  assert.deepStrictEqual([off.lead.status, off.lead.revenue_paise], ["GRANTED", 0]);
  const p = await ok("GET", "/crm/payments");
  assert.deepStrictEqual([p.totals.sales, p.payments.find((x) => x.order_id === "o1").not_a_sale.by.name], [0, "Asha"]);
  assert.strictEqual((await ok("GET", "/users/u_paid")).stage.code, "COMPLIMENTARY");
  await ok("PUT", "/crm/payments/o1/sale", { counts: true });
  assert.strictEqual((await lead("u_paid")).status, "PAID");
  assert.strictEqual((await call("PUT", "/crm/payments/o2/sale", { counts: true })).status, 400);
  assert.ok((await ok("GET", "/crm/activity")).events.some((e) => e.type === "SALE_COUNTED"));
  assert.ok((await ok("GET", "/crm/activity?admin=a2&type=CONTACT")).events.every((e) => e.by.id === "a2" && e.type === "CONTACT"));
});

test("history follows someone who finishes signing up later", async () => {
  const c = await ok("POST", "/crm/leads/p1/contacts", {});
  await ok("POST", `/crm/contacts/${c.contact.id}/finish`, { outcome: "ANSWERED", stage: "HOT", note: "Will finish tonight" });
  await db.collection("pending_registrations").deleteOne({ id: "p1" });
  await shop(db, "half", { days: 0 });
  await db.collection("users").updateOne({ id: "u_half" }, { $set: { email: "half@example.test" } });
  const l = await lead("u_half");
  assert.deepStrictEqual([l.week.done, l.stage.id, l.notes_count], [1, "HOT", 1]);
  assert.strictEqual((await ok("GET", "/crm/leads/p1")).lead.lead_id, "u_half");
});

test("production's history: only the two who paid, once, and reversible", async () => {
  const old = "2026-10-05T10:00:00.000Z";
  await shop(prod, "t", { name: "TRUCARE PHARMACY", sub: plan("PAID", 200) });
  await order(prod, "pt", "t", 500000, { paid_at: old });
  await shop(prod, "j", { name: "JOHN CHEMIST AND COSMETICS", sub: plan("PAID", 200) });
  await shop(prod, "x", { name: "Other Shop", sub: plan("PAID", 200) });
  await order(prod, "px", "x", 500000, { paid_at: old });
  await shop(prod, "y", { name: "New Customer", sub: plan("PAID", 200) });
  await order(prod, "py", "y", 700000, { paid_at: "2026-12-20T10:00:00.000Z" });
  const env = { env: "prod" };
  const st = async () => Object.fromEntries((await ok("GET", "/crm/leads", undefined, env)).leads.map((l) => [l.lead_id, l.status]));
  assert.deepStrictEqual(await st(), { u_t: "PAID", u_j: "PAID", u_x: "GRANTED", u_y: "PAID" });
  // No online payment for John Chemist: converted, amount to be added
  assert.strictEqual((await ok("GET", "/crm/leads/u_j", undefined, env)).manual_conversion.amount_paise, 0);
  // Put back by an admin: it stays put back
  await ok("PUT", "/crm/payments/px/sale", { counts: true }, env);
  assert.strictEqual((await st()).u_x, "PAID");
});
