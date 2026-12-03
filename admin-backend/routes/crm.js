// The CRM: every lead, what they paid, and the weekly calls.
//   GET    /api/crm/overview                    money, conversions, this week's calls
//   GET    /api/crm/leads?week=                 every lead with that week's contact count
//   GET    /api/crm/leads/:id                   one lead: payments, contacts by week, notes, history
//   POST   /api/crm/leads/:id/contacts          {channel, force}  Contact pressed: open a checkpoint
//   GET    /api/crm/contacts/open               my unfinished contacts
//   POST   /api/crm/contacts/:cid/finish        {outcome, rang_at, stage|new_stage, note, next_follow_up_at}
//   DELETE /api/crm/contacts/:cid               cancel an open one, or undo a mistake
//   PUT    /api/crm/leads/:id/stage|assign|follow-up, POST notes|whatsapp, DELETE notes/:nid
//   POST   /api/crm/leads/:id/convert, DELETE   converted by hand (paid outside the app)
//   GET    /api/crm/payments                    every recorded payment, counted as a sale or not
//   PUT    /api/crm/payments/:orderId/sale      {counts, reason}
//   GET    /api/crm/activity                    who did what
//   GET/PUT /api/crm/settings                   lead types, weekly target, WhatsApp messages
const express = require("express");
const { z } = require("zod");
const { resolveDbEnv, getAdminDb } = require("../db/connections");
const { requireRole } = require("../middleware/auth");
const { audit, parseBody } = require("../services/audit");
const { withBaseline } = require("../services/crm/baseline");
const accounts = require("../services/crm/accounts");
const { overview } = require("../services/crm/stats");
const C = require("../services/crm/contacts");
const S = require("../services/crm/settings");
const sales = require("../services/crm/sales");
const { actor, logEvent } = require("../services/crm/log");
const { weekOf, isWeekKey } = require("../services/crm/week");
const { usageStats } = require("../services/journey");

const router = express.Router();
router.use(resolveDbEnv, withBaseline);

const canWork = requireRole("SUPERADMIN", "ADMIN", "OPERATOR");
const canManage = requireRole("SUPERADMIN", "ADMIN");
const isManager = (req) => ["SUPERADMIN", "ADMIN"].includes(req.adminUser?.role);

// Errors raised by the services carry their own status
const h = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (!err.status) return next(err);
    res.status(err.status).json({ error: err.message, ...(err.code ? { code: err.code } : {}), ...(err.by ? { by: err.by, started_at: err.started_at } : {}) });
  }
};

const weekParam = (req) => (isWeekKey(req.query.week) ? req.query.week : weekOf());
const load = async (req, opts = {}) => {
  let data = await accounts.loadAccounts(req.db, { week: weekParam(req), ...opts });
  if (await C.adopt(req.db, data.leads)) data = await accounts.loadAccounts(req.db, { week: weekParam(req), ...opts });
  return data;
};
async function findLead(req, id = req.params.id) {
  const { leads } = await load(req, { withOffer: false });
  let lead = leads.find((l) => l.lead_id === id);
  // Opened from a staff member or an old link to a finished sign-up
  if (!lead) lead = leads.find((l) => l.users.some((u) => u.id === id));
  if (!lead) {
    const doc = await req.db.collection("admin_leads").findOne({ lead_id: id });
    lead = doc?.moved_to ? leads.find((l) => l.lead_id === doc.moved_to) : null;
  }
  if (!lead) throw C.fail(404, "Lead not found. The account may have been deleted.");
  return lead;
}
// After a change the screen needs the lead again, up to date
const fresh = async (req, id) => accounts.publicLead(await findLead(req, id));

async function team() {
  try {
    const rows = await getAdminDb().collection("admin_users").find({ status: { $ne: "SUSPENDED" } }, { projection: { name: 1, email: 1, role: 1 } }).toArray();
    return rows.map((u) => ({ id: String(u._id), name: u.name || u.email, role: u.role }));
  } catch {
    return [];
  }
}

router.get("/overview", h(async (req, res) => {
  const data = await load(req, { withOffer: false });
  res.json({ env: req.dbEnv, this_week: weekOf(), ...(await overview(req.db, data)) });
}));

