// What counts as a sale. Money that reached us through the payment gateway, and
// nothing else: a free checkout (100% off code), a promo code, an admin grant or
// a plan carried over by an old migration is "granted", whatever the
// subscription says. An admin can also mark a recorded payment as not a sale
// (a test, or access given away), or record a sale made outside the app.
const isSale = (o) =>
  !!o && o.status === "PAID" && Number(o.amount_paise) > 0 && o.gateway !== "NONE" && !o.not_a_sale;

// The same rule as a MongoDB filter
const SALE_FILTER = { status: "PAID", amount_paise: { $gt: 0 }, gateway: { $ne: "NONE" }, not_a_sale: { $exists: false } };

// Money recorded as received, counted or not (what an admin may review)
const isRecordedPayment = (o) => !!o && o.status === "PAID" && Number(o.amount_paise) > 0 && o.gateway !== "NONE";

const PURPOSE = { CREDITS: "AI credits", ADDON: "Add-on" };
const purposeOf = (o) => (o.purpose === "CREDITS" ? "CREDITS" : o.purpose === "ADDON" ? "ADDON" : "PLAN");
const paidAt = (o) => o.paid_at || o.created_at;

// Before GST, from what checkout stored; credit packs are priced GST-inclusive
function taxableOf(o) {
  if (Number.isFinite(o.tax?.taxable_paise)) return o.tax.taxable_paise;
  if (Number.isFinite(o.pricing?.taxable_paise)) return o.pricing.taxable_paise;
  const pct = o.tax?.gst_percent ?? o.pricing?.gst_percent ?? o.pack_snapshot?.gst_percent ?? 18;
  return Math.round((o.amount_paise * 100) / (100 + pct));
}

module.exports = { isSale, isRecordedPayment, SALE_FILTER, PURPOSE, purposeOf, paidAt, taxableOf };
