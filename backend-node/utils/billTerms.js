// Terms and conditions printed on bill PDFs.
//
// The pharmacy keeps a default list in Settings (pharmacies.bill_terms =
// { enabled, points }); a bill can carry its own list, set while making its PDF
// (bills.terms: an array, [] for none; absent = the pharmacy's default).
// Limits keep every layout tidy: the PDFs wrap each point and never overflow.
//
// Shared by the API and the desktop app.
// KEEP IN SYNC with frontend/src/lib/billTerms.js (limits and default points)

const LIMITS = { points: 8, pointChars: 160, totalChars: 600 };

const SAMPLE_POINTS = [
  "Goods once sold will not be taken back or exchanged.",
  "Please check the medicines, quantity and expiry before leaving the counter.",
  "Keep medicines out of reach of children. Use as directed by your doctor.",
  "Subject to local jurisdiction.",
];

const tidy = (s) => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();

/** Clean a list from a client: { points } or { error } */
function clean(input) {
  if (input === null || input === undefined) return { points: null };
  if (!Array.isArray(input)) return { error: "Terms must be a list of points" };
  const points = input.map(tidy).filter(Boolean);
  if (points.length > LIMITS.points) return { error: `At most ${LIMITS.points} points` };
  const long = points.find((p) => p.length > LIMITS.pointChars);
  if (long) return { error: `Each point can be at most ${LIMITS.pointChars} characters ("${long.slice(0, 30)}…" is ${long.length})` };
  const total = points.reduce((n, p) => n + p.length, 0);
  if (total > LIMITS.totalChars) return { error: `Terms can be at most ${LIMITS.totalChars} characters in all (these are ${total})` };
  return { points };
}

// The pharmacy's default, as stored (off with the sample points until set up)
function termsOf(pharmacy) {
  const t = pharmacy?.bill_terms;
  if (!t || !Array.isArray(t.points)) return { enabled: false, points: SAMPLE_POINTS, configured: false };
  return { enabled: !!t.enabled, points: t.points, configured: true };
}

// What a bill prints: its own list, else the pharmacy's default when switched on
function forBill(bill, pharmacy) {
  if (Array.isArray(bill?.terms)) return bill.terms;
  const t = termsOf(pharmacy);
  return t.enabled ? t.points : [];
}

module.exports = { LIMITS, SAMPLE_POINTS, clean, termsOf, forBill };
