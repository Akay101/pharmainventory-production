// Who did what in the CRM. Every change to a lead writes one row here, so each
// tag on screen (contacted by, type set by, note by…) has a name behind it.
const crypto = require("crypto");

// Always the signed-in admin, never a name sent by the browser
const actor = (req) => ({
  id: req.adminUser?._id ? String(req.adminUser._id) : req.adminUser?.id || null,
  name: req.adminUser?.name || req.adminUser?.email || "Admin",
  email: req.adminUser?.email || null,
});

async function logEvent(db, { type, lead, by, text, data = null }) {
  const row = {
    id: crypto.randomUUID(),
    type,
    lead_id: lead.lead_id,
    lead_name: lead.name || null,
    pharmacy_name: lead.pharmacy_name || null,
    text,
    data,
    by,
    at: new Date(),
  };
  await db.collection("crm_events").insertOne({ ...row });
  return row;
}

module.exports = { actor, logEvent };