router.get("/leads", h(async (req, res) => {
  const [data, members] = await Promise.all([load(req), team()]);
  const leads = data.leads.map(accounts.publicLead).sort((a, b) => accounts.ms(b.created_at) - accounts.ms(a.created_at));
  res.json({ env: req.dbEnv, week: data.week, this_week: weekOf(), settings: data.settings, statuses: accounts.STATUS, team: members, leads });
}));

const paymentRow = (o, lead) => ({
  order_id: o.order_id,
  lead_id: lead?.lead_id || null,
  name: lead?.name || null,
  pharmacy_name: lead?.pharmacy_name || null,
  kind: sales.purposeOf(o),
  what: sales.purposeOf(o) === "PLAN" ? o.plan_snapshot?.name || o.plan || "Plan" : sales.purposeOf(o) === "CREDITS" ? o.pack_snapshot?.label || "AI credits" : "Add-on",
  amount_paise: o.amount_paise || 0,
  status: o.status,
  gateway: o.gateway || null,
  promo_code: o.promo_code || null,
  at: sales.paidAt(o),
  counts: sales.isSale(o),
  recorded: sales.isRecordedPayment(o),
  not_a_sale: o.not_a_sale || null,
});

router.get("/leads/:id", h(async (req, res) => {
  const lead = await findLead(req);
  const db = req.db;
  const [doc, contacts, events, settings, usage, members] = await Promise.all([
    db.collection("admin_leads").findOne({ lead_id: lead.lead_id }, { projection: { _id: 0 } }),
    db.collection("crm_contacts").find({ lead_id: lead.lead_id }, { projection: { _id: 0 } }).sort({ started_at: -1 }).limit(500).toArray(),
    db.collection("crm_events").find({ lead_id: lead.lead_id }, { projection: { _id: 0 } }).sort({ at: -1 }).limit(200).toArray(),
    S.getSettings(db),
    lead.pharmacy_id ? usageStats(db, lead.pharmacy_id, null).catch(() => null) : null,
    team(),
  ]);
  const weeks = new Map();
  for (const c of contacts.filter((x) => x.status === "DONE")) {
    const w = weeks.get(c.week) || { week: c.week, done: 0, answered: 0, missed: 0, contacts: [] };
    w.done += 1;
    w[c.outcome === "ANSWERED" ? "answered" : "missed"] += 1;
    w.contacts.push(c);
    weeks.set(c.week, w);
  }
  res.json({
    env: req.dbEnv,
    this_week: weekOf(),
    lead: accounts.publicLead(lead),
    manual_conversion: doc?.manual_conversion || null,
    notes: [...(doc?.notes || [])].reverse(),
    weeks: [...weeks.values()].sort((a, b) => (a.week < b.week ? 1 : -1)),
    open_contacts: contacts.filter((c) => c.status === "OPEN"),
    payments: lead._orders.map((o) => paymentRow(o, lead)).sort((a, b) => accounts.ms(b.at) - accounts.ms(a.at)),
    events,
    usage: usage && { counts: usage.counts, last_active_at: usage.last_active_at, last_bill_at: usage.bills.last_at },
    settings,
    team: members,
  });
}));

// ---- Contacting ---------------------------------------------------------------
const CHANNEL = z.enum(["CALL", "WHATSAPP", "OTHER"]);
const NEW_STAGE = z.object({ label: z.string().trim().min(2).max(40), tone: z.enum(S.TONES).optional(), follow_up: z.boolean().optional() });
const when = z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Enter a valid date and time");

router.get("/contacts/open", h(async (req, res) => {
  const me = actor(req);
  const rows = await req.db.collection("crm_contacts").find({ status: "OPEN" }, { projection: { _id: 0 } }).sort({ started_at: -1 }).toArray();
  res.json({ contacts: rows.filter((c) => C.sameAdmin(c.by, me)) });
}));

router.post("/leads/:id/contacts", canWork, h(async (req, res) => {
  const body = parseBody(z.object({ channel: CHANNEL.optional(), force: z.boolean().optional() }), req, res);
  if (!body) return;
  const lead = await findLead(req);
  res.status(201).json({ ...(await C.start(req.db, lead, actor(req), body)), lead: accounts.publicLead(lead) });
}));

const contactLead = async (req) => {
  const doc = await req.db.collection("crm_contacts").findOne({ id: req.params.cid });
  if (!doc) throw C.fail(404, "This contact was cancelled");
  // The lead may have been deleted meanwhile: the contact can still be closed
  return findLead(req, doc.lead_id).catch(() => ({ lead_id: doc.lead_id, name: doc.lead_name, pharmacy_name: doc.pharmacy_name }));
};

