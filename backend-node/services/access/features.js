// What a pharmacy may use: the feature tree, how plans, custom packages and
// admin overrides combine on it, and which tree node each API route needs.
//
// Tree: module -> feature -> action. A leaf id is `<feature>.<action>`, for
// example `billing.bills.create` or `ai.assistant.use`. `*` is the whole tree.
//
// A rule set is { grant: [node ids], revoke: [node ids] }. Inside one rule set
// the most specific node that names a leaf (the leaf, its feature, its module
// or `*`) decides it; when grant and revoke name the same node, revoke wins.
// Rule sets are layered, later ones winning for the leaves they name:
//   plan -> custom package -> account overrides -> this pharmacy's overrides
//
// Shared by the API, the desktop app (which runs this file offline on the
// pharmacy document it pulls) and the admin panel's backend.
// KEEP IN SYNC with admin-backend/services/access/features.js (a test checks).

const ACTION_LABELS = { view: "View", create: "Create", edit: "Edit", delete: "Delete", use: "Use" };
const CRUD = ["view", "create", "edit", "delete"];

const TREE = [
  {
    id: "dashboard",
    label: "Dashboard & reports",
    features: [
      { id: "dashboard.home", label: "Dashboard", hint: "Today's sales, dues and alerts", actions: ["view"] },
      { id: "dashboard.reports", label: "Reports", hint: "Sales trends, top products, supplier analysis, product performance", actions: ["view"] },
    ],
  },
  {
    id: "billing",
    label: "Billing",
    features: [
      { id: "billing.bills", label: "Sale bills", hint: "Make, open, edit and cancel bills", actions: CRUD },
      { id: "billing.drafts", label: "Held bills", hint: "Bills put on hold to finish later", actions: CRUD },
      { id: "billing.payments", label: "Bill payments", hint: "Mark paid, record part payments", actions: ["create"] },
      { id: "billing.sharing", label: "Print, PDF, WhatsApp and email", hint: "Bill PDFs, share links, email", actions: ["create"] },
      { id: "billing.prescriptions", label: "Prescriptions and doctors", hint: "Prescription photos, doctor list", actions: ["view", "create"] },
      { id: "billing.delivery", label: "Home delivery status", hint: "Delivery updates on bills", actions: ["edit"] },
      { id: "billing.sales_returns", label: "Sales returns", hint: "Returns against sale bills", actions: ["view", "create", "delete"] },
    ],
  },
  {
    id: "purchases",
    label: "Purchases",
    features: [
      { id: "purchases.bills", label: "Purchase bills", hint: "Enter, open, edit and delete purchases", actions: CRUD },
      { id: "purchases.drafts", label: "Purchase drafts", hint: "Purchases saved to finish later", actions: CRUD },
      { id: "purchases.payments", label: "Purchase payments", hint: "Payments against purchase bills", actions: ["create"] },
      { id: "purchases.csv_import", label: "CSV invoice import", hint: "Supplier invoices from CSV files (no AI)", actions: ["create"] },
      { id: "purchases.labels", label: "Labels and purchase PDF", hint: "Price labels and purchase PDFs", actions: ["create"] },
      { id: "purchases.history", label: "Price and product history", hint: "Past rates of a product", actions: ["view"] },
    ],
  },
  {
    id: "inventory",
    label: "Inventory",
    features: [
      { id: "inventory.stock", label: "Stock and batches", hint: "Stock list, batch details, edits", actions: ["view", "edit", "delete"] },
      { id: "inventory.adjust", label: "Stock quantity changes", hint: "Add or set quantities by hand", actions: ["edit"] },
      { id: "inventory.products", label: "Product catalogue", hint: "Products, their details and removal", actions: CRUD },
      { id: "inventory.merge", label: "Duplicates and merging", hint: "Find and merge duplicate stock", actions: ["view", "edit"] },
      { id: "inventory.thresholds", label: "Low-stock levels", hint: "Reorder thresholds", actions: ["edit"] },
    ],
  },
  {
    id: "customers",
    label: "Customers",
    features: [
      { id: "customers.records", label: "Customer records", hint: "Customers and their details", actions: CRUD },
      { id: "customers.dues", label: "Dues and advances", hint: "Clear dues, take advances", actions: ["create"] },
      { id: "customers.statements", label: "Customer statements", hint: "Monthly account statements", actions: ["view"] },
      { id: "customers.tiers", label: "Customer tiers", hint: "Tier rules and tier changes", actions: ["view", "edit"] },
    ],
  },
  {
    id: "suppliers",
    label: "Suppliers",
    features: [
      { id: "suppliers.records", label: "Supplier records", hint: "Suppliers and their details", actions: CRUD },
      { id: "suppliers.payments", label: "Supplier payments", hint: "Pay suppliers in full or part", actions: ["create"] },
      { id: "suppliers.merge", label: "Merge suppliers", hint: "Combine duplicate suppliers", actions: ["edit"] },
      { id: "suppliers.csv_templates", label: "Supplier CSV layouts", hint: "Saved CSV column layouts per supplier", actions: ["view", "edit", "delete"] },
    ],
  },
  {
    id: "returns",
    label: "Purchase returns",
    features: [
      { id: "returns.notes", label: "Return notes", hint: "Stock sent back to suppliers", actions: CRUD },
      { id: "returns.payments", label: "Return settlements", hint: "Money or credit from suppliers", actions: ["create"] },
    ],
  },
  {
    id: "expiry",
    label: "Expiry",
    features: [
      { id: "expiry.notes", label: "Expiry notes", hint: "Expired stock and expiry returns", actions: CRUD },
      { id: "expiry.payments", label: "Expiry settlements", hint: "Money or credit for expired stock", actions: ["create"] },
    ],
  },
  { id: "short_book", label: "Short book", features: [{ id: "short_book.items", label: "Short book", hint: "Items to order", actions: CRUD }] },
  {
    id: "restock",
    label: "Refill reminders",
    features: [
      { id: "restock.reminders", label: "Reminders", hint: "Refill reminders for customers", actions: CRUD },
      { id: "restock.purchase_drafts", label: "Purchase drafts from reminders", hint: "Turn due refills into a purchase draft", actions: ["create"] },
    ],
  },
  {
    id: "settings",
    label: "Settings",
    features: [
      { id: "settings.pharmacy", label: "Pharmacy details", hint: "Name, address, licence, logo", actions: ["edit"] },
      { id: "settings.security_lock", label: "Settings lock", hint: "The OTP lock on sensitive settings", actions: ["edit"] },
      { id: "settings.data_transfer", label: "Template import and export", hint: "CSV templates for suppliers, customers, products, stock (no AI)", actions: ["view", "create"] },
    ],
  },
  {
    id: "team",
    label: "Team",
    features: [
      { id: "team.users", label: "Pharmacist users", hint: "Add, switch off and remove users", actions: CRUD },
      { id: "team.access", label: "Access management", hint: "What each pharmacist may do", actions: ["edit"] },
    ],
  },
  { id: "activities", label: "Activity log", features: [{ id: "activities.log", label: "Activity log", hint: "Who did what, and when", actions: ["view"] }] },
  { id: "desktop", label: "Desktop app", features: [{ id: "desktop.app", label: "Desktop app", hint: "Offline billing on a computer, with cloud sync", actions: ["use"] }] },
  {
    id: "ai",
    label: "AI features",
    ai: true,
    features: [
      { id: "ai.assistant", label: "AI assistant", hint: "DavaDesk AI chat and its actions", actions: ["use"] },
      { id: "ai.voice", label: "Voice", hint: "Spoken replies and voice typing", actions: ["use"] },
      { id: "ai.scan_purchase", label: "Scan purchase invoices", hint: "Read supplier invoices and medicine packs with AI", actions: ["use"] },
      { id: "ai.scan_billing", label: "Scan to bill", hint: "Read medicine packs or prescriptions into a bill", actions: ["use"] },
      { id: "ai.data_import", label: "AI data import", hint: "Move data in from other software, read by AI", actions: ["view", "use"] },
      { id: "ai.enrich", label: "AI medicine details", hint: "Fill salt, maker and pack details with AI", actions: ["use"] },
      { id: "ai.tips", label: "AI business tips", hint: "Tips on the dashboard", actions: ["view"] },
      { id: "ai.credits", label: "AI credits", hint: "Daily complimentary credits and credit packs", actions: ["use"] },
    ],
  },
];

