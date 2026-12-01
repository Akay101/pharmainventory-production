// Which fields a pharmacy wants filled when it makes a record: each optional
// field of a form can be set to "required" or "optional" in Settings, Forms.
// Stored on the pharmacy (pharmacies.form_rules = { billing: { customer_mobile:
// "optional", ... } }), so it applies to everyone in the pharmacy and reaches the
// desktop app with the pharmacy record. Fields a record can't exist without
// (a bill's items, a purchase's supplier) aren't listed: they are always required.
//
// Shared by the API and the desktop app.
// The app reads the forms from GET /api/pharmacy/form-rules and the rules from
// the pharmacy on /auth/me, so there is no copy to keep in sync.

const FORMS = {
  billing: {
    label: "Billing",
    hint: "New and edited sale bills. Walk-in bills never ask for customer details.",
    fields: [
      { key: "customer_mobile", label: "Customer mobile", hint: "For customers not yet on your list", default: "required" },
      { key: "customer_email", label: "Customer email", default: "optional" },
      { key: "doctor_name", label: "Doctor name", default: "optional" },
      { key: "customer_address", label: "Customer address", default: "optional" },
      { key: "customer_city", label: "Customer city", default: "optional" },
      { key: "customer_pincode", label: "Customer pincode", default: "optional" },
      { key: "customer_gender", label: "Customer gender", default: "optional" },
      { key: "customer_dob", label: "Customer date of birth", default: "optional" },
      { key: "customer_gstin", label: "Customer GSTIN", default: "optional" },
      { key: "payment_mode", label: "Payment mode", hint: "When money is taken on the bill", default: "optional" },
    ],
  },
  purchase: {
    label: "Purchases",
    hint: "New and edited purchase bills.",
    fields: [
      { key: "invoice_no", label: "Supplier invoice number", hint: "Not asked when 'Bought without bill' is ticked", default: "optional" },
      { key: "batch_no", label: "Batch number (every line)", default: "optional" },
      { key: "expiry_date", label: "Expiry date (every line)", default: "optional" },
      { key: "mrp", label: "MRP (every line)", default: "optional" },
      { key: "hsn_no", label: "HSN code (every line)", default: "optional" },
      { key: "payment_mode", label: "Payment mode", hint: "When the purchase is paid or part paid", default: "optional" },
    ],
  },
  supplier: {
    label: "Suppliers",
    hint: "Adding or editing a supplier.",
    fields: [
      { key: "contact", label: "Phone", default: "optional" },
      { key: "email", label: "Email", default: "optional" },
      { key: "address", label: "Address", default: "optional" },
      { key: "gst_no", label: "GSTIN", default: "optional" },
      { key: "dl_no", label: "Drug licence number", default: "optional" },
    ],
  },
};

const VALUES = ["required", "optional"];

// The pharmacy's rules with every field filled in (defaults where unset)
function rulesOf(pharmacy) {
  const stored = (pharmacy && pharmacy.form_rules) || {};
  const out = {};
  for (const [form, def] of Object.entries(FORMS)) {
    out[form] = {};
    for (const f of def.fields) {
      const v = stored[form]?.[f.key];
      out[form][f.key] = VALUES.includes(v) ? v : f.default;
    }
  }
  return out;
}

// Keep only known forms, fields and values
function sanitize(input) {
  const out = {};
  for (const [form, def] of Object.entries(FORMS)) {
    out[form] = {};
    for (const f of def.fields) {
      const v = input?.[form]?.[f.key];
      out[form][f.key] = VALUES.includes(v) ? v : f.default;
    }
  }
  return out;
}

const required = (rules, form, key) => rules?.[form]?.[key] === "required";
const filled = (v) => v !== undefined && v !== null && String(typeof v === "object" ? v.name || "" : v).trim() !== "";
const labelOf = (form, key) => FORMS[form].fields.find((f) => f.key === key)?.label || key;

const missing = (form, key, extra = "") => ({
  status: 400,
  body: { code: "FIELD_REQUIRED", form, field: key, detail: `${labelOf(form, key)} is required by your pharmacy's settings${extra}. Fill it in, or change it in Settings, Forms.` },
});

/**
 * A bill as sent. `customer`: the stored customer when one is picked (its saved
 * details count). Returns null or { status, body }.
 */
function checkBill(rules, body = {}, { walkIn = false, customer = null, newCustomer = false } = {}) {
  const r = rules?.billing || {};
  const d = body.customer_details || {};
  const has = (key, bodyValue, stored) => filled(bodyValue) || filled(stored);
  if (!walkIn) {
    if (newCustomer && r.customer_mobile === "required" && !filled(body.customer_mobile)) return missing("billing", "customer_mobile");
    if (r.customer_email === "required" && !has("email", body.customer_email, customer?.email)) return missing("billing", "customer_email");
    for (const k of ["address", "city", "pincode", "gender", "dob", "gstin"]) {
      if (r[`customer_${k}`] === "required" && !has(k, d[k], customer?.[k])) return missing("billing", `customer_${k}`);
    }
  }
  if (r.doctor_name === "required" && !filled(body.doctor) && !filled(body.doctor_name)) return missing("billing", "doctor_name");
  const on = (v) => v === true || v === "true";
  const takesMoney = on(body.is_paid) || on(body.is_advance_paid) || (on(body.is_credit) && Number(body.paid_now) > 0) || body.is_paid === undefined;
  if (r.payment_mode === "required" && takesMoney && !["Cash", "UPI", "Card"].includes(body.payment_mode)) return missing("billing", "payment_mode");
  return null;
}

function checkPurchase(rules, body = {}) {
  const r = rules?.purchase || {};
  if (r.invoice_no === "required" && !(body.without_bill === true || body.without_bill === "true") && !filled(body.invoice_no)) return missing("purchase", "invoice_no");
  const items = Array.isArray(body.items) ? body.items.filter((i) => filled(i?.product_name)) : [];
  for (const key of ["batch_no", "expiry_date", "mrp", "hsn_no"]) {
    if (r[key] !== "required") continue;
    const bad = items.find((i) => (key === "mrp" ? !(Number(i.mrp ?? i.mrp_pack ?? i.mrp_per_unit) > 0) : !filled(i[key])));
    if (bad) return missing("purchase", key, ` (missing on "${String(bad.product_name).slice(0, 60)}")`);
  }
  const paid = ["Paid", "Partial"].includes(body.payment_status);
  if (r.payment_mode === "required" && paid && !["Cash", "UPI", "Card"].includes(body.payment_mode)) return missing("purchase", "payment_mode");
  return null;
}

// Suppliers: `existing` is the stored record on an edit (a field
// left out of the edit keeps its saved value)
function checkSimple(rules, form, body = {}, existing = null) {
  const r = rules?.[form] || {};
  for (const f of FORMS[form].fields) {
    if (r[f.key] !== "required") continue;
    const v = f.key in body ? body[f.key] : existing?.[f.key];
    if (!filled(v)) return missing(form, f.key);
  }
  return null;
}

// The form rules of a pharmacy, read fresh
async function load(db, pharmacyId) {
  const p = await db.collection("pharmacies").findOne({ id: pharmacyId }, { projection: { _id: 0, form_rules: 1 } });
  return rulesOf(p);
}

module.exports = { FORMS, VALUES, rulesOf, sanitize, checkBill, checkPurchase, checkSimple, load };
