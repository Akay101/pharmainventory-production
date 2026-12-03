// Contacting a lead. Pressing Contact opens a checkpoint on the server, so the
// finish form is still there after the phone call, a reload or on another
// device. Finishing it counts as one of the week's contacts, answered or not.
const crypto = require("crypto");
const { logEvent } = require("./log");
const { ensureStage, getSettings, stageOf } = require("./settings");
const { weekOf } = require("./week");

const OUTCOMES = { ANSWERED: "Answered", NO_ANSWER: "Didn't answer", NOT_CONNECTED: "Didn't connect" };
const CHANNELS = { CALL: "Phone call", WHATSAPP: "WhatsApp", OTHER: "Other" };
const BUSY_MS = 30 * 60e3; // another admin's open contact blocks this long

const fail = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });
const strip = ({ _id, ...doc }) => doc;
const sameAdmin = (a, b) => !!a && !!b && (a.id ? a.id === b.id : a.email === b.email);

// The lead's CRM record, made when first needed
async function crmDoc(db, lead) {
  await db.collection("admin_leads").updateOne(
    { lead_id: lead.lead_id },
    { $set: { lead_email: lead.email || null }, $setOnInsert: { status: "NEW", notes: [], created_at: new Date().toISOString() } },
    { upsert: true }
  );
  return db.collection("admin_leads").findOne({ lead_id: lead.lead_id });
}
const setCrm = (db, lead, $set, more = {}) => db.collection("admin_leads").updateOne({ lead_id: lead.lead_id }, { $set: { ...$set, updated_at: new Date().toISOString() }, ...more });

async function start(db, lead, by, { channel = "CALL", force = false } = {}) {
  const open = (await db.collection("crm_contacts").find({ lead_id: lead.lead_id, status: "OPEN" }).toArray()).map(strip);
  const mine = open.find((c) => sameAdmin(c.by, by));
  if (mine) return { contact: mine, resumed: true };
  const other = open.find((c) => Date.now() - new Date(c.started_at) < BUSY_MS);
  if (other && !force) throw fail(409, `${other.by.name} is contacting this lead right now`, { code: "IN_PROGRESS", by: other.by, started_at: other.started_at });
  const now = new Date();
  const contact = {
    id: crypto.randomUUID(),
    lead_id: lead.lead_id,
    lead_name: lead.name,
    pharmacy_name: lead.pharmacy_name,
    mobile: lead.mobile || null,
    channel,
    status: "OPEN",
    outcome: null,
    week: weekOf(now),
    started_at: now,
    ended_at: null,
    rang_at: null,
    note: null,
    stage: null,
    whatsapp_sent_at: null,
    by,
  };
  await crmDoc(db, lead);
  await db.collection("crm_contacts").insertOne({ ...contact });
  return { contact, resumed: false };
}

// The type to set: one of the list, or a new one named here
async function resolveStage(db, by, { stage, new_stage }) {
  if (new_stage) return ensureStage(db, new_stage.label, by, new_stage);
  if (!stage) return null;
  const found = (await getSettings(db)).stages.find((s) => s.id === stage && !s.archived);
  if (!found) throw fail(400, "That lead type no longer exists");
  return found;
}

async function setStage(db, lead, by, input, { contact_id = null } = {}) {
  const next = await resolveStage(db, by, input);
  if (!next) return null;
  const doc = await crmDoc(db, lead);
  const { stages } = await getSettings(db);
  const from = stages.find((s) => s.id === stageOf(doc.status)) || stages[0];
  if (from.id === next.id && doc.stage_by) return next;
  await setCrm(db, lead, { status: next.id, stage_by: by, stage_at: new Date() });
  await logEvent(db, { type: "STAGE", lead, by, text: `Type: ${from.label} → ${next.label}`, data: { from: from.id, from_label: from.label, to: next.id, to_label: next.label, contact_id } });
  return next;
}

async function addNote(db, lead, by, text, { contact_id = null, outcome = null, follow_up_date = null } = {}) {
  await crmDoc(db, lead);
  const note = { id: crypto.randomUUID(), text: text.trim(), author: by.name, author_id: by.id, outcome, follow_up_date, contact_id, created_at: new Date().toISOString() };
  await setCrm(db, lead, {}, { $push: { notes: note } });
  await logEvent(db, { type: "NOTE", lead, by, text: note.text.slice(0, 300), data: { note_id: note.id, contact_id } });
  return note;
}

async function setFollowUp(db, lead, by, at) {
  await crmDoc(db, lead);
  await setCrm(db, lead, { next_follow_up_at: at ? new Date(at) : null, next_follow_up_by: at ? by : null });
  await logEvent(db, { type: "FOLLOW_UP", lead, by, text: at ? "Follow-up planned" : "Follow-up cleared", data: { at: at || null } });
}