router.post("/contacts/:cid/finish", canWork, h(async (req, res) => {
  const body = parseBody(
    z.object({
      outcome: z.enum(["ANSWERED", "NO_ANSWER", "NOT_CONNECTED"]),
      channel: CHANNEL.optional(),
      rang_at: when.nullish(),
      stage: z.string().max(60).nullish(),
      new_stage: NEW_STAGE.nullish(),
      note: z.string().max(5000).nullish(),
      next_follow_up_at: when.nullish(),
    }),
    req,
    res
  );
  if (!body) return;
  if (body.rang_at && Date.parse(body.rang_at) > Date.now() + 5 * 60e3) throw C.fail(400, "The time you rang can't be in the future");
  const lead = await contactLead(req);
  const r = await C.finish(req.db, req.params.cid, lead, actor(req), body);
  res.json({ ...r, lead: await fresh(req, lead.lead_id).catch(() => null) });
}));

router.delete("/contacts/:cid", canWork, h(async (req, res) => {
  const lead = await contactLead(req);
  const r = await C.remove(req.db, req.params.cid, lead, actor(req), isManager(req));
  res.json({ ...r, lead: await fresh(req, lead.lead_id).catch(() => null) });
}));

// ---- Working a lead -------------------------------------------------------------
router.put("/leads/:id/stage", canWork, h(async (req, res) => {
  const body = parseBody(z.object({ stage: z.string().max(60).optional(), new_stage: NEW_STAGE.optional() }).refine((b) => b.stage || b.new_stage, "Choose the lead type"), req, res);
  if (!body) return;
  const lead = await findLead(req);
  await C.setStage(req.db, lead, actor(req), body);
  res.json({ lead: await fresh(req, lead.lead_id) });
}));

router.put("/leads/:id/assign", canWork, h(async (req, res) => {
  const body = parseBody(z.object({ admin_id: z.string().max(60).nullable() }), req, res);
  if (!body) return;
  const lead = await findLead(req);
  const me = actor(req);
  const to = body.admin_id ? (await team()).find((a) => a.id === body.admin_id) || (body.admin_id === me.id ? me : null) : null;
  if (body.admin_id && !to) throw C.fail(400, "That team member no longer exists");
  await C.crmDoc(req.db, lead);
  await C.setCrm(req.db, lead, { assigned_to: to ? { id: to.id, name: to.name } : null });
  await logEvent(req.db, { type: "ASSIGNED", lead, by: me, text: to ? `Assigned to ${to.name}` : "Assigned to nobody", data: { to: to ? { id: to.id, name: to.name } : null } });
  res.json({ lead: await fresh(req, lead.lead_id) });
}));

router.put("/leads/:id/follow-up", canWork, h(async (req, res) => {
  const body = parseBody(z.object({ at: when.nullable() }), req, res);
  if (!body) return;
  const lead = await findLead(req);
  await C.setFollowUp(req.db, lead, actor(req), body.at);
  res.json({ lead: await fresh(req, lead.lead_id) });
}));

router.post("/leads/:id/notes", canWork, h(async (req, res) => {
  const body = parseBody(z.object({ text: z.string().trim().min(1, "Write the note").max(5000) }), req, res);
  if (!body) return;
  const lead = await findLead(req);
  res.status(201).json({ note: await C.addNote(req.db, lead, actor(req), body.text), lead: await fresh(req, lead.lead_id) });
}));

router.delete("/leads/:id/notes/:nid", canWork, h(async (req, res) => {
  const lead = await findLead(req);
  const me = actor(req);
  const doc = await C.crmDoc(req.db, lead);
  const note = (doc.notes || []).find((n) => n.id === req.params.nid);
  if (!note) return res.json({ removed: false });
  if (!(note.author_id && note.author_id === me.id) && !isManager(req)) throw C.fail(403, `Only ${note.author} or an admin can remove this note`);
  await C.setCrm(req.db, lead, {}, { $pull: { notes: { id: note.id } } });
  await logEvent(req.db, { type: "NOTE_REMOVED", lead, by: me, text: `Removed a note by ${note.author}`, data: { note } });
  res.json({ removed: true, lead: await fresh(req, lead.lead_id) });
}));

