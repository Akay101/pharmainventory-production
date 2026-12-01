// A pharmacy's features right now, read from its own document (plan, custom
// package, admin overrides; see features.js). Read fresh on every request, so a
// change made in the admin panel applies to the next request.
//
// In the cloud the plan's rules come from the plans collection (cached for 30
// seconds), so a plan edited in the admin panel applies without waiting for the
// copy on each pharmacy. The desktop app has no plans collection and uses the
// copy it pulled with the pharmacy.
const features = require("./features");

const PROJECTION = { _id: 0, id: 1, name: 1, account_id: 1, subscription: 1, plan_access: 1, access_overrides: 1, account_overrides: 1 };
const ACCESS_FIELDS = ["plan_access", "access_overrides", "account_overrides"];

const desktop = () => process.env.DAVADESK_DESKTOP === "true";
const isActive = (sub, now = new Date()) => !!sub && !!sub.plan && !!sub.ends_at && new Date(sub.ends_at) > now && sub.status !== "EXPIRED";

class FeatureLockedError extends Error {
  constructor(body) {
    super(body.detail);
    this.status = 403;
    this.code = "FEATURE_LOCKED";
    this.body = body;
  }
}

// The plan's rules from the catalogue, only when they are newer than the copy
// on the pharmacy (the admin panel updates that copy as it saves, so it is
// usually current; the catalogue is cached for 30 seconds)
async function planRulesFromCatalogue(db, code, pharmacy) {
  if (desktop() || !code || code === "CUSTOM") return { plan: null, best: null };
  try {
    const pricing = require("../billing/pricing");
    const [plan, best] = await Promise.all([pricing.getPlan(db, code), pricing.getPlan(db, features.BEST_PLAN)]);
    const valid = (p) => (p?.access && Array.isArray(p.access.grant) ? p.access : null);
    const copy = pharmacy?.plan_access;
    const copyCurrent = copy?.plan === code && Array.isArray(copy.rules?.grant) && (copy.version || 1) >= (plan?.access_version || 1);
    return { plan: copyCurrent ? null : valid(plan), best: valid(best) };
  } catch {
    return { plan: null, best: null };
  }
}

// The pharmacy document with its access fields, reading them when missing
async function withAccess(db, pharmacyOrId) {
  if (!pharmacyOrId) return null;
  if (typeof pharmacyOrId === "string") return db.collection("pharmacies").findOne({ id: pharmacyOrId }, { projection: PROJECTION });
  const p = pharmacyOrId;
  if (p.subscription && ACCESS_FIELDS.some((f) => f in p)) return p;
  const fresh = await db.collection("pharmacies").findOne({ id: p.id }, { projection: PROJECTION });
  return fresh ? { ...p, ...fresh } : p;
}

async function resolveFor(db, pharmacy) {
  const code = pharmacy?.subscription?.plan || null;
  const cat = await planRulesFromCatalogue(db, code, pharmacy);
  return features.resolve(pharmacy, cat.plan, cat.best);
}

/** { pharmacy, resolved, active } for a pharmacy id (or document) */
async function load(db, pharmacyOrId) {
  const pharmacy = await withAccess(db, pharmacyOrId);
  if (!pharmacy) return { pharmacy: null, resolved: features.resolve(null), active: false };
  return { pharmacy, resolved: await resolveFor(db, pharmacy), active: isActive(pharmacy.subscription) };
}

/** Throws FeatureLockedError unless the pharmacy has `leaf` */
async function assertFeature(db, pharmacyOrId, leaf) {
  const { resolved } = await load(db, pharmacyOrId);
  if (!resolved.granted.has(leaf)) throw new FeatureLockedError(features.lockedBody(resolved, leaf));
  return resolved;
}

// For services that answer with their own error shapes
async function allows(db, pharmacyOrId, leaf) {
  const { resolved } = await load(db, pharmacyOrId);
  return { ok: resolved.granted.has(leaf), body: resolved.granted.has(leaf) ? null : features.lockedBody(resolved, leaf), resolved };
}

const sendLocked = (res, err) => res.status(403).json(err.body);

module.exports = { PROJECTION, ACCESS_FIELDS, FeatureLockedError, withAccess, resolveFor, load, assertFeature, allows, sendLocked, isActive };