async function finish(db, contactId, lead, by, body) {
  const contacts = db.collection("crm_contacts");
  const doc = await contacts.findOne({ id: contactId });
  if (!doc) throw fail(404, "This contact was cancelled");
  // Sent twice (slow phone network): the first one counted
  if (doc.status === "DONE") return { contact: strip(doc), duplicate: true };
  const answered = body.outcome === "ANSWERED";
  const doneOnce = !answered || body.stage || body.new_stage;
  if (!doneOnce) throw fail(400, "Choose the lead type");
  const stage = await resolveStage(db, by, body);
  const now = new Date();
  const $set = {
    status: "DONE",
    outcome: body.outcome,
    channel: body.channel || doc.channel,
    ended_at: now,
    rang_at: answered ? null : new Date(body.rang_at || doc.started_at),
    note: body.note?.trim() || null,
    stage: stage ? { id: stage.id, label: stage.label } : null,
    finished_by: by,
  };
  const r = await contacts.updateOne({ id: contactId, status: "OPEN" }, { $set });
  if (!r.matchedCount) return { contact: strip(await contacts.findOne({ id: contactId })), duplicate: true };

  await crmDoc(db, lead);
  await setCrm(db, lead, { last_contact: { at: now, outcome: body.outcome, by }, ...(answered ? { is_connected: true, last_connected_at: now.toISOString() } : {}) });
  await logEvent(db, { type: "CONTACT", lead, by, text: `${CHANNELS[$set.channel]}: ${OUTCOMES[body.outcome].toLowerCase()}`, data: { contact_id: contactId, outcome: body.outcome, channel: $set.channel, rang_at: $set.rang_at, week: doc.week } });
  if (stage) await setStage(db, lead, by, { stage: stage.id }, { contact_id: contactId });
  if ($set.note) await addNote(db, lead, by, $set.note, { contact_id: contactId, outcome: OUTCOMES[body.outcome] });
  // A finished call settles the follow-up that was due; a new date replaces it
  if (body.next_follow_up_at) await setFollowUp(db, lead, by, body.next_follow_up_at);
  else if (answered && lead.next_follow_up_at && new Date(lead.next_follow_up_at) <= now) await setCrm(db, lead, { next_follow_up_at: null, next_follow_up_by: null });
  return { contact: strip(await contacts.findOne({ id: contactId })), duplicate: false };
}

async function remove(db, contactId, lead, by, canRemoveAny) {
  const contacts = db.collection("crm_contacts");
  const doc = await contacts.findOne({ id: contactId });
  if (!doc) return { removed: false };
  if (!sameAdmin(doc.by, by) && !canRemoveAny) throw fail(403, `Only ${doc.by.name} or an admin can remove this contact`);
  await contacts.deleteOne({ id: contactId });
  if (doc.status === "DONE") {
    const last = (await contacts.find({ lead_id: doc.lead_id, status: "DONE" }).sort({ ended_at: -1 }).limit(1).toArray())[0];
    await setCrm(db, lead, { last_contact: last ? { at: last.ended_at, outcome: last.outcome, by: last.by } : null });
    await logEvent(db, { type: "CONTACT_REMOVED", lead, by, text: `Removed a contact by ${doc.by.name} (${OUTCOMES[doc.outcome].toLowerCase()})`, data: { contact_id: doc.id, outcome: doc.outcome, started_at: doc.started_at, week: doc.week } });
  }
  return { removed: true };
}

// A message sent by hand in WhatsApp. After a missed call it belongs to that
// call; it is never counted as another contact.
async function logWhatsApp(db, lead, by, { text, template, contact_id }) {
  const at = new Date();
  await crmDoc(db, lead);
  if (contact_id) await db.collection("crm_contacts").updateOne({ id: contact_id, lead_id: lead.lead_id }, { $set: { whatsapp_sent_at: at } });
  return logEvent(db, { type: "WHATSAPP", lead, by, text: text.slice(0, 1500), data: { template: template || null, contact_id: contact_id || null } });
}

/**
 * Someone contacted before they finished signing up keeps their history: their
 * record moves to the account they made later with the same email.
 */
async function adopt(db, leads) {
  const known = new Set(leads.map((l) => l.lead_id));
  const byEmail = new Map(leads.filter((l) => l.type === "ACCOUNT" && l.email).map((l) => [l.email.toLowerCase(), l]));
  const docs = await db.collection("admin_leads").find({ lead_email: { $exists: true } }, { projection: { _id: 0 } }).toArray();
  let moved = 0;
  for (const doc of docs) {
    if (known.has(doc.lead_id) || !doc.lead_email || doc.moved_to) continue;
    const lead = byEmail.get(doc.lead_email.toLowerCase());
    if (!lead) continue;
    const now = await crmDoc(db, lead);
    const untouched = !now.stage_by && stageOf(now.status) === "NEW";
    const keep = {};
    if (untouched && doc.stage_by) Object.assign(keep, { status: doc.status, stage_by: doc.stage_by, stage_at: doc.stage_at });
    for (const k of ["assigned_to", "next_follow_up_at", "last_contact"]) if (!now[k] && doc[k]) keep[k] = doc[k];
    await setCrm(db, lead, { ...keep, notes: [...(doc.notes || []), ...(now.notes || [])] });
    await db.collection("crm_contacts").updateMany({ lead_id: doc.lead_id }, { $set: { lead_id: lead.lead_id } });
    await db.collection("crm_events").updateMany({ lead_id: doc.lead_id }, { $set: { lead_id: lead.lead_id } });
    await db.collection("admin_leads").updateOne({ lead_id: doc.lead_id }, { $set: { moved_to: lead.lead_id } });
    moved += 1;
  }
  return moved;
}

module.exports = { OUTCOMES, CHANNELS, fail, strip, sameAdmin, crmDoc, setCrm, start, finish, remove, setStage, addNote, setFollowUp, logWhatsApp, adopt };