router.post("/leads/:id/whatsapp", canWork, h(async (req, res) => {
  const body = parseBody(z.object({ text: z.string().trim().min(1).max(3000), template: z.string().max(60).nullish(), contact_id: z.string().max(60).nullish() }), req, res);
  if (!body) return;
  const lead = await findLead(req);
  res.status(201).json({ event: await C.logWhatsApp(req.db, lead, actor(req), body) });
}));

// ---- Money ------------------------------------------------------------------------
router.post("/leads/:id/convert", canManage, h(async (req, res) => {
  const body = parseBody(
    z.object({
      type: z.enum(["PLAN", "ADDON", "CREDITS", "OTHER"]),
      amount: z.number().positive("Enter the amount received").max(10000000),
      paid_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the date it was paid"),
      note: z.string().trim().max(500).optional(),
    }),
    req,
    res
  );
  if (!body) return;
  const paidOn = new Date(`${body.paid_on}T06:30:00Z`);
  if (Number.isNaN(paidOn.getTime()) || paidOn.getTime() > Date.now() + 864e5) throw C.fail(400, "The payment date can't be in the future");
  const lead = await findLead(req);
  if (lead.type !== "ACCOUNT") throw C.fail(400, "They haven't finished signing up yet. Convert them once they have a pharmacy.");
  const by = actor(req);
  const manual = { type: body.type, amount_paise: Math.round(body.amount * 100), note: body.note || "", paid_on: paidOn.toISOString(), by, at: new Date() };
  await C.crmDoc(req.db, lead);
  await C.setCrm(req.db, lead, { manual_conversion: manual });
  await logEvent(req.db, { type: "CONVERTED", lead, by, text: `Marked as converted: ₹${body.amount.toLocaleString("en-IN")} received outside the app`, data: manual });
  await audit(req, "CRM_MANUAL_CONVERSION", lead.lead_id, manual);
  res.json({ lead: await fresh(req, lead.lead_id), manual_conversion: manual });
}));

router.delete("/leads/:id/convert", canManage, h(async (req, res) => {
  const lead = await findLead(req);
  const doc = await C.crmDoc(req.db, lead);
  if (doc.manual_conversion) {
    const by = actor(req);
    await C.setCrm(req.db, lead, {}, { $unset: { manual_conversion: "" } });
    await logEvent(req.db, { type: "CONVERSION_UNDONE", lead, by, text: "Removed the conversion recorded by hand", data: doc.manual_conversion });
    await audit(req, "CRM_MANUAL_CONVERSION_UNDONE", lead.lead_id, doc.manual_conversion);
  }
  res.json({ lead: await fresh(req, lead.lead_id), manual_conversion: null });
}));

router.get("/payments", h(async (req, res) => {
  const { leads } = await load(req, { withOffer: false });
  const manual = await req.db.collection("admin_leads").find({ manual_conversion: { $exists: true } }, { projection: { _id: 0, lead_id: 1, manual_conversion: 1 } }).toArray();
  const manualBy = new Map(manual.map((m) => [m.lead_id, m.manual_conversion]));
  const rows = [];
  for (const l of leads) {
    for (const o of l._orders) if (o.status === "PAID") rows.push(paymentRow(o, l));
    const m = manualBy.get(l.lead_id);
    if (m) rows.push({ order_id: null, lead_id: l.lead_id, name: l.name, pharmacy_name: l.pharmacy_name, kind: "MANUAL", what: { PLAN: "Plan", ADDON: "Add-on", CREDITS: "AI credits", OTHER: "Other" }[m.type], amount_paise: m.amount_paise || 0, status: "PAID", gateway: null, at: m.paid_on || m.at, counts: true, recorded: true, manual: m });
  }
  rows.sort((a, b) => accounts.ms(b.at) - accounts.ms(a.at));
  const total = (list) => list.reduce((s, r) => s + r.amount_paise, 0);
  res.json({ payments: rows, totals: { sales_paise: total(rows.filter((r) => r.counts)), sales: rows.filter((r) => r.counts).length, not_counted_paise: total(rows.filter((r) => !r.counts)), not_counted: rows.filter((r) => !r.counts).length } });
}));

