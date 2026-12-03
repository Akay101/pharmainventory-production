const express = require("express");
const router = express.Router();
const { resolveDbEnv } = require("../db/connections");
const { withBaseline } = require("../services/crm/baseline");
const { loadAccounts, publicLead, ms } = require("../services/crm/accounts");
const { istDay, DAY } = require("../services/crm/week");

router.use(resolveDbEnv, withBaseline);

// GET /api/dashboard/metrics - counted from the live data; a lead is one
// pharmacy account (services/crm/accounts.js), the same everywhere in the panel
router.get("/metrics", async (req, res, next) => {
  try {
    const db = req.db;
    const count = (c, q = {}) => db.collection(c).countDocuments(q).catch(() => 0);
    const [{ leads }, users, pharmacies, promoCodes, plans, bills, inventory] = await Promise.all([
      loadAccounts(db, { withOffer: false }),
      count("users"),
      db.collection("pharmacies").find({}, { projection: { _id: 0, id: 1, name: 1, pharmacy_name: 1, location: 1, removed_at: 1, created_at: 1 } }).toArray(),
      db.collection("promo_codes").find({}, { projection: { _id: 0, is_active: 1, used_count: 1 } }).toArray(),
      db.collection("plans").find({}, { projection: { _id: 0, code: 1, name: 1 } }).toArray(),
      count("bills"),
      count("inventory"),
    ]);
    const accounts = leads.filter((l) => l.type === "ACCOUNT");
    const by = (st) => leads.filter((l) => l.status === st).length;
    const converted = accounts.filter((l) => l.converted);
    const weekAgo = Date.now() - 7 * DAY;
    const names = Object.fromEntries(plans.map((p) => [p.code, p.name]));

    // Accounts with a running plan, per plan: how many paid and how many didn't
    const running = new Map();
    for (const l of accounts) {
      if (!l.plan || !["ACTIVE", "TRIAL"].includes(l.plan.status)) continue;
      const row = running.get(l.plan.code) || { code: l.plan.code, name: l.plan.code === "CUSTOM" ? "Custom" : names[l.plan.code] || l.plan.code, paid: 0, granted: 0, trial: 0 };
      row[l.status === "PAID" ? "paid" : l.plan.status === "TRIAL" ? "trial" : "granted"] += 1;
      running.set(l.plan.code, row);
    }

    const recent = [...leads].sort((a, b) => ms(b.created_at) - ms(a.created_at)).slice(0, 10).map(publicLead);
    res.json({
      env: req.dbEnv,
      metrics: {
        total_users: users,
        total_pharmacies: pharmacies.filter((p) => !p.removed_at).length,
        accounts: accounts.length,
        new_this_week: accounts.filter((l) => ms(l.created_at) >= weekAgo).length,
        paid_customers: converted.length,
        paying_now: by("PAID"),
        granted: by("GRANTED"),
        on_trial: by("TRIAL"),
        total_leads: leads.length - converted.length,
        pending_registrations: by("UNFINISHED"),
        contacts_left: leads.reduce((s, l) => s + l.week.left, 0),
        revenue_paise: leads.reduce((s, l) => s + l.revenue_paise, 0),
        conversion_rate: accounts.length ? Math.round((converted.length / accounts.length) * 1000) / 10 : 0,
        total_bills: bills,
        total_inventory_items: inventory,
        total_promo_codes: promoCodes.length,
        active_promo_codes: promoCodes.filter((p) => p.is_active).length,
        used_promo_codes: promoCodes.filter((p) => (p.used_count || 0) > 0).length,
      },
      plan_breakdown: [...running.values()].sort((a, b) => b.paid + b.granted + b.trial - (a.paid + a.granted + a.trial)),
      recent_registrations: recent,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/dashboard/trends - sign-ups and first payments, last 14 days (India time)
router.get("/trends", async (req, res, next) => {
  try {
    const { leads } = await loadAccounts(req.db, { withOffer: false });
    const accounts = leads.filter((l) => l.type === "ACCOUNT");
    const timeline = Array.from({ length: 14 }, (_, i) => {
      const day = istDay(new Date(Date.now() - (13 - i) * DAY));
      return {
        fullDate: day,
        date: new Date(`${day}T12:00:00Z`).toLocaleDateString("en-IN", { month: "short", day: "numeric" }),
        signups: accounts.filter((l) => l.created_at && istDay(l.created_at) === day).length,
        subscriptions: accounts.filter((l) => l.converted_at && istDay(l.converted_at) === day).length,
      };
    });
    res.json({ env: req.dbEnv, timeline });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
