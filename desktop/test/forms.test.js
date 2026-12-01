// Required fields chosen by the pharmacy (Settings, Forms & bills) and terms on
// bill PDFs, through the backend's real routes on the local database.
// Run with: npm run prepare:backend && ELECTRON_RUN_AS_NODE=1 electron --test test/forms.test.js
const test = require("node:test");
const assert = require("node:assert");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const zlib = require("zlib");
const { startServer, WINDOW_HEADER } = require("../server");

const root = path.join(__dirname, "..");
const backendDir = path.join(root, "backend");
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-forms-"));
const quiet = { warn() {}, error: console.error, log() {} };
let s, base, token, supplier, batch;

const call = async (method, url, body, { raw = false } = {}) => {
  const res = await fetch(base + url, {
    method,
    headers: { [WINDOW_HEADER]: "win", ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (raw) return res;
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
const required = (r, field) => {
  assert.strictEqual(r.status, 400, JSON.stringify(r.data));
  assert.strictEqual(r.data.code, "FIELD_REQUIRED", JSON.stringify(r.data));
  assert.strictEqual(r.data.field, field);
};
// What a pull from the cloud would bring down after the owner saves Settings
const setRules = (rules) => s.db.collection("pharmacies").updateOne({ id: "ph1" }, { $set: { form_rules: rules } });
const pages = (pdf) => (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) || []).length;
// Text of an uncompressed or Flate-compressed PDF, for checking what was drawn
function pdfText(pdf) {
  const raw = pdf.toString("latin1");
  let out = raw;
  for (const m of raw.matchAll(/stream\r?\n([\s\S]*?)endstream/g)) {
    try {
      out += zlib.inflateSync(Buffer.from(m[1], "latin1")).toString("latin1");
    } catch {}
  }
  return out;
}

test.before(async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const config = { cloudUrl: "http://127.0.0.1:9", licencePublicKey: publicKey.export({ type: "spki", format: "pem" }) };
  s = await startServer({ dataDir, backendDir, webDir: null, dbKey: "ab".repeat(32), catalogKey: "cd".repeat(32), windowSecret: "win", config, port: 0, log: quiet });
  const body = Buffer.from(JSON.stringify({ device_id: "d1", pharmacy_id: "ph1", user_id: "u1", plan: "COMPLETE", valid_until: Date.now() + 86400000 })).toString("base64url");
  const licence = `${body}.${crypto.sign(null, Buffer.from(body), privateKey).toString("base64url")}`;
  for (const [k, v] of Object.entries({ device_token: "t", device_id: "d1", pharmacy_id: "ph1", user_id: "u1", licence, snapshot_done: "1" })) s.db.setMeta(k, v);
  const sub = { plan: "COMPLETE", kind: "PAID", status: "ACTIVE", starts_at: new Date().toISOString(), ends_at: new Date(Date.now() + 864e5).toISOString() };
  await s.db.collection("pharmacies")._putRaw({ _id: "a".repeat(24), id: "ph1", name: "Forms Test Pharmacy With A Rather Long Name", location: "Shop 4, Main Road, Pune", subscription: sub });
  await s.db.collection("users")._putRaw({ _id: "b".repeat(24), id: "u1", name: "Owner", email: "o@example.test", role: "ADMIN", pharmacy_id: "ph1", is_primary_admin: true, verified: true, token_version: 0 });
  base = `http://127.0.0.1:${s.port}`;
  token = (await ok("POST", "/api/auth/refresh")).token;

  supplier = (await ok("POST", "/api/suppliers", { name: "Sai Distributors" })).supplier;
  await ok("POST", "/api/products", { name: "Dolo 650", manufacturer: "Micro Labs", category: "Tablet", units_per_pack: 15, mrp: 30, gst_percent: 12 });
  await ok("POST", "/api/purchases", {
    supplier_id: supplier.id,
    supplier_name: "Sai Distributors",
    invoice_no: "F-1",
    purchase_date: "2026-11-01",
    payment_status: "Paid",
    amount_paid: 300,
    payment_mode: "Cash",
    items: [{ product_name: "Dolo 650", batch_no: "D1", expiry_date: "2028-06", quantity: 10, units_per_pack: 15, purchase_price: 20, mrp: 30, selling_price: 30, gst_percent: 12 }],
  });
  const inv = await ok("GET", "/api/inventory?search=Dolo");
  batch = (inv.items || inv.inventory || inv.data || inv).find((r) => /Dolo/.test(r.product_name));
  if (batch.batches?.length) batch = batch.batches[0];
});

test.after(async () => {
  await s.stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const billBody = (extra = {}) => ({
  customer_name: "Ravi Kumar",
  is_paid: true,
  payment_mode: "Cash",
  items: [{ inventory_id: batch.id, product_name: batch.product_name, batch_no: batch.batch_no, expiry_date: batch.expiry_date, quantity: 1, unit_price: 2, purchase_price: 1.33, gst_percent: 12, units_per_pack: 15 }],
  ...extra,
});

test("by default a new customer's mobile is required, and the app gets the rules", async () => {
  const me = await ok("GET", "/api/auth/me");
  assert.strictEqual(me.pharmacy.form_rules.billing.customer_mobile, "required");
  assert.strictEqual(me.pharmacy.form_rules.purchase.batch_no, "optional");
  assert.strictEqual(me.pharmacy.bill_terms.enabled, false);
  const r = await call("POST", "/api/bills", billBody());
  assert.strictEqual(r.data.code, "CUSTOMER_MOBILE");
  const forms = await ok("GET", "/api/pharmacy/form-rules");
  assert.ok(forms.forms.billing.fields.some((f) => f.key === "customer_mobile"));
});

test("mobile made optional: a new customer saves without one; a wrong one is still refused", async () => {
  await setRules({ billing: { customer_mobile: "optional" } });
  const b = await ok("POST", "/api/bills", billBody());
  assert.ok(b.bill?.id || b.id);
  const wrong = await call("POST", "/api/bills", billBody({ customer_name: "Neha", customer_mobile: "12345" }));
  assert.strictEqual(wrong.data.code, "CUSTOMER_MOBILE");
  // Walk-in bills never ask
  await ok("POST", "/api/bills", billBody({ customer_name: "Walk-in", walk_in: true }));
});

test("other billing fields made required are refused when empty, on new bills", async () => {
  await setRules({ billing: { customer_mobile: "optional", doctor_name: "required", customer_address: "required", payment_mode: "required" } });
  required(await call("POST", "/api/bills", billBody({ customer_name: "Anil", customer_details: { address: "12 MG Road" } })), "doctor_name");
  required(await call("POST", "/api/bills", billBody({ customer_name: "Anil", doctor: "Dr Rao" })), "customer_address");
  required(await call("POST", "/api/bills", billBody({ customer_name: "Anil", doctor: "Dr Rao", customer_details: { address: "12 MG Road" }, payment_mode: "" })), "payment_mode");
  const okBill = await ok("POST", "/api/bills", billBody({ customer_name: "Anil", doctor: "Dr Rao", customer_details: { address: "12 MG Road" } }));
  assert.ok(okBill);
  // A walk-in still needs only the non-customer fields (the doctor here)
  required(await call("POST", "/api/bills", billBody({ customer_name: "Walk-in", walk_in: true })), "doctor_name");
  await ok("POST", "/api/bills", billBody({ customer_name: "Walk-in", walk_in: true, doctor: "Dr Rao" }));
});

test("purchases: invoice number and line fields made required", async () => {
  await setRules({ purchase: { invoice_no: "required", batch_no: "required", expiry_date: "required", mrp: "required" } });
  const p = (extra = {}, item = {}) => ({
    supplier_id: supplier.id,
    supplier_name: "Sai Distributors",
    purchase_date: "2026-11-02",
    payment_status: "Unpaid",
    items: [{ product_name: "Dolo 650", batch_no: "D2", expiry_date: "2028-07", quantity: 2, units_per_pack: 15, purchase_price: 20, mrp: 30, gst_percent: 12, ...item }],
    ...extra,
  });
  required(await call("POST", "/api/purchases", p()), "invoice_no");
  // Bought without bill: no invoice number asked
  await ok("POST", "/api/purchases", p({ without_bill: true }));
  required(await call("POST", "/api/purchases", p({ invoice_no: "F-2" }, { batch_no: "" })), "batch_no");
  required(await call("POST", "/api/purchases", p({ invoice_no: "F-3" }, { expiry_date: null })), "expiry_date");
  const noMrp = await call("POST", "/api/purchases", p({ invoice_no: "F-4" }, { mrp: 0 }));
  required(noMrp, "mrp");
  assert.match(noMrp.data.detail, /Dolo 650/);
  await ok("POST", "/api/purchases", p({ invoice_no: "F-5" }));
  // Drafts are work in progress: never checked
  await ok("POST", "/api/purchases/drafts", p({}, { batch_no: "" }));
});

test("suppliers: phone and GSTIN made required, on add and on edit", async () => {
  await setRules({ supplier: { contact: "required", gst_no: "required" } });
  required(await call("POST", "/api/suppliers", { name: "Om Pharma" }), "contact");
  // The purchase form's quick add sends phone / gstin
  const sup = (await ok("POST", "/api/suppliers", { name: "Om Pharma", phone: "9000000011", gstin: "27ABCDE1234F1Z5" })).supplier;
  assert.strictEqual(sup.contact, "9000000011");
  assert.strictEqual(sup.gst_no, "27ABCDE1234F1Z5");
  required(await call("PUT", `/api/suppliers/${sup.id}`, { name: "Om Pharma", contact: "", gst_no: "27ABCDE1234F1Z5" }), "contact");
  // Fields left out of an edit keep their saved value
  await ok("PUT", `/api/suppliers/${sup.id}`, { name: "Om Pharma Ltd" });
  await setRules({});
});

const LONG = [
  "Goods once sold will not be taken back or exchanged under any circumstances, including change of mind, after the patient has left the counter.",
  "Please check the medicines, the quantity, the batch number and the expiry date before leaving the counter; we can't accept complaints later.",
  "Keep all medicines out of the reach of children and store them in a cool and dry place away from direct sunlight, unless the pack says otherwise.",
  "Take medicines only as prescribed by your doctor. Do not stop a course of antibiotics early, even if you start feeling better.",
  "Schedule H and H1 medicines are sold only against a valid prescription from a registered medical practitioner, as the law requires.",
  "Refunds, where allowed, are made only in the same mode in which the bill was paid, after the returned goods are checked by the pharmacist.",
  "Prices include GST. Any dispute is subject to the jurisdiction of the local courts of the city where this pharmacy is located.",
  "Thank you for choosing us. For home delivery or refill reminders, call or WhatsApp the number printed at the top of this bill.",
];

test("terms: limits are enforced, and a bill can have its own", async () => {
  const bill = (await ok("POST", "/api/bills", billBody({ customer_name: "Walk-in", walk_in: true }))).bill;
  const tooMany = await call("POST", `/api/bills/${bill.id}/pdf`, { terms: [...LONG, "Ninth point"] });
  assert.strictEqual(tooMany.data.code, "TERMS_INVALID");
  const tooLong = await call("POST", `/api/bills/${bill.id}/pdf`, { terms: ["x".repeat(161)] });
  assert.strictEqual(tooLong.data.code, "TERMS_INVALID");
  const over = await call("POST", `/api/bills/${bill.id}/pdf`, { terms: LONG.map((t) => t.slice(0, 80)) });
  assert.strictEqual(over.data.code, "TERMS_INVALID", "640 characters in all is over the 600 limit");
  await ok("POST", `/api/bills/${bill.id}/pdf`, { terms: LONG.map((t) => t.slice(0, 75)) });
  // Saved on the bill, then back to the default with null
  await ok("POST", `/api/bills/${bill.id}/pdf`, { terms: ["Only for this bill"] });
  assert.deepStrictEqual((await s.db.collection("bills").findOne({ id: bill.id })).terms, ["Only for this bill"]);
  await ok("POST", `/api/bills/${bill.id}/pdf`, { terms: null });
  assert.strictEqual((await s.db.collection("bills").findOne({ id: bill.id })).terms, undefined);
});

test("terms print in every paper size without running off the page", async () => {
  const bill = (await ok("POST", "/api/bills", billBody({ customer_name: "Walk-in", walk_in: true }))).bill;
  // The longest list the limits allow: 600 characters
  let budget = 600;
  const terms = LONG.map((t) => {
    const cut = t.slice(0, Math.min(160, Math.max(0, budget)));
    budget -= cut.length;
    return cut;
  }).filter(Boolean);
  const { generateBillPDF } = require(path.join(backendDir, "services", "pdf.js"));
  const saved = await s.db.collection("bills").findOne({ id: bill.id });
  const pharmacy = await s.db.collection("pharmacies").findOne({ id: "ph1" });
  for (const format of ["a4", "a5", "a5_landscape", "receipt_80", "receipt_58"]) {
    const pdf = await generateBillPDF(saved, pharmacy, { format, terms });
    assert.ok(pdf.length > 1000, format);
    // Longer than the same bill without terms (the terms are drawn)
    const plain = await generateBillPDF(saved, pharmacy, { format, terms: [] });
    assert.ok(pdf.length > plain.length, `${format}: terms drawn`);
    fs.writeFileSync(path.join(os.tmpdir(), `dd-terms-${format}.pdf`), pdf);
    if (format === "a5_landscape") assert.strictEqual(pages(pdf), 2, "long terms go to a page of their own on A5 wide");
  }
  // Short terms stay under the remarks on the A5 wide bill
  const short = await generateBillPDF(saved, pharmacy, { format: "a5_landscape", terms: ["No returns without the bill."] });
  assert.strictEqual(pages(short), 1);
  // The pharmacy default, when switched on
  await s.db.collection("pharmacies").updateOne({ id: "ph1" }, { $set: { bill_terms: { enabled: true, points: ["Default point"] } } });
  const p2 = await s.db.collection("pharmacies").findOne({ id: "ph1" });
  const withDefault = await generateBillPDF(saved, p2, { format: "a4" });
  const without = await generateBillPDF(saved, pharmacy, { format: "a4" });
  assert.ok(withDefault.length > without.length, "the default terms print when switched on");
});
