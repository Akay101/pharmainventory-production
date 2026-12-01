// What the pharmacy may use (its plan, custom package and DavaDesk's
// overrides), as sent by the server on /auth/me. The server checks the same on
// every request; this only keeps the screen honest and offers the upgrade.
//
// Ids are nodes of the feature tree: "ai" (a module), "ai.assistant" (a feature)
// or "ai.assistant.use" (one action).

let state = { granted: null, upgradeable: new Set(), plan: null };

export function setFeatureState(features) {
  state = features
    ? { granted: new Set(features.granted || []), upgradeable: new Set(features.upgradeable || []), plan: features.plan || null, package_name: features.package_name || null }
    : { granted: null, upgradeable: new Set(), plan: null };
}

// Before the server has said (an older server), everything shows as before
export function hasFeature(id) {
  if (!state.granted) return true;
  if (state.granted.has(id)) return true;
  const prefix = `${id}.`;
  for (const leaf of state.granted) if (leaf.startsWith(prefix)) return true;
  return false;
}

// True when a higher plan would bring this feature (not switched off by DavaDesk)
export function isUpgradeable(id) {
  if (state.upgradeable.has(id)) return true;
  const prefix = `${id}.`;
  for (const leaf of state.upgradeable) if (leaf.startsWith(prefix)) return true;
  return false;
}

export const currentPlan = () => state.plan;

/**
 * For an entry point the user just used: true when it may go ahead; otherwise
 * opens the upgrade offer (or says it's switched off) and returns false.
 */
export function requireFeature(id, { label } = {}) {
  if (hasFeature(id)) return true;
  showLocked({ feature: id, label, upgrade: isUpgradeable(id) });
  return false;
}

export function showLocked({ feature, label, upgrade, detail }) {
  window.dispatchEvent(new CustomEvent("feature-locked", { detail: { feature, label, upgrade, detail } }));
}

// Pharmacist modules (user access) -> the pharmacy's feature tree
const MODULE_FEATURES = {
  dashboard: "dashboard",
  billing: "billing",
  purchases: "purchases",
  inventory: "inventory",
  customers: "customers",
  suppliers: "suppliers",
  returns: "returns",
  expiry: "expiry",
  short_book: "short_book",
  restock: "restock",
  assistant: "ai.assistant",
  imports: "ai.data_import",
  settings: null,
  activities: "activities",
};
const ACTION_OF = { read: "view", create: "create", update: "edit", delete: "delete" };
export const moduleFeature = (module) => MODULE_FEATURES[module] || null;

// Does the pharmacy have any feature of this module for this kind of action?
export function moduleAllows(module, action = "read") {
  if (!state.granted) return true;
  const node = MODULE_FEATURES[module];
  if (node === undefined || node === null) return true;
  const want = ACTION_OF[action] || action;
  for (const leaf of state.granted) {
    if (!(leaf === node || leaf.startsWith(`${node}.`))) continue;
    const act = leaf.split(".").pop();
    // "use" covers every kind of action (AI features have only "use")
    if (act === want || act === "use") return true;
  }
  return false;
}
