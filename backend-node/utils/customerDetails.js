// Optional customer details beyond name, mobile and email: address, city,
// pincode, gender, date of birth and GSTIN. All optional, but what is entered
// has to be right, so a bill or the customer list never stores a half-typed
// pincode or a GSTIN that can't be one.

const FIELDS = ["address", "city", "pincode", "gender", "dob", "gstin"];
const GENDERS = ["Male", "Female", "Other"];
// 2 state digits, PAN (5 letters, 4 digits, 1 letter), entity number, Z, check character
const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const text = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

// { details, errors }: details holds only the fields that were sent (an empty
// string clears a field: null); errors maps a field to what's wrong with it
function cleanCustomerDetails(input) {
  const details = {};
  const errors = {};
  if (!input || typeof input !== "object") return { details, errors };
  for (const field of FIELDS) {
    if (input[field] === undefined) continue;
    const raw = input[field];
    if (raw === null || String(raw).trim() === "") {
      details[field] = null;
      continue;
    }
    if (field === "address") {
      const v = text(raw, 300);
      if (v.length < 3) errors.address = "Address is too short";
      else details.address = v;
    } else if (field === "city") {
      const v = text(raw, 60);
      if (!/^[\p{L}][\p{L} .'-]*$/u.test(v)) errors.city = "City can have letters only";
      else details.city = v;
    } else if (field === "pincode") {
      const v = String(raw).replace(/\s/g, "");
      if (!/^[1-9]\d{5}$/.test(v)) errors.pincode = "Pincode must be 6 digits";
      else details.pincode = v;
    } else if (field === "gender") {
      const v = GENDERS.find((g) => g.toLowerCase() === String(raw).trim().toLowerCase());
      if (!v) errors.gender = "Choose Male, Female or Other";
      else details.gender = v;
    } else if (field === "dob") {
      const v = String(raw).trim();
      const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00Z`) : null;
      const valid = d && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
      const age = valid ? (Date.now() - d.getTime()) / (365.25 * 86400000) : -1;
      if (!valid) errors.dob = "Enter a real date";
      else if (age < 0) errors.dob = "Date of birth can't be in the future";
      else if (age > 120) errors.dob = "Date of birth is too far back";
      else details.dob = v;
    } else if (field === "gstin") {
      const v = String(raw).replace(/\s/g, "").toUpperCase();
      if (!GSTIN_RE.test(v)) errors.gstin = "GSTIN must be 15 characters, like 27ABCDE1234F1Z5";
      else details.gstin = v;
    }
  }
  return { details, errors };
}

// The first problem, worded for a toast or a 400
const firstError = (errors) => Object.values(errors)[0] || null;

module.exports = { FIELDS, GENDERS, cleanCustomerDetails, firstError };
