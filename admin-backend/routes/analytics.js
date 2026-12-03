const express = require("express");
const router = express.Router();
const { v4: uuidv4 } = require("uuid");
const { resolveDbEnv } = require("../db/connections");
const { loadAccounts } = require("../services/crm/accounts");

// Public tracking endpoints (do not block if db isn't connected, gracefully handle)
router.post("/visit", resolveDbEnv, async (req, res) => {
  try {
    const db = req.db;
    const { path = "/", referrer = "", screen_width, user_agent, session_id } = req.body;
    const ip = req.headers["x-forwarded-for"] || req.socket.remoteAddress || "unknown";

    await db.collection("admin_visitors").insertOne({
      id: uuidv4(),
      ip,
      path,
      referrer,
      screen_width,
      user_agent: user_agent || req.headers["user-agent"],
      session_id: session_id || uuidv4(),
      created_at: new Date().toISOString(),
    });

    res.json({ status: "recorded" });
  } catch (err) {
    res.status(200).json({ status: "ignored", error: err.message });
  }
});

router.post("/event", resolveDbEnv, async (req, res) => {
  try {
    const db = req.db;
    const { event_name, metadata = {}, session_id } = req.body;

    await db.collection("admin_events").insertOne({
      id: uuidv4(),
      event_name, // 'SIGNUP_STARTED', 'STEP1_COMPLETED', 'OTP_SENT', 'PRICING_VIEWED'
      metadata,
      session_id,
      created_at: new Date().toISOString(),
    });

    res.json({ status: "recorded" });
  } catch (err) {
    res.status(200).json({ status: "ignored", error: err.message });
  }
});

// GET /api/analytics/funnel - from sign-up to payment, counted per pharmacy
// account. Visitors are shown only when the website reports visits here.
router.get("/funnel", resolveDbEnv, require("../services/crm/baseline").withBaseline, async (req, res, next) => {
  try {
    const db = req.db;
    const [{ leads }, visits] = await Promise.all([
      loadAccounts(db, { withOffer: false }),
      db.collection("admin_visitors").find({}, { projection: { _id: 0, session_id: 1, ip: 1 } }).toArray().catch(() => []),
    ]);
    const accounts = leads.filter((l) => l.type === "ACCOUNT");
    const visitors = new Set(visits.map((v) => v.session_id || v.ip)).size;
    const started = accounts.filter((l) => l.plan || l.converted).length;
    const converted = accounts.filter((l) => l.converted).length;

    const steps = [
      ...(visitors >= leads.length && visitors > 0 ? [{ stage: "Website visitors", count: visitors, description: "Different people who opened the website" }] : []),
      { stage: "Started signing up", count: leads.length, description: "Filled in the sign-up form" },
      { stage: "Registered a pharmacy", count: accounts.length, description: "Entered the emailed code and have an account" },
      { stage: "Started using a plan", count: started, description: "Free trial, granted access or a paid plan" },
      { stage: "Paid", count: converted, description: "Money received for a plan, add-on or AI credits" },
    ];
    const top = steps[0].count || 0;
    res.json({
      env: req.dbEnv,
      funnel: steps.map((s) => ({ ...s, percent: top ? Math.round((s.count / top) * 100) : 0 })),
      conversion_rate: accounts.length ? ((converted / accounts.length) * 100).toFixed(1) : "0.0",
      total_visitors: visitors,
      total_dropoffs: leads.length - accounts.length,
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/analytics/activity-feed - Live activity stream
router.get("/activity-feed", resolveDbEnv, async (req, res, next) => {
  try {
    const db = req.db;
    const activities = await db
      .collection("activities")
      .find({})
      .sort({ created_at: -1 })
      .limit(30)
      .toArray()
      .catch(() => []);

    res.json({
      env: req.dbEnv,
      activities,
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