// ---- Tree helpers -------------------------------------------------------------------

const FEATURES = TREE.flatMap((m) => m.features.map((f) => ({ ...f, module: m.id })));
const LEAVES = FEATURES.flatMap((f) => f.actions.map((a) => `${f.id}.${a}`));
const LEAF_SET = new Set(LEAVES);
const NODE_IDS = new Set(["*", ...TREE.map((m) => m.id), ...FEATURES.map((f) => f.id), ...LEAVES]);
const AI_LEAVES = LEAVES.filter((l) => l.startsWith("ai."));

// The node itself first, then its parents, then "*"
function lineage(leaf) {
  const parts = leaf.split(".");
  const out = [];
  for (let i = parts.length; i > 0; i--) out.push(parts.slice(0, i).join("."));
  out.push("*");
  return out;
}

const isNode = (id) => typeof id === "string" && NODE_IDS.has(id);
// Leaves under a node (the node itself when it is a leaf)
const leavesOf = (id) => (id === "*" ? LEAVES : LEAVES.filter((l) => l === id || l.startsWith(`${id}.`)));

const emptyRules = () => ({ grant: [], revoke: [] });

// Keep only known node ids, without duplicates; a node in both lists is revoked
function cleanRules(input) {
  const src = input && typeof input === "object" ? input : {};
  const list = (v) => [...new Set((Array.isArray(v) ? v : []).filter(isNode))];
  const revoke = list(src.revoke);
  const grant = list(src.grant).filter((id) => !revoke.includes(id));
  return { grant, revoke };
}

