// One correction to production's payment history, confirmed by the owner on
// 3 Dec 2026: of everything recorded until then, only these two pharmacies
// really paid. Payments recorded for anyone else were tests or access given
// away, so they count as granted. Runs once; each payment can be put back from
// the CRM (Payments > Count as a sale). Payments after the cut-off are not touched.
const sales = require("./sales");

const CUTOFF = new Date("2026-12-03T18:30:00Z");
const PAID = [/trucare/i, /john\s+chemist/i];
const BY = { id: null, name: "Owner's correction", email: null };
const REASON = "Recorded before 4 Dec 2026, confirmed as granted and not paid";
let done = false;

async function applyBaseline(db, dbEnv) {
  if (dbEnv !== "prod" || done) return null;
  const settings = db.collection("crm_settings");
  if ((await settings.findOne({ _id: "baseline-2026-12" }))?.finished_at) {
    done = true;
    return null;
  }
  const pharmacies = await db.collection("pharmacies").find({}, { projection: { _id: 0, id: 1, name: 1, pharmacy_name: 1, account_id: 1 } }).toArray();
  const isPaid = (p) => PAID.some((re) => re.test(p.name || p.pharmacy_name || ""));
  // Not the data this was written for: leave everything alone
  if (!PAID.every((re) => pharmacies.some((p) => re.test(p.name || p.pharmacy_name || "")))) return null;

  const payers = new Set(pharmacies.filter(isPaid).map((p) => p.account_id || p.id));
  const accountOf = new Map(pharmacies.map((p) => [p.id, p.account_id || p.id]));
  const at = new Date();
  const orders = await db.collection("payment_orders").find(sales.SALE_FILTER, { projection: { _id: 0, order_id: 1, pharmacy_id: 1, account_id: 1, paid_at: 1, created_at: 1 } }).toArray();
  const marked = [];
  for (const o of orders) {
    const account = accountOf.get(o.account_id || o.pharmacy_id) || o.account_id || o.pharmacy_id;
    if (payers.has(account) || new Date(sales.paidAt(o)) >= CUTOFF) continue;
    await db.collection("payment_orders").updateOne({ order_id: o.order_id, not_a_sale: { $exists: false } }, { $set: { not_a_sale: { by: BY, at, reason: REASON } } });
    marked.push(o.order_id);
  }
  // Paid, but not through the app's checkout: converted, with the amount to be filled in
  const paidAccounts = new Set(orders.map((o) => accountOf.get(o.account_id || o.pharmacy_id) || o.account_id || o.pharmacy_id));
  const manual = [];
  for (const id of payers) {
    if (paidAccounts.has(id)) continue;
    const members = await db.collection("users").find({ pharmacy_id: id }, { projection: { _id: 0, id: 1, is_primary_admin: 1, role: 1, created_at: 1 } }).toArray();
    members.sort((a, b) => new Date(a.created_at || 0) - new Date(b.created_at || 0));
    const owner = members.find((u) => u.is_primary_admin) || members.find((u) => u.role === "ADMIN") || members[0];
    if (!owner) continue;
    const lead = await db.collection("admin_leads").findOne({ lead_id: owner.id });
    if (!lead?.manual_conversion) {
      await db.collection("admin_leads").updateOne(
        { lead_id: owner.id },
        { $set: { manual_conversion: { type: "PLAN", amount_paise: 0, note: "Confirmed as paid. No online payment is recorded: add the amount received.", paid_on: at.toISOString(), by: BY, at } }, $setOnInsert: { notes: [], status: "NEW", created_at: at.toISOString() } },
        { upsert: true }
      );
    }
    manual.push(owner.id);
  }
  await settings.updateOne({ _id: "baseline-2026-12" }, { $set: { finished_at: at, marked, manual } }, { upsert: true });
  done = true;
  console.log(`[CRM] payment history corrected: ${marked.length} payment(s) counted as granted`);
  return { marked, manual };
}

// Never in the way of the page that asked
const withBaseline = (req, res, next) =>
  applyBaseline(req.db, req.dbEnv)
    .catch((err) => console.error("[CRM] payment correction failed:", err.message))
    .finally(() => next());

module.exports = { applyBaseline, withBaseline };
