// Every lead, worked out from the live data: one per pharmacy account (the
// person who registered it), plus signups that never finished. Staff logins and
// linked pharmacies belong to their account and are never leads themselves.
const { describe } = require("../billing/subscriptions");
const { offerIndex } = require("../offerLeads");
const sales = require("./sales");
const { getSettings, stageOf } = require("./settings");
const { weekOf } = require("./week");

const ms = (d) => (d ? new Date(d).getTime() || 0 : 0);

// Where the account stands commercially
const STATUS = {
  PAID: { label: "Paid customer", tone: "emerald" },
  PAID_LAPSED: { label: "Paid, plan ended", tone: "orange" },
  GRANTED: { label: "Granted free", tone: "blue" },
  GRANT_ENDED: { label: "Free access ended", tone: "cyan" },
  TRIAL: { label: "On trial", tone: "amber" },
  TRIAL_ENDED: { label: "Trial ended", tone: "rose" },
  NO_PLAN: { label: "Never started", tone: "slate" },
  UNFINISHED: { label: "Didn't finish sign-up", tone: "zinc" },
};
const CONVERTED = new Set(["PAID", "PAID_LAPSED"]);

function statusOf(sub, converted) {
  if (converted) return sub.status === "ACTIVE" || sub.status === "TRIAL" ? "PAID" : sub.status === "NONE" ? "PAID" : "PAID_LAPSED";
  if (sub.status === "ACTIVE") return "GRANTED";
  if (sub.status === "TRIAL") return "TRIAL";
  if (sub.status === "EXPIRED") return sub.kind === "TRIAL" ? "TRIAL_ENDED" : "GRANT_ENDED";
  return "NO_PLAN";
}

const ORDER_FIELDS = { _id: 0, order_id: 1, pharmacy_id: 1, account_id: 1, status: 1, purpose: 1, plan: 1, "plan_snapshot.name": 1, "pack_snapshot.label": 1, "pack_snapshot.gst_percent": 1, addon: 1, amount_paise: 1, gateway: 1, payment_id: 1, promo_code: 1, paid_at: 1, created_at: 1, tax: 1, "pricing.taxable_paise": 1, "pricing.gst_percent": 1, not_a_sale: 1 };