router.put("/payments/:orderId/sale", canManage, h(async (req, res) => {
  const body = parseBody(z.object({ counts: z.boolean(), reason: z.string().trim().max(300).optional() }), req, res);
  if (!body) return;
  const order = await req.db.collection("payment_orders").findOne({ order_id: req.params.orderId });
  if (!order) throw C.fail(404, "Payment not found");
  if (!sales.isRecordedPayment(order)) throw C.fail(400, "No money was received for this order, so it can't be a sale");
  const by = actor(req);
  await req.db.collection("payment_orders").updateOne(
    { order_id: order.order_id },
    body.counts ? { $unset: { not_a_sale: "" } } : { $set: { not_a_sale: { by, at: new Date(), reason: body.reason || "" } } }
  );
  const { leads } = await load(req, { withOffer: false });
  const lead = leads.find((l) => l._orders.some((o) => o.order_id === order.order_id));
  if (lead) await logEvent(req.db, { type: body.counts ? "SALE_COUNTED" : "SALE_REMOVED", lead, by, text: `₹${(order.amount_paise / 100).toLocaleString("en-IN")} ${body.counts ? "counted as a sale again" : "counted as granted, not a sale"}${body.reason ? `: ${body.reason}` : ""}`, data: { order_id: order.order_id } });
  await audit(req, body.counts ? "CRM_SALE_COUNTED" : "CRM_SALE_REMOVED", order.order_id, { reason: body.reason || "", amount_paise: order.amount_paise });
  res.json({ lead: lead ? accounts.publicLead(lead) : null, counts: body.counts });
}));

// ---- Activity and settings ----------------------------------------------------------
router.get("/activity", h(async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
  const q = {};
  if (req.query.type && req.query.type !== "ALL") q.type = String(req.query.type);
  if (req.query.admin && req.query.admin !== "ALL") q["by.id"] = String(req.query.admin);
  if (req.query.before && !Number.isNaN(Date.parse(req.query.before))) q.at = { $lt: new Date(req.query.before) };
  const rows = await req.db.collection("crm_events").find(q, { projection: { _id: 0 } }).sort({ at: -1 }).limit(limit + 1).toArray();
  res.json({ events: rows.slice(0, limit), more: rows.length > limit, team: await team() });
}));

router.get("/settings", h(async (req, res) => {
  const [settings, docs] = await Promise.all([S.getSettings(req.db), req.db.collection("admin_leads").find({}, { projection: { _id: 0, status: 1 } }).toArray()]);
  const used = {};
  for (const d of docs) used[S.stageOf(d.status)] = (used[S.stageOf(d.status)] || 0) + 1;
  res.json({ ...settings, tones: S.TONES, used, defaults: { templates: S.DEFAULT_TEMPLATES } });
}));

router.put("/settings", canManage, h(async (req, res) => {
  const body = parseBody(
    z.object({
      weekly_target: z.number().int().min(1).max(7).optional(),
      templates: z.array(z.object({ id: z.string().max(60), label: z.string().trim().min(1).max(60), when: z.enum(["MISSED", "ANSWERED", "ANY"]), text: z.string().trim().min(1).max(1500) })).min(1).max(12).optional(),
    }),
    req,
    res
  );
  if (!body) return;
  await req.db.collection(S.COLL).updateOne({ _id: S.ID }, { $set: { ...body, updated_by: actor(req), updated_at: new Date() } }, { upsert: true });
  await audit(req, "CRM_SETTINGS", "crm_settings", body);
  res.json(await S.getSettings(req.db));
}));

router.post("/settings/stages", canWork, h(async (req, res) => {
  const body = parseBody(NEW_STAGE, req, res);
  if (!body) return;
  await S.ensureStage(req.db, body.label, actor(req), body);
  res.status(201).json(await S.getSettings(req.db));
}));

router.put("/settings/stages/:id", canManage, h(async (req, res) => {
  const body = parseBody(NEW_STAGE.partial().extend({ archived: z.boolean().optional() }), req, res);
  if (!body) return;
  const doc = (await req.db.collection(S.COLL).findOne({ _id: S.ID })) || {};
  if (!(doc.stages || []).some((s) => s.id === req.params.id)) throw C.fail(404, "Only types your team made can be changed");
  const clash = body.label && (await S.getSettings(req.db)).stages.find((s) => s.id !== req.params.id && s.label.toLowerCase() === body.label.toLowerCase());
  if (clash) throw C.fail(400, "Another type already has that name");
  await req.db.collection(S.COLL).updateOne({ _id: S.ID }, { $set: { stages: doc.stages.map((s) => (s.id === req.params.id ? { ...s, ...body, changed_by: actor(req) } : s)) } });
  res.json(await S.getSettings(req.db));
}));

module.exports = router;
