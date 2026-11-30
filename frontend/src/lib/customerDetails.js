// Checks for the customer's optional details on a bill (the server checks the
// same in backend-node/utils/customerDetails.js). Empty is always fine; what is
// typed has to be right.

export const DETAIL_FIELDS = ["address", "city", "pincode", "gender", "dob", "gstin"];
export const GENDERS = ["Male", "Female", "Other"];
const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const blank = (v) => v === undefined || v === null || String(v).trim() === "";

// Walk-in (quick billing, no customer saved): "Walk-in", "walkin", "Walk-in Customer"
export const isWalkInName = (name) => /^walk[\s-]?in(\s+customer)?$/i.test(String(name || "").trim());
// A bill's customer block is walk-in when marked so, or has no name and no customer picked
export const isWalkInInfo = (info = {}) => !info.customer_id && (info.walk_in === true || blank(info.customer_name) || isWalkInName(info.customer_name));
// A new customer needs this: 10 digits starting 6-9 (+91 or a leading 0 allowed)
export const validMobile = (v) => /^[6-9]\d{9}$/.test(mobileDigits(v));
export const todayYmd = () => new Date().toISOString().slice(0, 10);

// The digits of an Indian mobile as typed with spaces, dashes or +91
export const mobileDigits = (v) => {
  let d = String(v || "").replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return d;
};

// { field: message } for everything wrong; {} when all is fine
export function customerDetailErrors(details = {}, { mobile, email } = {}) {
  const e = {};
  if (!blank(mobile) && !/^[6-9]\d{9}$/.test(mobileDigits(mobile))) e.mobile = "Mobile must be 10 digits, starting 6-9";
  if (!blank(email) && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email).trim())) e.email = "Enter a valid email";
  const d = details || {};
  if (!blank(d.address) && String(d.address).trim().length < 3) e.address = "Address is too short";
  if (!blank(d.city) && !/^[\p{L}][\p{L} .'-]*$/u.test(String(d.city).trim())) e.city = "City can have letters only";
  if (!blank(d.pincode) && !/^[1-9]\d{5}$/.test(String(d.pincode).replace(/\s/g, ""))) e.pincode = "Pincode must be 6 digits";
  if (!blank(d.gender) && !GENDERS.includes(d.gender)) e.gender = "Choose Male, Female or Other";
  if (!blank(d.dob)) {
    const v = String(d.dob);
    const t = new Date(`${v}T00:00:00Z`);
    const age = (Date.now() - t.getTime()) / (365.25 * 86400000);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(t)) e.dob = "Enter a real date";
    else if (age < 0) e.dob = "Date of birth can't be in the future";
    else if (age > 120) e.dob = "Date of birth is too far back";
  }
  if (!blank(d.gstin) && !GSTIN_RE.test(String(d.gstin).replace(/\s/g, "").toUpperCase())) e.gstin = "GSTIN must be 15 characters, like 27ABCDE1234F1Z5";
  return e;
}

// What the bill sends: only filled fields, tidied
export function detailsPayload(details = {}) {
  const out = {};
  for (const f of DETAIL_FIELDS) {
    const v = details?.[f];
    if (blank(v)) continue;
    if (f === "gstin") out[f] = String(v).replace(/\s/g, "").toUpperCase();
    else if (f === "pincode") out[f] = String(v).replace(/\s/g, "");
    else out[f] = String(v).trim();
  }
  return out;
}

// The details a picked customer already has, for the form
export const detailsOf = (customer = {}) => Object.fromEntries(DETAIL_FIELDS.map((f) => [f, customer?.[f] || ""]));

export const filledCount = (details = {}) => DETAIL_FIELDS.filter((f) => !blank(details?.[f])).length;

// Age in years from a date of birth, for the hint beside it
export const ageFrom = (dob) => {
  if (blank(dob)) return null;
  const t = new Date(`${dob}T00:00:00Z`);
  if (isNaN(t)) return null;
  const years = Math.floor((Date.now() - t.getTime()) / (365.25 * 86400000));
  return years >= 0 && years <= 120 ? years : null;
};
