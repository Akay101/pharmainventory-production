// AI credits for the app
//   GET  /api/credits            balance, packs, engines, what tasks cost
//   GET  /api/credits/history    ledger (?before=ISO&limit=)
//   POST /api/credits/checkout   { pack_id } -> Cashfree session
// Authenticated, not behind requireSubscription: the balance stays visible.
const express = require("express");
const mongoose = require("mongoose");
const { z } = require("zod");
const { rateLimit } = require("express-rate-limit");
const { auth } = require("../middleware/auth");
const credits = require("../services/credits");
const orders = require("../services/billing/orders");
const { sendBillingError, BillingError } = require("../services/billing/errors");
const pricing = require("../services/billing/pricing");

const router = express.Router();
const db = () => mongoose.connection.db;

const perUser = (limit) =>
  rateLimit({ windowMs: 60 * 1000, limit, keyGenerator: (req) => `u:${req.user.id}`, standardHeaders: "draft-8", legacyHeaders: false, message: { detail: "Too many requests. Please slow down." } });

const loadPharmacy = async (req) => {
  const p = await db().collection("pharmacies").findOne({ id: req.user.pharmacy_id }, { projection: { _id: 0, id: 1, name: 1, subscription: 1, plan_access: 1, access_overrides: 1, account_overrides: 1 } });
  if (!p) throw new BillingError("NO_PHARMACY", "Pharmacy not found", 404);
  return p;
};

router.get("/", auth, async (req, res, next) => {
  try {
    const cfg = await credits.config.getConfig(db());
    const pharmacy = await loadPharmacy(req);
    const w = await credits.wallet.getWallet(db(), cfg, pharmacy);
    const est = await credits.policy.estimates(db());
    // Which engine handles each task is decided by the admin's ai_mode, not the user
    const engines = Object.values(credits.policy.ENGINES).map((e) => ({ ...e, ready: credits.policy.engineReady(cfg, e.id) }));
    const TIER = { question: "light", lookup: "light", report: "heavy", action: "heavy", photo: "heavy" };
    const budget = credits.wallet.planBudget(cfg, pharmacy.subscription, w);
    // Early access: credit packs show without prices and can't be bought yet
    const hidePrices = (await pricing.getDisplay(db())).hide_prices;
    res.json({
      wallet: credits.wallet.view(w),
      plan_daily: credits.wallet.allowanceCredits(cfg, pharmacy, w),
      // Plans without AI (Basic) show the AI pages with an upgrade offer instead
      ai_included: !!req.features && req.features.granted.has("ai.credits.use"),
      plan_year: budget ? { ends: budget.end, days_left: budget.daysLeft } : null,
      ai_mode: cfg.ai_mode,
      engines,
      tasks: Object.entries(credits.policy.TASKS).map(([id, t]) => {
        const engine = TIER[id] ? credits.policy.engineFor(cfg, TIER[id]) : "pro"; // voice and scans run on Google
        return { id, ...t, engine: TIER[id] ? engine : null, credits: est[engine]?.[id] ?? null };
      }),
      packs: (cfg.packs || [])
        .filter((p) => p.active !== false)
        .map((p) => ({ id: p.id, label: p.label, ...(hidePrices ? {} : { price_paise: p.price_paise }), credits: credits.config.packCredits(cfg, p), bonus_credits: p.bonus_credits || 0 })),
      prices_hidden: hidePrices,
      credit_value_paise: cfg.credit_value_paise,
      gst_percent: cfg.gst_percent,
      free_mode: { enabled: !!cfg.free_mode?.enabled, messages_per_day: Number(cfg.free_mode?.messages_per_day) || 0 },
      can_buy: req.user.role === "ADMIN",
    });
  } catch (err) {
    next(err);
  }
});

router.get("/history", auth, async (req, res, next) => {
  try {
    const before = req.query.before && !isNaN(Date.parse(req.query.before)) ? req.query.before : null;
    res.json({ items: await credits.wallet.history(db(), req.user.pharmacy_id, { limit: Math.min(100, parseInt(req.query.limit, 10) || 40), before }) });
  } catch (err) {
    next(err);
  }
});

const packSchema = z
  .object({
    pack_id: z.string().trim().min(1).max(40),
    billing: z
      .object({ legal_name: z.string().trim().max(120).optional(), gstin: z.string().trim().max(20).optional().or(z.literal("")).nullable(), state_code: z.string().trim().regex(/^\d{2}$/).optional(), address: z.string().trim().max(300).optional(), phone: z.string().trim().max(20).optional() })
      .strict()
      .optional()
      .nullable(),
  })
  .strict();
router.post("/checkout", auth, perUser(10), async (req, res, next) => {
  try {
    const parsed = packSchema.safeParse(req.body);
    if (!parsed.success) throw new BillingError("INVALID_REQUEST", "Pick a credit pack");
    if ((await pricing.getDisplay(db())).hide_prices) {
      throw new BillingError("PRICES_NOT_LAUNCHED", "Credit packs aren't on sale yet. They'll be available when DavaDesk launches.", 403);
    }
    const pharmacy = await loadPharmacy(req);
    res.json(await orders.createCreditCheckout(db(), { user: req.user, pharmacy, packId: parsed.data.pack_id, billing: parsed.data.billing || null }));
  } catch (err) {
    sendBillingError(res, err, next);
  }
});

// Pages loaded before the engine became automatic still call this when the
// old switch is tapped: accept it and change nothing (the admin's mode decides)
router.put("/engine", auth, async (req, res, next) => {
  try {
    const cfg = await credits.config.getConfig(db());
    res.json({ engine: null, ai_mode: cfg.ai_mode, automatic: true });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
