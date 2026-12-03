const express = require("express");
const router = express.Router();
const { v4: uuidv4 } = require("uuid");
const { resolveDbEnv } = require("../db/connections");
const { requireRole } = require("../middleware/auth");
const { actor } = require("../services/crm/log");

// Notes and contact state of the 50-50 offer registrations. Everyone who signed
// up in the app is handled by the CRM (routes/crm.js), in the same collection.

router.use(resolveDbEnv);
router.use(requireRole("SUPERADMIN", "ADMIN", "OPERATOR"));

// PATCH /api/leads/:leadId/status - Update CRM lead status & connection state
router.patch("/:leadId/status", async (req, res, next) => {
  try {
    const db = req.db;
    const { leadId } = req.params;
    const { status, is_connected } = req.body;

    const updateFields = {
      lead_id: leadId,
      updated_at: new Date().toISOString(),
    };

    if (status) updateFields.status = status;
    if (is_connected !== undefined) {
      updateFields.is_connected = is_connected;
      if (is_connected) {
        updateFields.last_connected_at = new Date().toISOString();
      }
    }

    await db.collection("admin_leads").updateOne(
      { lead_id: leadId },
      {
        $set: updateFields,
        $setOnInsert: { created_at: new Date().toISOString(), notes: [] },
      },
      { upsert: true }
    );

    const updated = await db.collection("admin_leads").findOne({ lead_id: leadId });
    res.json({ message: "Lead status updated", lead: updated });
  } catch (error) {
    next(error);
  }
});

// POST /api/leads/:leadId/note - Add note, timestamp, author & mark as connected
router.patch("/:leadId/connect", async (req, res, next) => {
  try {
    const db = req.db;
    const { leadId } = req.params;
    const now = new Date().toISOString();

    await db.collection("admin_leads").updateOne(
      { lead_id: leadId },
      {
        $set: {
          is_connected: true,
          status: "CONNECTED",
          last_connected_at: now,
          updated_at: now,
        },
        $setOnInsert: { created_at: now, notes: [] },
      },
      { upsert: true }
    );

    res.json({ message: "Lead marked as connected", lead_id: leadId, connected_at: now });
  } catch (error) {
    next(error);
  }
});

// POST /api/leads/:leadId/note - Add note and follow-up
router.post("/:leadId/note", async (req, res, next) => {
  try {
    const db = req.db;
    const { leadId } = req.params;
    const { text, outcome = "Connected via phone", follow_up_date } = req.body;

    if (!text || !text.trim()) {
      return res.status(400).json({ detail: "Note text is required" });
    }

    const noteObj = {
      id: uuidv4(),
      text: text.trim(),
      author: actor(req).name,
      author_id: actor(req).id,
      outcome: String(outcome).trim(),
      follow_up_date: follow_up_date || null,
      created_at: new Date().toISOString(),
    };

    const now = new Date().toISOString();

    await db.collection("admin_leads").updateOne(
      { lead_id: leadId },
      {
        $push: { notes: noteObj },
        $set: {
          is_connected: true,
          last_connected_at: now,
          updated_at: now,
        },
        $setOnInsert: {
          created_at: now,
          status: "CONNECTED",
          assigned_to: "Operations Team",
        },
      },
      { upsert: true }
    );

    const updatedLead = await db.collection("admin_leads").findOne({ lead_id: leadId });

    res.json({
      message: "Note added successfully",
      note: noteObj,
      lead: updatedLead,
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