// What one rule set says about a leaf: true, false, or null (says nothing)
function ruleFor(rules, leaf) {
  if (!rules) return null;
  const grant = rules.grant || [];
  const revoke = rules.revoke || [];
  for (const node of lineage(leaf)) {
    if (revoke.includes(node)) return false;
    if (grant.includes(node)) return true;
  }
  return null;
}

// ---- Plans ---------------------------------------------------------------------------

// Built-in plan rules, used until a plan has its own (edited in the admin panel)
// and on a desktop app that hasn't pulled them yet
const DEFAULT_PLAN_RULES = {
  COMPLETE: { grant: ["*"], revoke: [] },
  ESSENTIAL: { grant: ["*"], revoke: ["ai"] },
  // Closed plans from before the launch keep everything they had
  BASIC: { grant: ["*"], revoke: [] },
  ADVANCED: { grant: ["*"], revoke: [] },
  AGENTIC: { grant: ["*"], revoke: [] },
  // A custom package has only what its package lists
  CUSTOM: { grant: [], revoke: [] },
};
const BEST_PLAN = "COMPLETE";

const planRulesFor = (code, stored) => (stored && Array.isArray(stored.grant) ? cleanRules(stored) : cleanRules(DEFAULT_PLAN_RULES[code] || emptyRules()));

/**
 * The rule layers for a pharmacy document (fields: subscription, plan_access,
 * access_overrides, account_overrides). `planRules` (optional) is the current
 * definition of the pharmacy's plan, when the caller has it fresher than the
 * copy on the pharmacy.
 */
function layersOf(pharmacy, planRules = null) {
  const sub = pharmacy?.subscription || null;
  const code = sub?.plan || null;
  if (!code) return { plan: null, layers: [] };
  const stored = pharmacy?.plan_access?.plan === code ? pharmacy.plan_access.rules : null;
  const layers = [{ source: "plan", rules: planRules ? cleanRules(planRules) : planRulesFor(code, stored) }];
  if (code === "CUSTOM") layers.push({ source: "package", rules: cleanRules(sub.package?.rules) });
  if (pharmacy.account_overrides) layers.push({ source: "account", rules: cleanRules(pharmacy.account_overrides) });
  if (pharmacy.access_overrides) layers.push({ source: "pharmacy", rules: cleanRules(pharmacy.access_overrides) });
  return { plan: code, layers };
}

// Which leaves are on, and where each decision came from
// `bestRules`: the best plan's current rules, for upgrade offers (optional)
function resolve(pharmacy, planRules = null, bestRules = null) {
  const { plan, layers } = layersOf(pharmacy, planRules);
  const granted = new Set();
  const revokedBy = {};
  for (const leaf of LEAVES) {
    let on = false;
    let by = "plan";
    for (const layer of layers) {
      const r = ruleFor(layer.rules, leaf);
      if (r !== null) {
        on = r;
        by = layer.source;
      }
    }
    if (on) granted.add(leaf);
    else revokedBy[leaf] = by;
  }
  return { plan, granted, revokedBy, bestRules: bestRules ? cleanRules(bestRules) : null, package_name: plan === "CUSTOM" ? pharmacy.subscription?.package?.name || "Custom package" : null };
}

