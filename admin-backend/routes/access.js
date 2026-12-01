// Feature access per pharmacy: grant or take away any node of the feature tree
// (module, feature or single action) on top of what the pharmacy's plan or
// custom package includes. The app reads the pharmacy document on every
// request, so a change applies to the next request, signed in or not, and the
// desktop app gets it with its next sync.
const express = require("express");
const router = express.Router();
const { z } = require("zod");
const { resolveDbEnv } = require("../db/connections");
const { audit, actorOf, parseBody } = require("../services/audit");
const features = require("../services/access/features");
const subs = require("../services/billing/subscriptions");

router.use(resolveDbEnv);

const overridesSchema = z.object({
  grant: z.array(z.string()).max(200),
  revoke: z.array(z.string()).max(200),
  note: z.string().trim().max(300).default(""),
});

const PROJECTION = { _id: 0, id: 1, name: 1, location: 1, account_id: 1, subscription: 1, plan_access: 1, access_overrides: 1, account_overrides: 1 };

// The pharmacy's features with where each one comes from
async function accessView(db, pharmacy) {
  const code = pharmacy.subscription?.plan || null;
  const plan = code && code !== "CUSTOM" ? await db.collection("plans").findOne({ code }, { projection: { _id: 0, code: 1, name: 1, access: 1 } }) : null;
  const planRules = code ? features.planRulesFor(code, plan?.access || pharmacy.plan_access?.rules || null) : features.emptyRules();
  const resolved = features.resolve(pharmacy, code && code !== "CUSTOM" ? planRules : null);
  // What the plan (or package) alone would give, to show the difference
  const base = features.resolve({ subscription: pharmacy.subscription, plan_access: pharmacy.plan_access }, code && code !== "CUSTOM" ? planRules : null);
  const leaves = {};
  for (const leaf of features.LEAVES) {
    const on = resolved.granted.has(leaf);
    leaves[leaf] = { on, plan_on: base.granted.has(leaf), by: on ? sourceOfGrant(pharmacy, leaf, planRules) : resolved.revokedBy[leaf] };
  }
  return {
    pharmacy_id: pharmacy.id,
    pharmacy_name: pharmacy.name,
    linked_to: pharmacy.account_id && pharmacy.account_id !== pharmacy.id ? pharmacy.account_id : null,
    subscription: subs.describe(pharmacy.subscription),
    plan: code ? { code, name: code === "CUSTOM" ? pharmacy.subscription?.package?.name || "Custom package" : plan?.name || code, rules: code === "CUSTOM" ? features.cleanRules(pharmacy.subscription?.package?.rules) : planRules } : null,
    overrides: features.cleanRules(pharmacy.access_overrides),
    overrides_note: pharmacy.access_overrides?.note || "",
    overrides_updated_at: pharmacy.access_overrides?.updated_at || null,
    overrides_updated_by: pharmacy.access_overrides?.updated_by || null,
    account_overrides: pharmacy.account_overrides ? features.cleanRules(pharmacy.account_overrides) : null,
    leaves,
    granted_count: resolved.granted.size,
    total: features.LEAVES.length,
    includes_ai: features.AI_LEAVES.some((l) => resolved.granted.has(l)),
  };
}

function sourceOfGrant(pharmacy, leaf, planRules) {
  let by = "plan";
  const layers = [
    ["plan", pharmacy.subscription?.plan === "CUSTOM" ? null : planRules],
    ["package", pharmacy.subscription?.plan === "CUSTOM" ? pharmacy.subscription?.package?.rules : null],
    ["account", pharmacy.account_overrides],
    ["pharmacy", pharmacy.access_overrides],
  ];
  for (const [name, rules] of layers) if (features.ruleFor(rules, leaf) === true) by = name;
  return by;
}

// GET /api/access/tree — the feature tree, for the plan, package and override editors
router.get("/tree", (req, res) => {
  res.json({ tree: features.publicTree(), leaves: features.LEAVES.length });
});

// GET /api/access/pharmacies/:id
router.get("/pharmacies/:id", async (req, res, next) => {
  try {
    const pharmacy = await req.db.collection("pharmacies").findOne({ id: String(req.params.id) }, { projection: PROJECTION });
    if (!pharmacy) return res.status(404).json({ error: "Pharmacy not found" });
    res.json({ tree: features.publicTree(), ...(await accessView(req.db, pharmacy)) });
  } catch (err) {
    next(err);
  }
});

// PUT /api/access/pharmacies/:id { grant, revoke, note }
// Replaces the pharmacy's overrides. On an account's main pharmacy they apply
// to its linked pharmacies too.
router.put("/pharmacies/:id", async (req, res, next) => {
  try {
    const d = parseBody(overridesSchema, req, res);
    if (!d) return;
    const pharmacy = await req.db.collection("pharmacies").findOne({ id: String(req.params.id) }, { projection: PROJECTION });
    if (!pharmacy) return res.status(404).json({ error: "Pharmacy not found" });
    const unknown = [...d.grant, ...d.revoke].filter((id) => !features.isNode(id));
    if (unknown.length) return res.status(400).json({ error: `Unknown feature(s): ${unknown.slice(0, 5).join(", ")}` });
    const rules = features.cleanRules(d);
    const now = new Date();
    const overrides = { ...rules, note: d.note, updated_at: now, updated_by: actorOf(req) };
    const empty = !rules.grant.length && !rules.revoke.length;
    await req.db.collection("pharmacies").updateOne({ id: pharmacy.id }, empty ? { $unset: { access_overrides: "" } } : { $set: { access_overrides: overrides } });
    const isPrimary = !pharmacy.account_id || pharmacy.account_id === pharmacy.id;
    let linked = 0;
    if (isPrimary) {
      const r = await req.db.collection("pharmacies").updateMany({ account_id: pharmacy.id, id: { $ne: pharmacy.id } }, { $set: { account_overrides: empty ? null : overrides } });
      linked = r.matchedCount || 0;
    }
    await audit(req, "ACCESS_OVERRIDES_UPDATED", pharmacy.id, { before: features.cleanRules(pharmacy.access_overrides), after: rules, note: d.note, linked_pharmacies: linked });
    const fresh = await req.db.collection("pharmacies").findOne({ id: pharmacy.id }, { projection: PROJECTION });
    res.json({
      message: `Access saved for ${pharmacy.name || "the pharmacy"}${linked ? ` and its ${linked} linked pharmacy(ies)` : ""}. It applies from their next action.`,
      tree: features.publicTree(),
      ...(await accessView(req.db, fresh)),
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
module.exports.accessView = accessView;