async function loadAccounts(db, { week = weekOf(), withOffer = true } = {}) {
  const [users, pharmacies, orders, pending, crm, contacts, settings, offer] = await Promise.all([
    db.collection("users").find({}, { projection: { _id: 0, id: 1, name: 1, email: 1, mobile: 1, role: 1, pharmacy_id: 1, is_primary_admin: 1, verified: 1, created_at: 1, last_login_at: 1, disabled_at: 1 } }).toArray(),
    db.collection("pharmacies").find({}, { projection: { _id: 0, id: 1, name: 1, pharmacy_name: 1, location: 1, contact: 1, account_id: 1, subscription: 1, created_at: 1, removed_at: 1 } }).toArray(),
    db.collection("payment_orders").find({}, { projection: ORDER_FIELDS }).toArray(),
    db.collection("pending_registrations").find({}, { projection: { _id: 0, password_hash: 0, password: 0 } }).toArray(),
    db.collection("admin_leads").find({}, { projection: { _id: 0 } }).toArray(),
    db.collection("crm_contacts").find({ status: "DONE", week }, { projection: { _id: 0, lead_id: 1, outcome: 1, ended_at: 1, by: 1 } }).toArray(),
    getSettings(db),
    withOffer ? offerIndex().catch(() => null) : null,
  ]);

  const group = (rows, key) => {
    const m = new Map();
    for (const r of rows) {
      const k = key(r);
      if (!k) continue;
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(r);
    }
    return m;
  };
  const pharmacyById = new Map(pharmacies.map((p) => [p.id, p]));
  const accountOf = (pid) => {
    const p = pharmacyById.get(pid);
    return p ? p.account_id || p.id : pid;
  };
  const usersBy = group(users, (u) => accountOf(u.pharmacy_id));
  const linkedBy = group(pharmacies.filter((p) => p.account_id && p.account_id !== p.id && !p.removed_at), (p) => p.account_id);
  const ordersBy = group(orders, (o) => accountOf(o.account_id || o.pharmacy_id));
  const contactsBy = group(contacts, (c) => c.lead_id);
  const crmBy = new Map(crm.map((c) => [c.lead_id, c]));
  const stageById = new Map(settings.stages.map((s) => [s.id, s]));

  const crmPart = (leadId, converted) => {
    const c = crmBy.get(leadId) || {};
    const done = contactsBy.get(leadId) || [];
    const stage = stageById.get(stageOf(c.status)) || settings.stages[0];
    const inList = !converted && stage.follow_up !== false;
    const target = settings.weekly_target;
    return {
      stage: { id: stage.id, label: stage.label, tone: stage.tone, custom: !!stage.custom, follow_up: stage.follow_up !== false, by: c.stage_by || null, at: c.stage_at || null },
      assigned_to: c.assigned_to && typeof c.assigned_to === "object" ? c.assigned_to : null,
      next_follow_up_at: c.next_follow_up_at || null,
      last_contact: c.last_contact || (c.last_connected_at ? { at: c.last_connected_at, outcome: "ANSWERED", by: null } : null),
      notes_count: (c.notes || []).length,
      last_note: (c.notes || []).length ? { text: c.notes[c.notes.length - 1].text, author: c.notes[c.notes.length - 1].author, at: c.notes[c.notes.length - 1].created_at } : null,
      week: {
        key: week,
        done: done.length,
        answered: done.filter((x) => x.outcome === "ANSWERED").length,
        missed: done.filter((x) => x.outcome !== "ANSWERED").length,
        target,
        left: inList ? Math.max(0, target - done.length) : 0,
        in_list: inList,
      },
    };
  };

  const leads = [];
  for (const p of pharmacies) {
    if (p.account_id && p.account_id !== p.id) continue;
    const members = (usersBy.get(p.id) || []).sort((a, b) => ms(a.created_at) - ms(b.created_at));
    // The registered owner; pharmacies from before that flag fall back to their first admin
    const owner = members.find((u) => u.is_primary_admin) || members.find((u) => u.role === "ADMIN") || members[0];
    if (!owner) continue;
    const c = crmBy.get(owner.id) || {};
    const mine = ordersBy.get(p.id) || [];
    const paid = mine.filter(sales.isSale);
    const manual = c.manual_conversion || null;
    const sub = describe(p.subscription);
    const converted = paid.length > 0 || !!manual;
    const status = statusOf(sub, converted);
    const online = paid.reduce((s, o) => s + o.amount_paise, 0);
    const manualPaise = manual?.amount_paise || 0;
    const firstSale = [...paid.map((o) => ms(sales.paidAt(o))), manual ? ms(manual.paid_on || manual.at) : 0].filter(Boolean).sort((a, b) => a - b)[0] || null;
    const open = mine.filter((o) => o.status !== "PAID").sort((a, b) => ms(b.created_at) - ms(a.created_at))[0] || null;
    const offerReg = offer?.match ? offer.match(owner.email, owner.mobile) : null;
    leads.push({
      lead_id: owner.id,
      type: "ACCOUNT",
      name: owner.name || "Unnamed",
      email: owner.email || "",
      mobile: owner.mobile || p.contact || "",
      pharmacy_id: p.id,
      pharmacy_name: p.name || p.pharmacy_name || "Unnamed pharmacy",
      location: p.location || "",
      created_at: owner.created_at || p.created_at || null,
      last_login_at: owner.last_login_at || null,
      status,
      converted,
      converted_at: firstSale ? new Date(firstSale).toISOString() : null,
      conversion: !converted ? null : paid.length ? "PAYMENT" : "MANUAL",
      plan: sub.plan ? { code: sub.plan, name: sub.package_name || null, kind: sub.kind, status: sub.status, ends_at: sub.ends_at, days_left: sub.days_left } : null,
      revenue_paise: online + manualPaise,
      online_paise: online,
      manual_paise: manualPaise,
      taxable_paise: paid.reduce((s, o) => s + sales.taxableOf(o), 0) + manualPaise,
      payments: paid.length,
      recorded_not_sales: mine.filter((o) => sales.isRecordedPayment(o) && o.not_a_sale).length,
      abandoned_checkout_at: !converted && open ? open.created_at : null,
      users: members.filter((u) => u.id !== owner.id).map((u) => ({ id: u.id, name: u.name, email: u.email, mobile: u.mobile || "", role: u.role, disabled: !!u.disabled_at, last_login_at: u.last_login_at || null })),
      linked_pharmacies: (linkedBy.get(p.id) || []).map((l) => ({ id: l.id, name: l.name, location: l.location || "", status: describe(l.subscription).status })),
      offer_5050: !!offerReg,
      _orders: mine,
      ...crmPart(owner.id, converted),
    });
  }

  // Filled in the signup form but never entered the emailed code
  const registered = new Set(users.map((u) => String(u.email || "").toLowerCase()));
  for (const r of pending) {
    if (registered.has(String(r.email || "").toLowerCase())) continue;
    const id = r.id || r.email;
    if (!id) continue;
    leads.push({
      lead_id: id,
      type: "UNFINISHED",
      name: r.name || "Unfinished sign-up",
      email: r.email || "",
      mobile: r.mobile || "",
      pharmacy_id: null,
      pharmacy_name: r.pharmacy?.name || "Not created yet",
      location: r.pharmacy?.location || "",
      created_at: r.created_at || null,
      last_login_at: null,
      status: "UNFINISHED",
      converted: false,
      converted_at: null,
      conversion: null,
      plan: null,
      revenue_paise: 0,
      online_paise: 0,
      manual_paise: 0,
      taxable_paise: 0,
      payments: 0,
      recorded_not_sales: 0,
      abandoned_checkout_at: null,
      users: [],
      linked_pharmacies: [],
      offer_5050: false,
      _orders: [],
      ...crmPart(id, false),
    });
  }
  return { leads, settings, week };
}

const publicLead = ({ _orders, ...l }) => ({ ...l, status_label: STATUS[l.status].label, status_tone: STATUS[l.status].tone });

module.exports = { STATUS, CONVERTED, loadAccounts, publicLead, ms };