const has = (resolved, id) => {
  if (!resolved) return false;
  if (LEAF_SET.has(id)) return resolved.granted.has(id);
  return leavesOf(id).some((l) => resolved.granted.has(l));
};

// Would the best plan give this leaf, with nothing taken away by an admin?
function upgradeable(resolved, leaf) {
  if (!resolved || !resolved.plan || resolved.plan === BEST_PLAN) return false;
  // Switched off by DavaDesk for this pharmacy: an upgrade wouldn't bring it back
  if (resolved.revokedBy[leaf] === "account" || resolved.revokedBy[leaf] === "pharmacy") return false;
  return ruleFor(resolved.bestRules || planRulesFor(BEST_PLAN, null), leaf) === true;
}

// ---- Routes --------------------------------------------------------------------------

const METHOD_ACTION = { GET: "view", HEAD: "view", POST: "create", PUT: "edit", PATCH: "edit", DELETE: "delete" };
const ALWAYS = "ALWAYS";
const ALL = /^\/.*/;
// R(methods, path, need): need is ALWAYS, a list of leaves (any one is enough), or
// a feature id to which the method's action is added
const R = (methods, path, need) => ({ methods: methods === "*" ? null : methods.split(","), path, need });

// Lookups that making a bill or a purchase needs, whatever else is switched off
const STOCK_LOOKUP = ["inventory.stock.view", "billing.bills.create", "billing.bills.edit", "purchases.bills.create", "purchases.bills.edit", "returns.notes.create", "expiry.notes.create", "short_book.items.create", "restock.reminders.create", "inventory.products.view"];
const PRODUCT_LOOKUP = ["inventory.products.view", ...STOCK_LOOKUP];
const CUSTOMER_LOOKUP = ["customers.records.view", "billing.bills.create", "billing.bills.edit", "restock.reminders.create"];
const SUPPLIER_LOOKUP = ["suppliers.records.view", "purchases.bills.create", "purchases.bills.edit", "returns.notes.create", "expiry.notes.create", "short_book.items.create"];

