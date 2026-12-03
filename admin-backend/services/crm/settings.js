// CRM settings of one environment: lead types (built in + made by the team),
// the weekly contact target and the WhatsApp messages.
const ID = "global";
const COLL = "crm_settings";

// follow_up: leads of this type are on the weekly call list
const BUILT_IN = [
  { id: "NEW", label: "New", tone: "slate", follow_up: true },
  { id: "HOT", label: "Hot lead", tone: "rose", follow_up: true },
  { id: "LATER", label: "Can convert later", tone: "amber", follow_up: true },
  { id: "NOT_INTERESTED", label: "Not interested", tone: "zinc", follow_up: false },
];
const TONES = ["slate", "rose", "amber", "zinc", "blue", "violet", "emerald", "cyan"];

// {name} {pharmacy} {admin} are filled in when the message is opened
const DEFAULT_TEMPLATES = [
  {
    id: "missed",
    label: "Couldn't reach you",
    when: "MISSED",
    text: "Hello {name}, this is {admin} from DavaDesk. I just tried to call you about {pharmacy} but couldn't get through.\n\nWhen is a good time to talk? I'd like to arrange a personal demo for you and show how DavaDesk can make billing, stock and expiry easier for your store.",
  },
  {
    id: "demo",
    label: "Personal demo",
    when: "ANY",
    text: "Hello {name}, this is {admin} from DavaDesk. I'd like to set up a free personal demo for {pharmacy}, on your own screen and with your own medicines. It takes about 20 minutes.\n\nWhich day and time suits you?",
  },
  {
    id: "thanks",
    label: "After the call",
    when: "ANSWERED",
    text: "Hello {name}, thank you for speaking with me today. This is {admin} from DavaDesk. If you have any question about using it at {pharmacy}, just reply here and I'll help you.",
  },
];
const DEFAULTS = { weekly_target: 3, stages: [], templates: DEFAULT_TEMPLATES };

// Statuses saved by the previous CRM screen
const LEGACY_STAGE = { CONNECTED: "NEW", FOLLOW_UP: "LATER", LOST: "NOT_INTERESTED", WON: "HOT" };

async function getSettings(db) {
  const doc = (await db.collection(COLL).findOne({ _id: ID })) || {};
  const custom = (doc.stages || []).map((s) => ({ ...s, custom: true }));
  return {
    weekly_target: Number.isInteger(doc.weekly_target) ? doc.weekly_target : DEFAULTS.weekly_target,
    stages: [...BUILT_IN.map((s) => ({ ...s, custom: false })), ...custom],
    templates: Array.isArray(doc.templates) && doc.templates.length ? doc.templates : DEFAULT_TEMPLATES,
  };
}

const slug = (label) => `C_${label.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 32)}`;

/** The stage with this label, made now if the team hasn't used it before. */
async function ensureStage(db, label, by, { tone = "violet", follow_up = true } = {}) {
  const clean = String(label || "").replace(/\s+/g, " ").trim().slice(0, 40);
  if (clean.length < 2) throw Object.assign(new Error("Give the lead type a name"), { status: 400 });
  const { stages } = await getSettings(db);
  const same = stages.find((s) => s.label.toLowerCase() === clean.toLowerCase());
  if (same && !same.archived) return same;
  if (same) {
    const doc = await db.collection(COLL).findOne({ _id: ID });
    await db.collection(COLL).updateOne({ _id: ID }, { $set: { stages: doc.stages.map((s) => (s.id === same.id ? { ...s, archived: false } : s)) } });
    return { ...same, archived: false };
  }
  let id = slug(clean);
  // Names without Latin letters (Hindi) have an empty slug
  if (id === "C_" || stages.some((s) => s.id === id)) id = `C_${Date.now().toString(36).toUpperCase()}`;
  const stage = { id, label: clean, tone: TONES.includes(tone) ? tone : "violet", follow_up: follow_up !== false, created_by: by, created_at: new Date() };
  await db.collection(COLL).updateOne({ _id: ID }, { $push: { stages: stage } }, { upsert: true });
  return { ...stage, custom: true };
}

const stageOf = (status) => LEGACY_STAGE[status] || status || "NEW";

module.exports = { COLL, ID, BUILT_IN, TONES, DEFAULT_TEMPLATES, getSettings, ensureStage, stageOf };