const MOUNTS = {
  // Signing in, the plan itself, support and messages always work: a pharmacy
  // must be able to pay, ask for help and read notices whatever it has
  "/api/auth": { rules: [R("*", ALL, ALWAYS)] },
  "/api/account": { rules: [R("*", ALL, ALWAYS)] },
  "/api/billing": { rules: [R("*", ALL, ALWAYS)] },
  "/api/notifications": { rules: [R("*", ALL, ALWAYS)] },
  "/api/support": { rules: [R("*", ALL, ALWAYS)] },
  "/api/broadcasts": { rules: [R("*", ALL, ALWAYS)] },
  "/api/public": { rules: [R("*", ALL, ALWAYS)] },
  "/api/webhook": { rules: [R("*", ALL, ALWAYS)] },
  "/api/credits": {
    rules: [R("POST", /^\/checkout\/?$/, ["ai.credits.use"]), R("PUT", /^\/engine\/?$/, ["ai.assistant.use"]), R("GET", ALL, ALWAYS)],
  },
  "/api/assistant": { rules: [R("*", /^\/(tts|transcribe)(\/|$)/, ["ai.voice.use"]), R("*", ALL, ["ai.assistant.use"])] },
  "/api/imports": { rules: [R("GET", ALL, ["ai.data_import.view", "ai.data_import.use"]), R("*", ALL, ["ai.data_import.use"])] },
  "/api/migrate": { rules: [R("GET", ALL, ["settings.data_transfer.view"]), R("*", ALL, ["settings.data_transfer.create"])] },
  "/api/medicines": { rules: [R("*", /^\/enrich\/?$/, ["ai.enrich.use"]), R("*", ALL, ALWAYS)] },
  "/api/dashboard": {
    rules: [
      R("GET", /^\/ai-tips\/?$/, ["ai.tips.view"]),
      R("GET", /^\/(sales-trend|top-products|supplier-analysis|product-performance|sales-chart)\/?$/, ["dashboard.reports.view"]),
      R("GET", /^\/stats\/?$/, ["dashboard.reports.view", "dashboard.home.view"]),
      R("*", ALL, ["dashboard.home.view"]),
    ],
  },
  "/api/activities": { rules: [R("*", ALL, ["activities.log.view"])] },
  "/api/bills": {
    feature: "billing.bills",
    rules: [
      R("*", /^\/drafts(\/|$)/, "billing.drafts"),
      R("POST", /^\/scan-product\/?$/, ["ai.scan_billing.use"]),
      R("POST", /^\/match-inventory\/?$/, ["billing.bills.create", "billing.bills.edit"]),
      R("GET", /^\/(flags|last-discount|insights)\/?$/, ["billing.bills.view", "billing.bills.create"]),
      R("GET", /^\/doctors/, ["billing.prescriptions.view", "billing.bills.create", "billing.bills.edit"]),
      R("POST", /^\/doctors\/ensure-global\/?$/, ["billing.prescriptions.create", "billing.bills.create", "billing.bills.edit"]),
      R("GET", /^\/prescriptions\//, ["billing.prescriptions.view"]),
      R("POST", /^\/prescriptions\/?$/, ["billing.prescriptions.create"]),
      R("POST", /^\/[^/]+\/prescription\/?$/, ["billing.prescriptions.create"]),
      R("POST", /^\/[^/]+\/(mark-paid|record-payment)\/?$/, ["billing.payments.create"]),
      R("POST", /^\/[^/]+\/(pdf|email|send-email)\/?$/, ["billing.sharing.create"]),
      R("*", /^\/[^/]+\/share\/?$/, ["billing.sharing.create"]),
      R("POST", /^\/[^/]+\/update-delivery\/?$/, ["billing.delivery.edit"]),
    ],
  },
  "/api/sales-returns": {
    rules: [R("GET", ALL, ["billing.sales_returns.view"]), R("POST", /^\/[^/]+\/cancel\/?$/, ["billing.sales_returns.delete"]), R("*", ALL, ["billing.sales_returns.create"])],
  },
  "/api/purchases": {
    feature: "purchases.bills",
    rules: [
      R("*", /^\/drafts(\/|$)/, "purchases.drafts"),
      R("POST", /^\/(scan-image|scan-bill)\/?$/, ["ai.scan_purchase.use"]),
      R("GET", /^\/scan-status\//, ["ai.scan_purchase.use"]),
      R("POST", /^\/match-suggestions\/?$/, ["purchases.bills.create", "purchases.bills.edit"]),
      R("POST", /^\/(parse-csv|csv-columns|csv|bulk-import)\/?$/, ["purchases.csv_import.create"]),
      R("GET", /^\/(product-history|price-history)/, ["purchases.history.view", "purchases.bills.create", "billing.bills.create"]),
      R("POST", /^\/[^/]+\/(labels|pdf)\/?$/, ["purchases.labels.create"]),
      R("POST", /^\/[^/]+\/payments\/?$/, ["purchases.payments.create"]),
      R("GET", /^\/[^/]+\/stock-impact\/?$/, ["purchases.bills.view", "purchases.bills.edit", "purchases.bills.delete"]),
    ],
  },
  "/api/inventory": {
    feature: "inventory.stock",
    rules: [
      R("PATCH", /^\/[^/]+\/(add|set)-quantity\/?$/, ["inventory.adjust.edit"]),
      R("GET", /^\/duplicates\/?$/, ["inventory.merge.view"]),
      R("POST", /^\/merge\/?$/, ["inventory.merge.edit"]),
      R("PUT", /^\/threshold\/?$/, ["inventory.thresholds.edit"]),
      R("GET", ALL, STOCK_LOOKUP),
    ],
  },
  "/api/products": {
    feature: "inventory.products",
    rules: [
      R("GET", ALL, PRODUCT_LOOKUP),
      R("POST", /^\/?$/, ["inventory.products.create", "purchases.bills.create", "purchases.bills.edit"]),
      R("POST", /^\/bulk-delete\/?$/, ["inventory.products.delete"]),
    ],
  },
  "/api/customers": {
    feature: "customers.records",
    rules: [
      R("GET", /^\/[^/]+\/statement\/?$/, ["customers.statements.view"]),
      R("GET", /^\/[^/]+\/unpaid-bills\/?$/, ["customers.records.view", "billing.payments.create", "customers.dues.create"]),
      R("GET", /^\/tiers\/config\/?$/, ["customers.tiers.view", ...CUSTOMER_LOOKUP]),
      R("PUT", /^\/tiers\/config\/?$/, ["customers.tiers.edit"]),
      R("PUT", /^\/[^/]+\/tier\/?$/, ["customers.tiers.edit"]),
      R("GET", ALL, CUSTOMER_LOOKUP),
      R("POST", /^\/?$/, ["customers.records.create", "billing.bills.create"]),
      R("POST", /^\/[^/]+\/(clear-debt|advance)\/?$/, ["customers.dues.create"]),
    ],
  },
  "/api/suppliers": {
    feature: "suppliers.records",
    rules: [
      R("*", /^\/[^/]+\/csv-template\/?$/, "suppliers.csv_templates"),
      R("GET", ALL, SUPPLIER_LOOKUP),
      R("POST", /^\/(ensure-global)?\/?$/, ["suppliers.records.create", "purchases.bills.create", "purchases.bills.edit"]),
      R("POST", /^\/[^/]+\/(pay-all|pay-part)\/?$/, ["suppliers.payments.create"]),
      R("POST", /^\/(merge-preview|merge)\/?$/, ["suppliers.merge.edit"]),
    ],
  },
  "/api/returns": {
    feature: "returns.notes",
    rules: [R("POST", /^\/[^/]+\/payments\/?$/, ["returns.payments.create"]), R("POST", /^\/(move-batch|restore-batch)\/?$/, ["returns.notes.create"])],
  },
  "/api/expiry": {
    feature: "expiry.notes",
    rules: [R("POST", /^\/[^/]+\/payments\/?$/, ["expiry.payments.create"]), R("POST", /^\/(move-batch|restore-batch)\/?$/, ["expiry.notes.create"])],
  },
  "/api/reminders": {
    feature: "restock.reminders",
    rules: [R("POST", /^\/([^/]+\/purchase-draft|bulk-purchase-draft)\/?$/, ["restock.purchase_drafts.create"]), R("POST", /^\/check-due\/?$/, ["restock.reminders.view"])],
  },
  "/api/shortbook": { feature: "short_book.items", rules: [] },
  "/api/pharmacy": { rules: [R("GET", ALL, ALWAYS), R("*", ALL, ["settings.pharmacy.edit"])] },
  "/api/settings": { rules: [R("POST", /^\/(request-lock-otp|verify-and-update-lock)\/?$/, ["settings.security_lock.edit"]), R("*", ALL, ALWAYS)] },
  "/api/users": {
    rules: [
      R("*", /^\/me(\/|$)/, ALWAYS),
      R("*", /^\/(request-profile-update|access\/schema)\/?$/, ALWAYS),
      R("PUT", /^\/[^/]+\/permissions\/?$/, ["team.access.edit"]),
      R("POST", /^\/(verify|[^/]+\/resend-invite)?\/?$/, ["team.users.create"]),
      R("POST", /^\/[^/]+\/(status|seat)\/?$/, ["team.users.edit"]),
      R("DELETE", ALL, ["team.users.delete"]),
      R("GET", ALL, ["team.users.view"]),
    ],
  },
  // Removing a desktop computer always works; signing one in needs the desktop app
  "/api/desktop": {
    rules: [R("*", /^\/(authorize|token|session)\/?$/, ["desktop.app.use"]), R("*", ALL, ALWAYS)],
  },
};

const FEATURE_OF = Object.fromEntries(FEATURES.map((f) => [f.id, f]));

// The leaves a request needs (any one is enough), or ALWAYS, or null when the
// mount isn't listed
function needFor({ method, baseUrl, path }) {
  const mount = MOUNTS[baseUrl];
  if (!mount) return null;
  const m = String(method || "GET").toUpperCase();
  const p = path || "/";
  const rule = mount.rules.find((r) => (!r.methods || r.methods.includes(m)) && r.path.test(p));
  const need = rule ? rule.need : mount.feature || null;
  if (!need) return null;
  if (need === ALWAYS || Array.isArray(need)) return need;
  // A feature: the method's action, or the nearest one the feature has
  const f = FEATURE_OF[need];
  let action = METHOD_ACTION[m] || "edit";
  if (!f.actions.includes(action)) action = action === "delete" && f.actions.includes("edit") ? "edit" : f.actions.includes("edit") ? "edit" : f.actions[0];
  return [`${need}.${action}`];
}

const labelOfLeaf = (leaf) => {
  const parts = leaf.split(".");
  const action = parts.pop();
  const f = FEATURE_OF[parts.join(".")];
  if (!f) return leaf;
  return f.actions.length > 1 ? `${f.label} (${ACTION_LABELS[action].toLowerCase()})` : f.label;
};

/**
 * Decide one request for a pharmacy. Returns null when allowed, else the 403 body.
 * `desktop`: the request is answered by the desktop app, which also needs desktop.app.use.
 */
function decide(resolved, { method, baseUrl, path }, { desktop = false } = {}) {
  const need = needFor({ method, baseUrl, path });
  if (need === null) return { code: "FEATURE_LOCKED", detail: "This isn't available for your pharmacy.", feature: null, upgrade: false };
  if (desktop && need !== ALWAYS && !resolved.granted.has("desktop.app.use") && !["/api/auth", "/api/notifications", "/api/billing"].includes(baseUrl)) {
    return lockedBody(resolved, "desktop.app.use");
  }
  if (need === ALWAYS) return null;
  if (need.some((l) => resolved.granted.has(l))) return null;
  return lockedBody(resolved, need[0]);
}

function lockedBody(resolved, leaf) {
  const upgrade = upgradeable(resolved, leaf);
  const label = labelOfLeaf(leaf);
  const ai = leaf.startsWith("ai.");
  return {
    code: "FEATURE_LOCKED",
    feature: leaf,
    upgrade,
    upgrade_plan: upgrade ? BEST_PLAN : null,
    ai,
    detail: upgrade
      ? `${label} is part of DavaDesk Complete. Upgrade to use it.`
      : `${label} is switched off for your pharmacy. Contact DavaDesk support to turn it on.`,
  };
}

// For the app and the admin panel: the tree with labels
const publicTree = () =>
  TREE.map((m) => ({
    id: m.id,
    label: m.label,
    ai: !!m.ai,
    features: m.features.map((f) => ({ id: f.id, label: f.label, hint: f.hint, actions: f.actions.map((a) => ({ id: `${f.id}.${a}`, action: a, label: ACTION_LABELS[a] })) })),
  }));

// Plain words for a rule set ("Billing", "Purchases except Purchase payments", ...)
function describeRules(rules) {
  const r = resolve({ subscription: { plan: "CUSTOM", package: { rules } } });
  const out = [];
  for (const m of TREE) {
    const leaves = leavesOf(m.id);
    const on = leaves.filter((l) => r.granted.has(l));
    if (!on.length) continue;
    if (on.length === leaves.length) {
      out.push(m.label);
      continue;
    }
    for (const f of m.features) {
      const fl = leavesOf(f.id);
      const fon = fl.filter((l) => r.granted.has(l));
      if (!fon.length) continue;
      out.push(fon.length === fl.length ? f.label : `${f.label} (${fon.map((l) => ACTION_LABELS[l.split(".").pop()].toLowerCase()).join(", ")})`);
    }
  }
  return out;
}

// What the app needs to know about its pharmacy's features
function view(resolved) {
  return {
    plan: resolved.plan,
    package_name: resolved.package_name,
    granted: [...resolved.granted].sort(),
    ai: AI_LEAVES.some((l) => resolved.granted.has(l)),
    // Leaves locked by the plan that the best plan has (the app offers an upgrade)
    upgradeable: LEAVES.filter((l) => !resolved.granted.has(l) && upgradeable(resolved, l)),
  };
}

module.exports = {
  TREE,
  FEATURES,
  LEAVES,
  AI_LEAVES,
  ACTION_LABELS,
  MOUNTS,
  ALWAYS,
  DEFAULT_PLAN_RULES,
  BEST_PLAN,
  isNode,
  leavesOf,
  cleanRules,
  emptyRules,
  ruleFor,
  planRulesFor,
  layersOf,
  resolve,
  has,
  upgradeable,
  needFor,
  decide,
  lockedBody,
  publicTree,
  describeRules,
  view,
};
