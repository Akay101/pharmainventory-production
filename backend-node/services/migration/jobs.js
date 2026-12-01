// An import job: one file, one kind of data, for one pharmacy.
//
//   upload -> mapped -> matching -> ready -> committing -> committed -> undone
//
// Rows are staged in migration_rows (the file's own cells are kept, so a new
// column mapping re-reads them without another upload). Products are decided
// once per distinct product in migration_products. Nothing reaches the
// pharmacy's records until commit, every record made carries import_job_id,
// and import_keys (unique per pharmacy) makes a re-run of the same data skip
// what is already there instead of adding it twice.
const crypto = require("crypto");
const { v4: uuidv4 } = require("uuid");
const { ENTITIES, SOURCES } = require("./fields");
const { readSheets, knownReport, fromHeadings } = require("./read");
const { readLayout, mainSheet } = require("./aiLayout");
const { normalizeRow, effective } = require("./normalize");
const { matchForPurchase } = require("../ai/inventoryMatch");
const { looseNameRegex, normalizeText } = require("../search/normalize");
const { identityGaps } = require("../../utils/catalogDetails");
const { logActivity } = require("../../utils/activityLogger");

const CHUNK = 500;
const STALE_MS = 2 * 60 * 1000; // a background step with no progress for this long can be restarted

class JobError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const now = () => new Date().toISOString();
const today = () => new Date().toISOString().slice(0, 10);
const round2 = (n) => Math.round(n * 100) / 100;

let indexesReady = null;
function ensureIndexes(db) {
  indexesReady ||= Promise.all([
    db.collection("migration_jobs").createIndex({ id: 1 }, { unique: true }),
    db.collection("migration_jobs").createIndex({ pharmacy_id: 1, created_at: -1 }),
    db.collection("migration_rows").createIndex({ job_id: 1, row_no: 1 }),
    db.collection("migration_rows").createIndex({ job_id: 1, status: 1 }),
    db.collection("migration_products").createIndex({ job_id: 1, key: 1 }, { unique: true }),
    db.collection("migration_products").createIndex({ job_id: 1, status: 1 }),
    db.collection("import_keys").createIndex({ pharmacy_id: 1, entity: 1, key: 1 }, { unique: true }),
    db.collection("import_keys").createIndex({ job_id: 1 }),
    db.collection("import_changes").createIndex({ job_id: 1 }),
  ]).catch((err) => {
    indexesReady = null;
    throw err;
  });
  return indexesReady;
}

const publicJob = (job) => {
  if (!job) return null;
  const { _id, ...rest } = job;
  return rest;
};

async function getJob(db, pharmacyId, jobId) {
  const job = await db.collection("migration_jobs").findOne({ id: String(jobId), pharmacy_id: pharmacyId });
  if (!job) throw new JobError("Import not found", 404);
  return job;
}

const isStale = (job, ms = STALE_MS) => !job.heartbeat_at || Date.now() - new Date(job.heartbeat_at).getTime() > ms;

async function setJob(db, job, set) {
  await db.collection("migration_jobs").updateOne({ id: job.id }, { $set: { ...set, updated_at: now(), heartbeat_at: now() } });
}

// ---- 1. Upload ------------------------------------------------------------------------------

const PREPARING = ["reading", "analysing"];

// Upload: the job is saved at once and the file is read in the background
// (reading -> AI layout -> rows staged -> checks), so a large file never holds
// the request open. The admin can cancel while it's being prepared.
async function createJob(db, { pharmacyId, actor, entity, source, file, options = {} }) {
  await ensureIndexes(db);
  if (!ENTITIES[entity]) throw new JobError("Choose what this file holds: purchases, sales, stock, products, suppliers or customers");
  if (!SOURCES[source]) throw new JobError("Choose which software the file came from");
  const pharmacy = await db.collection("pharmacies").findOne({ id: pharmacyId }, { projection: { _id: 0, id: 1, name: 1 } });
  if (!pharmacy) throw new JobError("Pharmacy not found", 404);
  if (!file?.buffer?.length) throw new JobError("The file is empty");

  const job = {
    id: uuidv4(),
    pharmacy_id: pharmacyId,
    pharmacy_name: pharmacy.name || "",
    entity,
    source,
    file_name: String(file.name || "upload").slice(0, 200),
    file_sha256: crypto.createHash("sha256").update(file.buffer).digest("hex"),
    file_bytes: file.buffer.length,
    sheet: null,
    header_row: null,
    headers: [],
    mapping: {},
    meta: null,
    options: {
      include_expired: !!options.include_expired,
      quantity_in: options.quantity_in === "units" ? "units" : "packs",
      // Purchase history adds the bought quantities to stock; sales history takes the sold ones out
      add_to_stock: options.add_to_stock === undefined ? true : !!options.add_to_stock,
      deduct_stock: options.deduct_stock === undefined ? true : !!options.deduct_stock,
      amount_includes_gst: undefined,
    },
    // A value for every row where the file's cell is empty, e.g. one date for undated bills
    fills: isoDay(options.purchase_date) ? { invoice_date: isoDay(options.purchase_date) } : {},
    status: "reading",
    total_rows: 0,
    counts: {},
    progress: { step: "reading", label: "Reading the file" },
    ai: null,
    created_by: actor,
    created_at: now(),
    updated_at: now(),
    heartbeat_at: now(),
  };
  const earlier = await db.collection("migration_jobs").findOne(
    { pharmacy_id: pharmacyId, file_sha256: job.file_sha256, entity, status: "committed" },
    { projection: { _id: 0, id: 1, committed_at: 1 } }
  );
  if (earlier) job.same_file_as = earlier;
  await db.collection("migration_jobs").insertOne(job);
  setImmediate(() => prepare(db, job, file, { fresh: !!options.fresh_ai }).catch((err) => console.error(`[Import ${job.id}] prepare failed:`, err)));
  return publicJob(job);
}

const stillPreparing = (db, job) => db.collection("migration_jobs").countDocuments({ id: job.id, status: { $in: PREPARING } }, { limit: 1 });

async function prepare(db, job, file, { fresh }) {
  const stage = (status, progress, extra = {}) => db.collection("migration_jobs").updateOne({ id: job.id, status: { $in: PREPARING } }, { $set: { status, progress, ...extra, updated_at: now(), heartbeat_at: now() } });
  try {
    const sheets = await readSheets(file.buffer, file.name);
    if (!(await stillPreparing(db, job))) return;
    let read = knownReport(sheets, job.entity);
    let ai = null;
    if (!read) {
      const sheet = sheets[mainSheet(sheets)];
      const startedAt = now();
      const by = job.created_by?.email || job.created_by?.id || "unknown";
      await stage("analysing", { step: "analysing", label: "Reading the layout" }, { ai: { status: "running", by, started_at: startedAt, calls: 0 } });
      try {
        const lay = await readLayout(db, {
          entity: job.entity,
          rows: sheet.rows,
          actor: job.created_by,
          pharmacyId: job.pharmacy_id,
          jobId: job.id,
          fresh,
          onStage: (label) => stage("analysing", { step: "analysing", label }),
        });
        // Every AI call is logged even if the import is cancelled, for cost and limits
        if (lay.usage.calls) {
          await db.collection("import_ai_usage").insertOne({ job_id: job.id, pharmacy_id: job.pharmacy_id, by, at: startedAt, entity: job.entity, file_name: job.file_name, ...lay.usage });
        }
        ai = {
          status: "done",
          source: lay.source,
          by,
          started_at: startedAt,
          finished_at: now(),
          calls: lay.usage.calls,
          attempts: lay.attempts,
          model: lay.usage.model || null,
          input_tokens: lay.usage.input_tokens,
          output_tokens: lay.usage.output_tokens,
          cost_usd: lay.usage.usd,
          cost_inr: lay.usage.inr,
          usd_inr: lay.usage.usd_inr || null,
          report_type: lay.spec.report_type,
          software: lay.spec.software,
          notes: lay.spec.notes,
          confidence: lay.spec.confidence,
          checked: lay.spec.checked || null,
          quality: lay.quality,
          lines: lay.applied.stats.lines,
          skipped_rows: lay.applied.stats.skipped,
          group_rows: lay.applied.stats.group_rows,
        };
        read = {
          sheet: sheet.name,
          header_row: lay.spec.header_row || null,
          headers: lay.applied.headers,
          mapping: lay.applied.mapping,
          rows: lay.applied.rows,
          meta: { report: "ai", label: lay.spec.report_type || null, period_from: lay.spec.period_from, period_to: lay.spec.period_to, warnings: lay.quality.ok ? [] : lay.quality.problems },
          conventions: { quantity_in: lay.spec.quantity_unit, amount_includes_gst: lay.spec.amount_includes_gst },
          auto: lay.quality.ok,
        };
      } catch (err) {
        ai = { status: "failed", by, started_at: startedAt, finished_at: now(), calls: 0, cost_inr: 0, error: err.message || "The AI couldn't read this layout", category: err.category || "ai" };
        if (err.category === undefined) console.error(`[Import ${job.id}] AI layout failed:`, err);
      }
      if (!(await stillPreparing(db, job))) return;
      if (!read) read = { ...fromHeadings([sheet], ENTITIES[job.entity].fields), auto: false };
    } else read.auto = true;

    if (read.rows.length > 200000) throw new JobError("This file has more than 2,00,000 lines. Split it into smaller files.");
    await stage("analysing", { step: "staging", label: "Preparing the rows", done: 0, total: read.rows.length });
    for (let i = 0; i < read.rows.length; i += CHUNK) {
      if (!(await stillPreparing(db, job))) return db.collection("migration_rows").deleteMany({ job_id: job.id });
      await db.collection("migration_rows").insertMany(
        read.rows.slice(i, i + CHUNK).map((r) => ({
          job_id: job.id,
          row_no: r.row_no,
          cells: r.cells.map((c) => (c instanceof Date ? c : c === null || c === undefined ? "" : c)),
          status: "pending",
        })),
        { ordered: false }
      );
      if (i % (CHUNK * 10) === 0) await stage("analysing", { step: "staging", label: "Preparing the rows", done: i, total: read.rows.length });
    }
    const options = { ...job.options, ...(read.conventions?.quantity_in ? { quantity_in: read.conventions.quantity_in } : {}), amount_includes_gst: read.conventions?.amount_includes_gst };
    const ready = await db.collection("migration_jobs").findOneAndUpdate(
      { id: job.id, status: { $in: PREPARING } },
      {
        $set: {
          status: "mapped",
          sheet: read.sheet,
          header_row: read.header_row,
          headers: read.headers,
          mapping: read.mapping,
          meta: read.meta || null,
          options,
          ai,
          total_rows: read.rows.length,
          progress: null,
          updated_at: now(),
        },
      },
      { returnDocument: "after" }
    );
    if (!ready) return db.collection("migration_rows").deleteMany({ job_id: job.id });
    // A layout we're sure of goes straight on to the checks; if the columns don't fit, the admin chooses them
    if (read.auto) {
      await applyMapping(db, job.pharmacy_id, job.id, {}).catch((err) =>
        db.collection("migration_jobs").updateOne({ id: job.id }, { $set: { error: `Check the columns: ${err.message}` } })
      );
    }
  } catch (err) {
    const message = err.status && err.status < 500 ? err.message : "We couldn't read this file. Try saving it again as .xlsx or CSV.";
    if (!err.status || err.status >= 500) console.error(`[Import ${job.id}] reading failed:`, err);
    await db.collection("migration_jobs").updateOne({ id: job.id, status: { $in: PREPARING } }, { $set: { status: "failed", error: message, progress: null, updated_at: now() } });
  }
}

// Sample values under each column, for the mapping screen
async function samples(db, job, limit = 5) {
  if (!job.headers?.length) return [];
  const rows = await db.collection("migration_rows").find({ job_id: job.id }).sort({ row_no: 1 }).limit(limit).toArray();
  return job.headers.map((_, i) => rows.map((r) => {
    const v = r.cells[i];
    return v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? "").slice(0, 60);
  }));
}

// ---- 2. Mapping and checks ---------------------------------------------------------------------

function cleanMapping(job, mapping) {
  const fields = ENTITIES[job.entity].fields;
  const out = {};
  const used = new Set();
  for (const f of fields) {
    const v = mapping?.[f.key];
    if (v === null || v === undefined || v === "") continue;
    const col = Number(v);
    if (!Number.isInteger(col) || col < 0 || col >= job.headers.length) throw new JobError(`Column for ${f.label} doesn't exist`);
    if (used.has(col)) throw new JobError(`"${job.headers[col] || `Column ${col + 1}`}" is chosen for two fields`);
    used.add(col);
    out[f.key] = col;
  }
  // A supplier column can be missing: the admin fills it for all rows or leaves it ("Unknown supplier")
  const missing = fields.filter((f) => f.required && out[f.key] === undefined && !(job.entity === "purchases" && f.key === "supplier_name")).map((f) => f.label);
  if (missing.length) throw new JobError(`Choose a column for: ${missing.join(", ")}`);
  return out;
}

const usesProducts = (entity) => ["stock", "products", "purchases", "sales"].includes(entity);
const BILLS = ["purchases", "sales"];
const isoDay = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) && !isNaN(Date.parse(v)) ? String(v) : null);

// Re-reads every staged row with the mapping, then matches products in the background
async function applyMapping(db, pharmacyId, jobId, { mapping, options = {} }) {
  const job = await getJob(db, pharmacyId, jobId);
  if (!["mapped", "ready", "failed"].includes(job.status)) throw new JobError("This import can't be changed now");
  const clean = cleanMapping(job, mapping ?? job.mapping);
  const opts = {
    include_expired: options.include_expired === undefined ? job.options.include_expired : !!options.include_expired,
    quantity_in: (options.quantity_in || job.options.quantity_in) === "units" ? "units" : "packs",
    add_to_stock: options.add_to_stock === undefined ? job.options.add_to_stock !== false : !!options.add_to_stock,
    // What the layout check found about the amounts, and the admin's earlier choices, are kept
    ...(job.options.amount_includes_gst !== undefined && job.options.amount_includes_gst !== null ? { amount_includes_gst: !!job.options.amount_includes_gst } : {}),
    ...(options.amount_includes_gst !== undefined && options.amount_includes_gst !== null ? { amount_includes_gst: !!options.amount_includes_gst } : {}),
    ...(job.options.import_incomplete === false ? { import_incomplete: false } : {}),
    ...(job.options.deduct_stock === false ? { deduct_stock: false } : {}),
  };
  const claimed = await db.collection("migration_jobs").findOneAndUpdate(
    { id: job.id, status: job.status },
    { $set: { mapping: clean, options: opts, status: "checking", progress: { step: "checking", done: 0, total: job.total_rows }, error: null, updated_at: now(), heartbeat_at: now() } },
    { returnDocument: "after" }
  );
  if (!claimed) throw new JobError("This import is already being changed. Refresh and try again.", 409);
  runInBackground(db, claimed, () => checkAndMatch(db, claimed));
  return publicJob(claimed);
}

function runInBackground(db, job, work) {
  setImmediate(async () => {
    try {
      await work();
    } catch (err) {
      console.error(`[Import ${job.id}] failed:`, err);
      await setJob(db, job, { status: job.status === "committing" ? "failed_commit" : "failed", error: err.message || "Something went wrong" }).catch(() => {});
    }
  });
}

// Fields worth a person's look when empty, even though the row can be imported
const ATTENTION = {
  purchases: ["supplier_name", "invoice_date", "invoice_no", "batch_no", "expiry_date"],
  sales: ["invoice_date", "invoice_no", "batch_no", "expiry_date"],
  stock: ["batch_no", "expiry_date", "purchase_rate"],
  products: ["mrp", "manufacturer"],
  suppliers: ["contact"],
  customers: ["mobile"],
};
// The ones a row imports fine without (a purchase still needs its bill date)
const LEAVABLE = { ...ATTENTION, purchases: ["supplier_name", "invoice_no", "batch_no", "expiry_date"], sales: ["invoice_no", "batch_no", "expiry_date"] };
// Which field an error is about, so the table can point at the cell
const ERROR_FIELD = [
  [/^Bill date/, "invoice_date"], [/^Expiry/, "expiry_date"], [/MRP/, "mrp"], [/^Rate|Purchase rate/, "purchase_rate"],
  [/^Quantity|^Stock quantity|^Free/, "quantity"], [/^Supplier/, "supplier_name"], [/^Product name/, "product_name"],
  [/^Name/, "name"], [/units, which|units don't match/, "units"], [/^Discount/, "discount"], [/^GST/, "gst_rate"],
];

const display = (v) => {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = String(v ?? "").trim();
  return /^[-–—*.\s]+$/.test(s) ? "" : s; // "-", "  -   -" and "*" are empty cells
};

// Rows that go in: complete ones, and incomplete ones (gaps given safe values) unless the admin left those out
const COMPLETE_OR_INCOMPLETE = ["ok", "incomplete"];
const importable = (job) => (job.options?.import_incomplete === false ? ["ok"] : COMPLETE_OR_INCOMPLETE);

// One staged row through the checks, with what the table shows: each field's
// value, the empty fields worth filling, and the fields with a problem
function normalizeOne(job, row, t) {
  const eff = effective(row.cells, job.mapping, row.overrides || {}, job.fills || {});
  const fromFill = (k) => (row.overrides || {})[k] === undefined && job.fills?.[k] !== undefined && eff.mapping[k] >= row.cells.length;
  const r = normalizeRow(job.entity, eff.cells, eff.mapping, {
    today: t,
    includeExpired: job.options.include_expired,
    quantityIn: job.options.quantity_in,
    amountIncludesGst: job.options.amount_includes_gst === null ? undefined : job.options.amount_includes_gst,
    leaveEmpty: job.leave_empty || [],
    fallbackDate: fromFill("invoice_date"),
    lenient: true,
  });
  const values = {};
  for (const f of ENTITIES[job.entity].fields) values[f.key] = eff.mapping[f.key] === undefined ? "" : display(eff.cells[eff.mapping[f.key]]);
  if (r.noise) return { status: "ignored", data: null, errors: [], warnings: [], skip: null, values, missing: [], bad: [], product_key: null, result: null };
  const gaps = r.gaps || [];
  const bad = [...new Set([...r.errors, ...gaps].map((e) => ERROR_FIELD.find(([re]) => re.test(e))?.[1]).filter(Boolean))];
  const left = new Set(job.leave_empty || []);
  const missing = (ATTENTION[job.entity] || []).filter((k) => !left.has(k) && !bad.includes(k) && (values[k] === "" || (k === "batch_no" && /^n\/?a$/i.test(values[k]))));
  // error: can't be imported (no product name, no quantity); incomplete: imports with its gaps empty
  const status = r.errors.length ? "error" : r.skip ? "skipped" : gaps.length ? "incomplete" : "ok";
  return { status, data: r.data, errors: r.errors, gaps: r.errors.length ? [] : gaps, warnings: r.warnings, skip: r.skip || null, values, missing, bad, product_key: r.data?.product_key || null, result: null };
}

async function checkAndMatch(db, job) {
  const groups = new Map();
  const t = today();
  let done = 0;
  const cursor = db.collection("migration_rows").find({ job_id: job.id }).sort({ row_no: 1 });
  let batch = [];
  const flush = async () => {
    if (!batch.length) return;
    await db.collection("migration_rows").bulkWrite(batch, { ordered: false });
    done += batch.length;
    batch = [];
    await setJob(db, job, { progress: { step: "checking", done, total: job.total_rows } });
  };
  for await (const row of cursor) {
    const set = normalizeOne(job, row, t);
    if (COMPLETE_OR_INCOMPLETE.includes(set.status) && usesProducts(job.entity)) {
      const g = groups.get(set.product_key);
      if (g) g.row_count++;
      else groups.set(set.product_key, { sample: set.data, row_count: 1 });
    }
    batch.push({ updateOne: { filter: { _id: row._id }, update: { $set: set } } });
    if (batch.length >= CHUNK) await flush();
  }
  await flush();

  if (usesProducts(job.entity)) await matchProducts(db, job, groups);
  await setJob(db, job, { status: "ready", progress: null, counts: await countJob(db, job) });
}

// A person's edits to one row: re-checked at once, and its product matched if it's new to this import
async function editRow(db, pharmacyId, jobId, rowNo, values) {
  const job = await getJob(db, pharmacyId, jobId);
  if (job.status !== "ready") throw new JobError("This import can't be changed now");
  const row = await db.collection("migration_rows").findOne({ job_id: job.id, row_no: Number(rowNo) });
  if (!row) throw new JobError("Row not found", 404);
  const allowed = new Set(ENTITIES[job.entity].fields.map((f) => f.key));
  const overrides = { ...(row.overrides || {}) };
  for (const [k, v] of Object.entries(values || {})) {
    if (!allowed.has(k)) continue;
    overrides[k] = String(v ?? "").slice(0, 200);
  }
  const before = COMPLETE_OR_INCOMPLETE.includes(row.status) ? row.product_key : null;
  const set = { ...normalizeOne(job, { ...row, overrides }, today()), overrides };
  await db.collection("migration_rows").updateOne({ _id: row._id }, { $set: set });

  if (usesProducts(job.entity)) {
    const col = db.collection("migration_products");
    const after = COMPLETE_OR_INCOMPLETE.includes(set.status) ? set.product_key : null;
    if (before !== after) {
      if (before) {
        await col.updateOne({ job_id: job.id, key: before }, { $inc: { row_count: -1 } });
        await col.deleteOne({ job_id: job.id, key: before, row_count: { $lte: 0 } });
      }
      if (after) {
        const has = await col.findOneAndUpdate({ job_id: job.id, key: after }, { $inc: { row_count: 1 } });
        if (!has) await col.insertOne({ job_id: job.id, key: after, ...(await matchOne(db, job.pharmacy_id, set.data)), row_count: 1, sample: set.data });
      }
    }
  }
  await setJob(db, job, { counts: await countJob(db, job) });
  const { _id, cells, job_id, ...out } = await db.collection("migration_rows").findOne({ _id: row._id });
  return out;
}

// One value for a field in every row where it's empty (value "" takes the fill away), then every row is checked again
async function fillField(db, pharmacyId, jobId, { field, value }) {
  const job = await getJob(db, pharmacyId, jobId);
  if (!["ready", "mapped"].includes(job.status)) throw new JobError("This import can't be changed now");
  const f = ENTITIES[job.entity].fields.find((x) => x.key === field);
  if (!f) throw new JobError("Unknown field");
  const v = String(value ?? "").trim().slice(0, 200);
  const fills = { ...(job.fills || {}) };
  if (v) fills[field] = v;
  else delete fills[field];
  await db.collection("migration_jobs").updateOne({ id: job.id }, { $set: { fills } });
  return applyMapping(db, pharmacyId, jobId, {});
}

// Fields a person chose to leave empty stop counting as "needs attention"; the rows
// import as they are (batch "NA", no expiry). Only fields a row can import without.
async function leaveEmpty(db, pharmacyId, jobId, { field, leave }) {
  const job = await getJob(db, pharmacyId, jobId);
  if (job.status !== "ready") throw new JobError("This import can't be changed now");
  if (!(LEAVABLE[job.entity] || []).includes(field)) throw new JobError("This field can't be left empty: rows need it to be imported");
  const set = new Set(job.leave_empty || []);
  if (leave) set.add(field);
  else set.delete(field);
  await db.collection("migration_jobs").updateOne({ id: job.id }, { $set: { leave_empty: [...set] } });
  // An empty supplier stops a row from importing; leaving it empty means re-checking the rows
  // (opening stock without an expiry is a gap until it's left empty, so those rows are checked again too)
  if (leave && field !== "supplier_name" && !(job.entity === "stock" && field === "expiry_date")) {
    await db.collection("migration_rows").updateMany({ job_id: job.id, missing: field }, { $pull: { missing: field } });
    await setJob(db, job, { counts: await countJob(db, job) });
    return;
  }
  return applyMapping(db, pharmacyId, jobId, {});
}

// Whether rows with gaps go in too (default yes), or only complete rows
async function setIncomplete(db, pharmacyId, jobId, { include }) {
  const job = await getJob(db, pharmacyId, jobId);
  if (job.status !== "ready") throw new JobError("This import can't be changed now");
  const options = { ...job.options, import_incomplete: !!include };
  await db.collection("migration_jobs").updateOne({ id: job.id }, { $set: { options } });
  await setJob(db, { ...job, options }, { counts: await countJob(db, { ...job, options }) });
}

// One decision per distinct product. Earlier decisions (by key) are kept when the mapping changes.
async function matchProducts(db, job, groups) {
  const col = db.collection("migration_products");
  const previous = new Map((await col.find({ job_id: job.id }).toArray()).map((p) => [p.key, p]));
  await col.deleteMany({ job_id: job.id, key: { $nin: [...groups.keys()] } });
  let done = 0;
  for (const [key, g] of groups) {
    const old = previous.get(key);
    const decided = old && ["use", "new", "skip"].includes(old.decision) && old.decided_by;
    const doc = decided
      ? { ...old, row_count: g.row_count, sample: g.sample }
      : { job_id: job.id, key, ...(await matchOne(db, job.pharmacy_id, g.sample)), row_count: g.row_count, sample: g.sample };
    delete doc._id;
    await col.updateOne({ job_id: job.id, key }, { $set: doc }, { upsert: true });
    if (++done % 25 === 0) await setJob(db, job, { progress: { step: "matching", done, total: groups.size } });
  }
}

const fillBlank = (details, from) => {
  for (const k of ["manufacturer", "salt_composition", "hsn_no"]) if (!details[k] && from[k]) details[k] = from[k];
  if (details.gst_rate === null && from.tax_rate !== null && from.tax_rate !== undefined && +from.tax_rate >= 0) details.gst_rate = +from.tax_rate;
  return details;
};

// match: an existing product is used automatically. check: a person picks.
// new: created at commit. needs_details: created once manufacturer and salt are filled in.
async function matchOne(db, pharmacyId, sample) {
  const details = {
    manufacturer: sample.manufacturer,
    salt_composition: sample.salt_composition,
    hsn_no: sample.hsn_no,
    gst_rate: sample.gst_rate,
    category: "medicine",
  };
  const exact = await db.collection("products").find(
    { pharmacy_id: pharmacyId, $or: [{ name: looseNameRegex(sample.product_name) }, { product_name: looseNameRegex(sample.product_name) }] },
    { projection: { _id: 0, id: 1, name: 1, units_per_pack: 1, manufacturer: 1, salt_composition: 1, mrp: 1 } }
  ).limit(5).toArray();
  const same = exact.find((p) => (+p.units_per_pack || 1) === sample.units_per_pack) || (exact.length === 1 ? exact[0] : null);
  if (same) return { decision: "use", status: "match", product_id: same.id, matched_name: same.name, reason: "Same name in the catalog", candidates: [], details };

  const m = await matchForPurchase(db, pharmacyId, { product_name: sample.product_name, manufacturer: sample.manufacturer }, { includeGlobal: true }).catch(() => ({ suggestions: [] }));
  const own = m.suggestions.filter((s) => s.source === "catalog");
  const global = m.suggestions.filter((s) => s.source === "global");
  const candidates = [...own.slice(0, 3), ...global.slice(0, 2)].map((s) => ({
    source: s.source, product_id: s.product_id, product_name: s.product_name, manufacturer: s.manufacturer || "", salt_composition: s.salt_composition || "",
    units_per_pack: s.units_per_pack || null, mrp: s.mrp || null, score: s.score,
  }));
  const top = own[0];
  if (top && top.is_exact && (+top.units_per_pack || 1) === sample.units_per_pack) {
    return { decision: "use", status: "match", product_id: top.product_id, matched_name: top.product_name, reason: "Matched in the catalog", candidates, details };
  }
  if (own.length) return { decision: null, status: "check", product_id: null, reason: "Close names in the catalog", candidates, details };

  const g = global.find((s) => s.is_high_confidence);
  if (g) fillBlank(details, g);
  const gaps = identityGaps(details);
  return {
    decision: gaps.length ? null : "new",
    status: gaps.length ? "needs_details" : "new",
    product_id: null,
    reason: gaps.length ? `Missing ${gaps.join(" and ")}` : g ? "New, details from the medicine database" : "New product",
    candidates,
    details,
  };
}

// A person's choice for one product: use an existing one, create it new (with details), or leave it out
async function decideProduct(db, pharmacyId, jobId, key, body) {
  const job = await getJob(db, pharmacyId, jobId);
  if (job.status !== "ready") throw new JobError("This import can't be changed now");
  const col = db.collection("migration_products");
  const p = await col.findOne({ job_id: job.id, key: String(key) });
  if (!p) throw new JobError("Product not found in this import", 404);
  const set = { decided_by: true, decided_at: now() };
  if (body.action === "use") {
    const product = await db.collection("products").findOne({ id: String(body.product_id), pharmacy_id: pharmacyId }, { projection: { _id: 0, id: 1, name: 1 } });
    if (!product) throw new JobError("Choose a product from this pharmacy's catalog");
    Object.assign(set, { decision: "use", status: "match", product_id: product.id, matched_name: product.name, reason: "Chosen by hand" });
  } else if (body.action === "new") {
    const details = { ...p.details };
    for (const k of ["manufacturer", "salt_composition", "hsn_no"]) if (body.details?.[k] !== undefined) details[k] = String(body.details[k] || "").trim().slice(0, 200) || null;
    if (body.details?.category) details.category = body.details.category === "medicine" ? "medicine" : String(body.details.category).slice(0, 40);
    if (body.details?.gst_rate !== undefined) {
      const g = Number(body.details.gst_rate);
      details.gst_rate = Number.isFinite(g) && g >= 0 && g <= 28 ? g : null;
    }
    const gaps = identityGaps(details);
    if (gaps.length) throw new JobError(`Add the ${gaps.join(" and ")} first, or mark it as not a medicine`);
    Object.assign(set, { decision: "new", status: "new", product_id: null, matched_name: null, details, reason: "New, details added by hand" });
  } else if (body.action === "skip") {
    Object.assign(set, { decision: "skip", status: "skip", product_id: null, reason: "Left out" });
  } else throw new JobError("Unknown choice");
  await col.updateOne({ _id: p._id }, { $set: set });
  await setJob(db, job, { counts: await countJob(db, job) });
  const { _id, ...updated } = await col.findOne({ _id: p._id });
  return updated;
}

// The same choice for every product still waiting: "new" adds them all (ones the
// file and the medicine database couldn't complete are marked for finishing in
// the catalog), "skip" leaves them all out.
async function decideAll(db, pharmacyId, jobId, action, { includeClose = false } = {}) {
  const job = await getJob(db, pharmacyId, jobId);
  if (job.status !== "ready") throw new JobError("This import can't be changed now");
  if (!["new", "skip"].includes(action)) throw new JobError("Unknown choice");
  const col = db.collection("migration_products");
  const open = { job_id: job.id, decision: null };
  if (action === "skip") {
    await col.updateMany(open, { $set: { decision: "skip", status: "skip", product_id: null, reason: "Left out", decided_by: true, decided_at: now() } });
  } else {
    // Products with a close name in the catalog need a person to pick, unless asked to add those too
    await col.updateMany({ ...open, status: { $in: includeClose ? ["new", "needs_details", "check"] : ["new", "needs_details"] } }, [
      {
        $set: {
          decision: "new",
          catalog_incomplete: { $gt: [{ $size: { $filter: { input: [{ $ifNull: ["$details.manufacturer", ""] }, { $ifNull: ["$details.salt_composition", ""] }], cond: { $eq: ["$$this", ""] } } } }, 0] },
          status: "new",
          reason: { $cond: [{ $eq: ["$status", "new"] }, "$reason", "Added as new; finish any missing manufacturer or salt in the catalog"] },
          decided_by: true,
          decided_at: now(),
        },
      },
    ]);
  }
  await setJob(db, job, { counts: await countJob(db, job) });
}

// ---- 3. Summary --------------------------------------------------------------------------------

async function countJob(db, job) {
  const rows = await db.collection("migration_rows").aggregate([
    { $match: { job_id: job.id } },
    { $group: { _id: { status: "$status", skip: "$skip", result: "$result" }, n: { $sum: 1 } } },
  ]).toArray();
  const counts = { rows: {}, skipped: {}, results: {}, products: {} };
  for (const r of rows) {
    counts.rows[r._id.status] = (counts.rows[r._id.status] || 0) + r.n;
    if (r._id.skip) counts.skipped[r._id.skip] = (counts.skipped[r._id.skip] || 0) + r.n;
    if (r._id.result) counts.results[r._id.result] = (counts.results[r._id.result] || 0) + r.n;
  }
  if (usesProducts(job.entity)) {
    const prods = await db.collection("migration_products").aggregate([{ $match: { job_id: job.id } }, { $group: { _id: "$status", n: { $sum: 1 }, rows: { $sum: "$row_count" } } }]).toArray();
    for (const p of prods) counts.products[p._id] = { products: p.n, rows: p.rows };
  }
  const missing = await db.collection("migration_rows").aggregate([
    { $match: { job_id: job.id, status: { $ne: "ignored" } } },
    { $project: { f: { $setUnion: [{ $ifNull: ["$missing", []] }, { $ifNull: ["$bad", []] }] } } },
    { $unwind: "$f" },
    { $group: { _id: "$f", n: { $sum: 1 } } },
  ]).toArray();
  counts.missing = Object.fromEntries(missing.map((m) => [m._id, m.n]));
  counts.attention = await db.collection("migration_rows").countDocuments({ job_id: job.id, $or: [{ status: { $in: ["error", "incomplete"] } }, { "missing.0": { $exists: true } }] });
  if (BILLS.includes(job.entity)) {
    const party = job.entity === "sales" ? "$data.customer_name" : "$data.supplier_name";
    const left = await db.collection("migration_products").distinct("key", { job_id: job.id, decision: "skip" });
    const [t] = await db.collection("migration_rows").aggregate([
      { $match: { job_id: job.id, status: { $in: importable(job) }, product_key: { $nin: left }, result: { $nin: ["duplicate", "product_skipped"] } } },
      {
        $group: {
          _id: null,
          bills: { $addToSet: { s: party, b: "$data.invoice_no", d: "$data.purchase_date" } },
          suppliers: { $addToSet: party },
          net: { $sum: "$data.net" },
          gross: { $sum: { $ifNull: ["$data.gross", { $multiply: ["$data.net", { $add: [1, { $divide: [{ $ifNull: ["$data.gst_rate", 0] }, 100] }] }] }] } },
          discount: { $sum: { $ifNull: ["$data.discount_amount", 0] } },
          units: { $sum: "$data.units" },
          lines: { $sum: 1 },
          products: { $addToSet: "$product_key" },
          undated: { $sum: { $cond: ["$data.date_from_file", 0, 1] } },
        },
      },
    ]).toArray();
    const named = [...new Set((t?.suppliers || []).filter((n) => n && !/^(walk[- ]?in|unknown supplier)$/i.test(n)).map((n) => normalizeText(n)))];
    counts.purchases = {
      bills: t?.bills.length || 0,
      suppliers: t?.suppliers.length || 0,
      ...(job.entity === "sales" ? { customers: named.length, walk_in_bills: (t?.bills || []).filter((b) => /^walk[- ]?in$/i.test(b.s || "")).length } : {}),
      net: round2(t?.net || 0),
      gross: round2(t?.gross || 0),
      tax: round2((t?.gross || 0) - (t?.net || 0)),
      discount: round2(t?.discount || 0),
      units: t?.units || 0,
      lines: t?.lines || 0,
      products: t?.products.length || 0,
      undated_lines: t?.undated || 0,
    };
    // Returns, credit notes and write-offs listed in the file, which aren't imported
    let retLines = 0;
    let retAmount = 0;
    let retTax = 0;
    const cell = (r, k) => (job.mapping?.[k] === undefined ? 0 : Number(String(r.cells[job.mapping[k]] ?? "").replace(/,/g, "")) || 0);
    for await (const r of db.collection("migration_rows").find({ job_id: job.id, skip: "return" }, { projection: { cells: 1 } })) {
      retLines++;
      retAmount += cell(r, "amount");
      retTax += cell(r, "tax_amount");
    }
    counts.purchases.return_lines = retLines;
    counts.purchases.return_amount = round2(retAmount);
    counts.purchases.return_tax = round2(retTax);
  }
  if (job.entity === "stock") {
    // Totals of what will actually go in: rows of products left out don't count
    const left = await db.collection("migration_products").distinct("key", { job_id: job.id, decision: "skip" });
    const [t] = await db.collection("migration_rows").aggregate([
      { $match: { job_id: job.id, status: { $in: importable(job) }, product_key: { $nin: left }, result: { $nin: ["duplicate", "product_skipped"] } } },
      {
        $group: {
          _id: null,
          units: { $sum: "$data.units" },
          mrp_value: { $sum: { $multiply: ["$data.units", { $divide: [{ $ifNull: ["$data.mrp_pack", 0] }, "$data.units_per_pack"] }] } },
          cost_value: { $sum: { $multiply: ["$data.units", { $divide: [{ $ifNull: ["$data.rate_pack", 0] }, "$data.units_per_pack"] }] } },
        },
      },
    ]).toArray();
    counts.stock = { units: t?.units || 0, mrp_value: round2(t?.mrp_value || 0), cost_value: round2(t?.cost_value || 0) };
  }
  return counts;
}

// What still has to be decided before the import can be saved
async function blockers(db, job) {
  if (!usesProducts(job.entity)) return [];
  const open = await db.collection("migration_products").countDocuments({ job_id: job.id, decision: null });
  return open ? [`${open} product${open === 1 ? "" : "s"} still need a decision`] : [];
}

async function jobView(db, pharmacyId, jobId) {
  const job = await getJob(db, pharmacyId, jobId);
  const fields = ENTITIES[job.entity].fields.map(({ key, label, required }) => ({ key, label, required: !!required }));
  return {
    job: publicJob(job),
    fields,
    samples: await samples(db, job),
    guide: SOURCES[job.source]?.guides?.[job.entity] || null,
    blockers: job.status === "ready" ? await blockers(db, job) : [],
    stale: ["reading", "analysing", "checking", "committing", "undoing"].includes(job.status) && isStale(job, PREPARING.includes(job.status) ? 4 * 60 * 1000 : undefined),
  };
}

async function listRows(db, pharmacyId, jobId, { status, page = 1, limit = 50 }) {
  const job = await getJob(db, pharmacyId, jobId);
  const q = { job_id: job.id, status: { $ne: "ignored" } };
  if (status === "attention") q.$or = [{ status: { $in: ["error", "incomplete"] } }, { "missing.0": { $exists: true } }];
  else if (status && status.startsWith("missing:")) q.missing = status.slice(8);
  else if (status) q.status = String(status);
  const lim = Math.min(Math.max(+limit || 50, 1), 500);
  const [rows, total] = await Promise.all([
    db.collection("migration_rows").find(q, { projection: { _id: 0, job_id: 0, cells: 0, data: 0 } }).sort({ row_no: 1 }).skip((Math.max(+page || 1, 1) - 1) * lim).limit(lim).toArray(),
    db.collection("migration_rows").countDocuments(q),
  ]);
  return { rows, total };
}

async function listProducts(db, pharmacyId, jobId, { status, page = 1, limit = 50 }) {
  const job = await getJob(db, pharmacyId, jobId);
  const q = { job_id: job.id };
  if (status === "open") q.decision = null;
  else if (status) q.status = String(status);
  const lim = Math.min(Math.max(+limit || 50, 1), 200);
  const [products, total] = await Promise.all([
    db.collection("migration_products").find(q, { projection: { _id: 0, job_id: 0 } }).sort({ row_count: -1, key: 1 }).skip((Math.max(+page || 1, 1) - 1) * lim).limit(lim).toArray(),
    db.collection("migration_products").countDocuments(q),
  ]);
  return { products, total };
}

// Problem rows as CSV, for the pharmacy to fix in their old software or spreadsheet
async function problemsCsv(db, pharmacyId, jobId) {
  const job = await getJob(db, pharmacyId, jobId);
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [["Row", "Status", "Problem", ...job.headers].map(esc).join(",")];
  const cursor = db.collection("migration_rows").find({ job_id: job.id, $or: [{ status: { $in: ["error", "incomplete", "skipped"] } }, { result: { $in: ["duplicate", "product_skipped", "failed"] } }] }).sort({ row_no: 1 });
  const label = { return: "Return / credit note (negative quantity)", no_stock: "No stock", expired: "Expired", duplicate: "Already in DavaDesk", product_skipped: "Product left out", failed: "Couldn't save" };
  for await (const r of cursor) {
    const problem = r.errors?.length ? r.errors.join("; ") : r.gaps?.length ? `Incomplete: ${r.gaps.join("; ")}` : label[r.result] || label[r.skip] || r.status;
    lines.push([r.row_no, r.result || r.status, problem, ...r.cells.map((c) => (c instanceof Date ? c.toISOString().slice(0, 10) : c))].map(esc).join(","));
  }
  return lines.join("\r\n");
}

// ---- 4. Commit ---------------------------------------------------------------------------------

async function startCommit(db, pharmacyId, jobId, actor) {
  const job = await getJob(db, pharmacyId, jobId);
  const resumable = job.status === "failed_commit" || (job.status === "committing" && isStale(job));
  if (job.status !== "ready" && !resumable) throw new JobError(job.status === "committed" ? "This import is already saved" : "This import isn't ready to save");
  const blocking = await blockers(db, job);
  if (blocking.length) throw new JobError(blocking.join(". "));
  const claimed = await db.collection("migration_jobs").findOneAndUpdate(
    { id: job.id, status: job.status, updated_at: job.updated_at },
    { $set: { status: "committing", committed_by: actor, progress: { step: "saving", done: 0, total: (job.counts?.rows?.ok || 0) + (job.options?.import_incomplete === false ? 0 : job.counts?.rows?.incomplete || 0) }, error: null, updated_at: now(), heartbeat_at: now() } },
    { returnDocument: "after" }
  );
  if (!claimed) throw new JobError("This import is already being saved", 409);
  runInBackground(db, claimed, () => commit(db, claimed, actor));
  return publicJob(claimed);
}

// Claims a key; returns the record id already holding it, or null if this import may create it
async function claimKey(db, job, entity, key, docId, collection) {
  const keys = db.collection("import_keys");
  try {
    await keys.insertOne({ pharmacy_id: job.pharmacy_id, entity, key, doc_id: docId, collection, job_id: job.id, at: now() });
    return null;
  } catch (err) {
    if (err.code !== 11000) throw err;
    const held = await keys.findOne({ pharmacy_id: job.pharmacy_id, entity, key });
    const exists = held && (await db.collection(held.collection).countDocuments({ id: held.doc_id, pharmacy_id: job.pharmacy_id }, { limit: 1 }));
    if (exists) return held.doc_id;
    // The record it pointed to is gone (deleted, or an interrupted save): take the key over
    await keys.updateOne({ _id: held._id }, { $set: { doc_id: docId, collection, job_id: job.id, at: now() } });
    return null;
  }
}

const stamp = (job) => ({ import_job_id: job.id, import_source: job.source, created_at: now(), updated_at: now() });

const dosageForm = (name) => {
  const n = normalizeText(name);
  if (/\b(cap|caps|capsule)/.test(n)) return "capsule";
  if (/\b(syp|syr|syrup|susp|suspension|solution|liquid)\b/.test(n)) return "syrup";
  if (/\b(inj|injection|vial|amp)\b/.test(n)) return "injection";
  if (/\b(cream|gel|oint|ointment|lotion)\b/.test(n)) return "cream";
  if (/\b(drop|drops)\b/.test(n)) return "drops";
  return "tablet";
};

function productDoc(job, p) {
  const s = p.sample;
  const d = p.details || {};
  const gst = d.gst_rate === null || d.gst_rate === undefined ? 0 : +d.gst_rate;
  const form = dosageForm(s.product_name);
  return {
    id: uuidv4(),
    pharmacy_id: job.pharmacy_id,
    name: s.product_name,
    product_name: s.product_name,
    category: d.category || "medicine",
    dosage_form: form,
    manufacturer: d.manufacturer || "",
    salt_composition: d.salt_composition || "",
    pack_type: s.pack_type || "Strip",
    units_per_pack: s.units_per_pack,
    packaging_label: `${s.units_per_pack} ${form}`,
    package_details: `${s.units_per_pack} ${form}`,
    hsn_no: d.hsn_no || "",
    hsn_code: d.hsn_no || "",
    tax_rate: gst,
    cgst: gst / 2,
    sgst: gst / 2,
    mrp: s.mrp_pack || 0,
    unit_mrp: s.mrp_pack ? round2(s.mrp_pack / s.units_per_pack) : 0,
    trade_price: s.rate_pack || 0,
    purchase_price: s.rate_pack || 0,
    low_stock_threshold: 10,
    shortage_threshold: 10,
    rack_location: s.rack || "",
    barcode: s.barcode || null,
    schedule_h1: null,
    description: null,
    image_url: null,
    source: "catalog",
    is_custom_catalog: true,
    // Added by an import without manufacturer or salt: the catalog asks for them before it's bought again
    ...(p.catalog_incomplete ? { catalog_incomplete: true } : {}),
    ...stamp(job),
  };
}

async function commitProducts(db, job, tick) {
  const ids = new Map(); // product key -> product id
  // A product only incomplete rows name isn't added when those rows are left out
  const used = job.options?.import_incomplete === false ? new Set(await db.collection("migration_rows").distinct("product_key", { job_id: job.id, status: "ok" })) : null;
  const cursor = db.collection("migration_products").find({ job_id: job.id });
  for await (const p of cursor) {
    if (used && !used.has(p.key)) {
      await tick(0);
      continue;
    }
    if (p.decision === "use") ids.set(p.key, p.product_id);
    else if (p.decision === "new") {
      const doc = productDoc(job, p);
      const held = await claimKey(db, job, "products", p.key, doc.id, "products");
      if (held) ids.set(p.key, held);
      else {
        doc.product_id = doc.id;
        await db.collection("products").insertOne(doc);
        ids.set(p.key, doc.id);
        await db.collection("migration_products").updateOne({ _id: p._id }, { $set: { created_product_id: doc.id } });
      }
    }
    await tick(0);
  }
  return ids;
}

async function commitStock(db, job, productIds, tick) {
  // Rows naming the same product, batch and expiry become one stock record
  const merged = new Map();
  for await (const r of db.collection("migration_rows").find({ job_id: job.id, status: { $in: importable(job) } }).sort({ row_no: 1 })) {
    const d = r.data;
    const productId = productIds.get(d.product_key);
    if (!productId) {
      await db.collection("migration_rows").updateOne({ _id: r._id }, { $set: { result: "product_skipped" } });
      await tick(1);
      continue;
    }
    const key = `${d.product_key}|${d.batch_no}|${d.expiry_date}`;
    const m = merged.get(key);
    if (m) {
      m.units += d.units;
      m.extra.push(r._id);
    } else merged.set(key, { row: r, productId, units: d.units, extra: [] });
  }

  const products = new Map();
  for (const [key, m] of merged) {
    const d = m.row.data;
    let product = products.get(m.productId);
    if (!product) {
      product = await db.collection("products").findOne({ id: m.productId, pharmacy_id: job.pharmacy_id }, { projection: { _id: 0, id: 1, name: 1, manufacturer: 1, salt_composition: 1, units_per_pack: 1, cgst: 1, sgst: 1, hsn_no: 1 } });
      products.set(m.productId, product);
    }
    const rows = [m.row._id, ...m.extra];
    const already = await db.collection("inventory").findOne(
      // (a batch this import just added, with another expiry, is a separate record, not a duplicate)
      { pharmacy_id: job.pharmacy_id, product_id: m.productId, batch_no: looseNameRegex(d.batch_no), import_job_id: { $ne: job.id } },
      { projection: { _id: 0, id: 1 } }
    );
    const id = uuidv4();
    const held = already ? already.id : await claimKey(db, job, "stock", key, id, "inventory");
    if (held) {
      await db.collection("migration_rows").updateMany({ _id: { $in: rows } }, { $set: { result: "duplicate", result_id: held } });
      await tick(rows.length);
      continue;
    }
    const units = m.units;
    const upp = d.units_per_pack || product?.units_per_pack || 1;
    const gst = d.gst_rate === null ? (+product?.cgst || 0) + (+product?.sgst || 0) : d.gst_rate;
    await db.collection("inventory").insertOne({
      id,
      pharmacy_id: job.pharmacy_id,
      product_id: m.productId,
      product_name: product?.name || d.product_name,
      batch_no: d.batch_no,
      hsn_no: d.hsn_no || product?.hsn_no || null,
      expiry_date: d.expiry_date,
      manufacturer: product?.manufacturer || d.manufacturer || null,
      salt_composition: product?.salt_composition || d.salt_composition || null,
      pack_type: d.pack_type || "Strip",
      quantity: units,
      available_quantity: units,
      pack_quantity: round2(units / upp),
      scheme: null,
      units_per_pack: upp,
      // Landing cost per unit with GST, as purchases store it (the file's rate is before GST)
      purchase_price: d.rate_pack ? Math.round(((d.rate_pack * (1 + gst / 100)) / upp) * 10000) / 10000 : null,
      mrp: d.mrp_pack ? round2(d.mrp_pack / upp) : null,
      pack_price: d.rate_pack || null,
      mrp_pack: d.mrp_pack || null,
      cgst: gst / 2,
      sgst: gst / 2,
      discount: 0,
      margin_percent: null,
      purchase_id: null,
      supplier_id: null,
      shortage_threshold: null,
      rack_location: d.rack || null,
      ...stamp(job),
    });
    await db.collection("migration_rows").updateOne({ _id: m.row._id }, { $set: { result: "created", result_id: id } });
    if (m.extra.length) await db.collection("migration_rows").updateMany({ _id: { $in: m.extra } }, { $set: { result: "merged", result_id: id } });
    await tick(rows.length);
  }
}

async function commitParties(db, job, tick) {
  const coll = job.entity; // suppliers | customers
  const phoneField = coll === "suppliers" ? "contact" : "mobile";
  for await (const r of db.collection("migration_rows").find({ job_id: job.id, status: { $in: importable(job) } }).sort({ row_no: 1 })) {
    const d = r.data;
    const phone = d[phoneField] && /^\d{10}$/.test(d[phoneField]) ? d[phoneField] : null;
    const key = d.gst_no ? `gst|${d.gst_no}` : phone ? `mob|${phone}` : `name|${normalizeText(d.name)}`;
    const or = [];
    if (d.gst_no) or.push({ gst_no: d.gst_no });
    if (phone) or.push({ [phoneField]: { $regex: `${phone}$` } });
    if (!d.gst_no && !phone) or.push({ name: looseNameRegex(d.name) });
    const existing = await db.collection(coll).findOne({ pharmacy_id: job.pharmacy_id, $or: or }, { projection: { _id: 0, id: 1 } });
    const id = uuidv4();
    const held = existing ? existing.id : await claimKey(db, job, coll, key, id, coll);
    if (held) {
      await db.collection("migration_rows").updateOne({ _id: r._id }, { $set: { result: "duplicate", result_id: held } });
      await tick(1);
      continue;
    }
    const doc =
      coll === "suppliers"
        ? { id, pharmacy_id: job.pharmacy_id, name: d.name, contact: d.contact || null, email: d.email || null, address: d.address || null, gst_no: d.gst_no || null, notes: d.dl_no ? `DL No: ${d.dl_no}` : null, default_margin_percent: null, ...stamp(job) }
        : { id, pharmacy_id: job.pharmacy_id, name: d.name, mobile: d.mobile || null, email: d.email || null, address: d.address || null, total_debt: 0, total_advance: 0, ...stamp(job) };
    await db.collection(coll).insertOne(doc);
    await db.collection("migration_rows").updateOne({ _id: r._id }, { $set: { result: "created", result_id: id } });
    await tick(1);
  }
}

// Supplier for a name: the pharmacy's own (same name, any spacing or case), else a new one
async function supplierFor(db, job, name, cache, gst = null) {
  const k = normalizeText(name);
  if (cache.has(k)) return cache.get(k);
  const existing =
    (gst && (await db.collection("suppliers").findOne({ pharmacy_id: job.pharmacy_id, gst_no: gst }, { projection: { _id: 0, id: 1, name: 1 } }))) ||
    (await db.collection("suppliers").findOne({ pharmacy_id: job.pharmacy_id, name: looseNameRegex(name) }, { projection: { _id: 0, id: 1, name: 1 } }));
  let s = existing;
  if (!s) {
    const id = uuidv4();
    const held = await claimKey(db, job, "suppliers", `name|${k}`, id, "suppliers");
    if (held) s = await db.collection("suppliers").findOne({ id: held, pharmacy_id: job.pharmacy_id }, { projection: { _id: 0, id: 1, name: 1 } });
    else {
      s = { id, name };
      await db.collection("suppliers").insertOne({ id, pharmacy_id: job.pharmacy_id, name, contact: null, email: null, address: null, gst_no: gst || null, notes: null, default_margin_percent: null, ...stamp(job) });
    }
  }
  cache.set(k, s);
  return s;
}

// Past bills as purchase records, marked paid because the report doesn't say what
// is still owed. Unless switched off, their quantities are added to stock.
async function commitPurchases(db, job, productIds, tick) {
  const addStock = job.options?.add_to_stock !== false;
  const stock = new Map(); // product|batch|expiry -> units bought across all bills
  const bills = new Map();
  for await (const r of db.collection("migration_rows").find({ job_id: job.id, status: { $in: importable(job) } }).sort({ row_no: 1 })) {
    const d = r.data;
    if (!productIds.get(d.product_key)) {
      await db.collection("migration_rows").updateOne({ _id: r._id }, { $set: { result: "product_skipped" } });
      await tick(1);
      continue;
    }
    const k = `${normalizeText(d.supplier_name)}|${d.invoice_no || "-"}|${d.purchase_date}`;
    if (!bills.has(k)) bills.set(k, []);
    bills.get(k).push(r);
  }

  const suppliers = new Map();
  const products = new Map();
  for (const [k, rows] of bills) {
    const first = rows[0].data;
    const supplier = await supplierFor(db, job, first.supplier_name, suppliers, rows.map((r) => r.data.supplier_gst).find(Boolean) || null);
    const ids = rows.map((r) => r._id);
    const id = uuidv4();
    const already = first.invoice_no
      ? await db.collection("purchases").findOne({ pharmacy_id: job.pharmacy_id, supplier_id: supplier.id, invoice_no: looseNameRegex(first.invoice_no), purchase_date: first.purchase_date }, { projection: { _id: 0, id: 1 } })
      : null;
    const held = already ? already.id : await claimKey(db, job, "purchases", k, id, "purchases");
    if (held) {
      await db.collection("migration_rows").updateMany({ _id: { $in: ids } }, { $set: { result: "duplicate", result_id: held } });
      await tick(ids.length);
      continue;
    }
    let total = 0;
    const items = [];
    for (const r of rows) {
      const d = r.data;
      const productId = productIds.get(d.product_key);
      let product = products.get(productId);
      if (!product) {
        product = await db.collection("products").findOne({ id: productId, pharmacy_id: job.pharmacy_id }, { projection: { _id: 0, id: 1, name: 1, manufacturer: 1, salt_composition: 1, hsn_no: 1 } });
        products.set(productId, product);
      }
      const gst = d.gst_rate === null ? 0 : d.gst_rate;
      // The file's own line total (amount + its GST amount), to the paisa
      const itemTotal = d.gross ?? d.net * (1 + gst / 100);
      total += itemTotal;
      // Landing cost per unit, GST included and free units spread in: the same as a
      // purchase entered in DavaDesk, so a sale's profit (its amount with GST, less this) comes out right
      const perUnit = d.units ? Math.round((itemTotal / d.units) * 10000) / 10000 : 0;
      const mrpUnit = d.mrp_pack ? round2(d.mrp_pack / d.units_per_pack) : null;
      items.push({
        product_id: productId,
        product_name: product?.name || d.product_name,
        batch_no: d.batch_no,
        expiry_date: d.expiry_date,
        manufacturer: product?.manufacturer || d.manufacturer || null,
        salt_composition: product?.salt_composition || null,
        pack_type: d.pack_type || "Strip",
        quantity: d.units,
        pack_quantity: d.pack_qty,
        scheme: d.free_packs || 0,
        units_per_pack: d.units_per_pack,
        total_units: d.units,
        purchase_price: perUnit,
        pack_price: d.rate_pack || 0,
        price_per_unit: perUnit,
        cost_per_unit: perUnit,
        mrp: mrpUnit,
        mrp_per_unit: mrpUnit,
        mrp_pack: d.mrp_pack || null,
        hsn_no: d.hsn_no || product?.hsn_no || null,
        item_total: round2(itemTotal),
        cgst: gst / 2,
        sgst: gst / 2,
        discount: d.discount,
        discount_amount: d.discount_amount || 0,
        taxable_amount: round2(d.net),
        tax_amount: round2((d.gross ?? d.net) - d.net),
        scheme_discount: 0,
        scheme_discount_type: "percent",
        scheme_discount_amount: 0,
        margin_percent: null,
        shortage_threshold: null,
      });
    }
    total = round2(total);
    await db.collection("purchases").insertOne({
      id,
      pharmacy_id: job.pharmacy_id,
      supplier_id: supplier.id,
      supplier_name: supplier.name,
      invoice_no: first.invoice_no,
      purchase_date: first.purchase_date,
      items,
      total_amount: total,
      payment_status: "Paid",
      amount_paid: total,
      payments: [{ id: uuidv4(), amount: total, date: first.purchase_date, notes: "Imported as paid: the old software's report doesn't say what is still owed" }],
      payment_mode: null,
      created_by: "import",
      notes: `Imported from ${SOURCES[job.source].label} (${job.file_name})${first.date_from_file ? "" : `. The report had no bill date; dated ${first.purchase_date} at import`}`,
      imported: true,
      stock_added: addStock,
      date_from_file: !!first.date_from_file,
      ...stamp(job),
    });
    await db.collection("migration_rows").updateMany({ _id: { $in: ids } }, { $set: { result: "created", result_id: id } });
    if (addStock) {
      for (const it of items) {
        const k = `${it.product_id}|${it.batch_no}|${it.expiry_date || ""}`;
        const st = stock.get(k);
        if (st) st.units += it.quantity;
        else stock.set(k, { item: it, units: it.quantity, purchase_id: id, supplier_id: supplier.id });
      }
    }
    await tick(ids.length);
  }
  if (addStock) await addPurchasedStock(db, job, stock);
}

// The bought quantities as stock batches: an existing batch of the same product is
// topped up (recorded in import_changes so undo takes exactly that back), else a new one is made
async function addPurchasedStock(db, job, stock) {
  for (const { item: it, units, purchase_id, supplier_id } of stock.values()) {
    if (!(units > 0)) continue;
    const existing = await db.collection("inventory").findOne(
      { pharmacy_id: job.pharmacy_id, product_id: it.product_id, batch_no: looseNameRegex(it.batch_no) },
      { projection: { _id: 0, id: 1, import_job_id: 1 } }
    );
    if (existing) {
      await db.collection("inventory").updateOne({ id: existing.id, pharmacy_id: job.pharmacy_id }, { $inc: { quantity: units, available_quantity: units }, $set: { updated_at: now() } });
      await db.collection("import_changes").insertOne({ job_id: job.id, pharmacy_id: job.pharmacy_id, collection: "inventory", doc_id: existing.id, inc: { quantity: units, available_quantity: units }, at: now() });
      continue;
    }
    const upp = it.units_per_pack || 1;
    await db.collection("inventory").insertOne({
      id: uuidv4(),
      pharmacy_id: job.pharmacy_id,
      product_id: it.product_id,
      product_name: it.product_name,
      batch_no: it.batch_no,
      hsn_no: it.hsn_no || null,
      expiry_date: it.expiry_date,
      manufacturer: it.manufacturer,
      salt_composition: it.salt_composition,
      pack_type: it.pack_type,
      quantity: units,
      available_quantity: units,
      pack_quantity: round2(units / upp),
      scheme: null,
      units_per_pack: upp,
      purchase_price: it.purchase_price,
      mrp: it.mrp,
      pack_price: it.pack_price,
      mrp_pack: it.mrp_pack,
      cgst: it.cgst,
      sgst: it.sgst,
      discount: it.discount,
      margin_percent: null,
      purchase_id,
      supplier_id,
      shortage_threshold: null,
      ...stamp(job),
    });
  }
}

// The customer a past bill was made out to: the pharmacy's own (same mobile, or
// same name with no other mobile), else a new one. Walk-in sales have none.
const WALK_IN = /^(walk[- ]?in|cash|counter|na|n\/a)$/i;
async function customerFor(db, job, name, mobileNo, cache) {
  if (!name || WALK_IN.test(name.trim())) return null;
  const k = `${normalizeText(name)}|${mobileNo || ""}`;
  if (cache.has(k)) return cache.get(k);
  const P = job.pharmacy_id;
  const proj = { projection: { _id: 0, id: 1, name: 1 } };
  let c =
    (mobileNo && (await db.collection("customers").findOne({ pharmacy_id: P, mobile: { $regex: `${mobileNo}$` } }, proj))) ||
    (await db.collection("customers").findOne({ pharmacy_id: P, name: looseNameRegex(name), ...(mobileNo ? { $or: [{ mobile: null }, { mobile: "" }, { mobile: { $exists: false } }] } : {}) }, proj));
  if (!c) {
    const id = uuidv4();
    const held = await claimKey(db, job, "customers", mobileNo ? `mob|${mobileNo}` : `name|${normalizeText(name)}`, id, "customers");
    if (held) c = await db.collection("customers").findOne({ id: held, pharmacy_id: P }, proj);
    if (!c) {
      c = { id, name };
      await db.collection("customers").insertOne({ id, pharmacy_id: P, name: name.slice(0, 120), mobile: mobileNo || null, email: null, address: null, total_debt: 0, total_advance: 0, ...stamp(job) });
    }
  }
  cache.set(k, c);
  return c;
}

// Past sales as bills, marked paid. Unless switched off, each line takes its units
// out of the matching batch (recorded in import_changes, so undo puts them back).
async function commitSales(db, job, productIds, tick) {
  const deduct = job.options?.deduct_stock !== false;
  const bills = new Map();
  for await (const r of db.collection("migration_rows").find({ job_id: job.id, status: { $in: importable(job) } }).sort({ row_no: 1 })) {
    const d = r.data;
    if (!productIds.get(d.product_key)) {
      await db.collection("migration_rows").updateOne({ _id: r._id }, { $set: { result: "product_skipped" } });
      await tick(1);
      continue;
    }
    const k = `${d.invoice_no || "-"}|${d.purchase_date}|${normalizeText(d.customer_name)}`;
    if (!bills.has(k)) bills.set(k, []);
    bills.get(k).push(r);
  }
  const productsById = new Map();
  const customers = new Map();
  for (const [k, rows] of bills) {
    const first = rows[0].data;
    const customer = await customerFor(db, job, first.customer_name, first.customer_mobile, customers);
    const ids = rows.map((r) => r._id);
    const id = uuidv4();
    const billNo = first.invoice_no || `IMP-${first.purchase_date.replace(/-/g, "")}-${k.slice(-6).replace(/\W/g, "")}`;
    const already = await db.collection("bills").findOne({ pharmacy_id: job.pharmacy_id, bill_no: billNo, billing_date: first.purchase_date }, { projection: { _id: 0, id: 1 } });
    const held = already ? already.id : await claimKey(db, job, "sales", k, id, "bills");
    if (held) {
      await db.collection("migration_rows").updateMany({ _id: { $in: ids } }, { $set: { result: "duplicate", result_id: held } });
      await tick(ids.length);
      continue;
    }
    let total = 0;
    let cost = 0;
    let fromStock = 0;
    let unstocked = 0;
    const items = [];
    for (const r of rows) {
      const d = r.data;
      const productId = productIds.get(d.product_key);
      let product = productsById.get(productId);
      if (!product) {
        product = await db.collection("products").findOne({ id: productId, pharmacy_id: job.pharmacy_id }, { projection: { _id: 0, id: 1, name: 1, hsn_no: 1 } });
        productsById.set(productId, product);
      }
      const batchQuery = { pharmacy_id: job.pharmacy_id, product_id: productId, ...(d.batch_no && d.batch_no !== "NA" ? { batch_no: looseNameRegex(d.batch_no) } : {}) };
      const inv = deduct ? await db.collection("inventory").findOne({ ...batchQuery, available_quantity: { $gt: 0 } }, { sort: { expiry_date: 1 }, projection: { _id: 0, id: 1, available_quantity: 1, purchase_price: 1 } }) : null;
      const take = inv ? Math.min(d.units, inv.available_quantity) : 0;
      if (take > 0) {
        await db.collection("inventory").updateOne({ id: inv.id, pharmacy_id: job.pharmacy_id }, { $inc: { available_quantity: -take }, $set: { updated_at: now() } });
        await db.collection("import_changes").insertOne({ job_id: job.id, pharmacy_id: job.pharmacy_id, collection: "inventory", doc_id: inv.id, inc: { available_quantity: -take }, at: now() });
      }
      fromStock += take;
      unstocked += d.units - take;
      const gst = d.gst_rate || 0;
      const upp = d.units_per_pack || 1;
      const unitPrice = d.rate_pack ? Math.round((d.rate_pack / upp) * 10000) / 10000 : 0;
      // Cost for profit: the batch sold from, else the product's latest cost on another batch
      // (a sale with no stock left still cost the pharmacy something)
      let buy = inv?.purchase_price || 0;
      if (!buy) {
        const other = await db.collection("inventory").findOne({ pharmacy_id: job.pharmacy_id, product_id: productId, purchase_price: { $gt: 0 } }, { sort: { created_at: -1 }, projection: { _id: 0, purchase_price: 1 } });
        buy = other?.purchase_price || 0;
      }
      const itemTotal = round2(d.gross);
      total += itemTotal;
      cost += buy * d.units;
      items.push({
        inventory_id: inv?.id || null,
        product_id: productId,
        product_name: product?.name || d.product_name,
        batch_no: d.batch_no === "NA" ? null : d.batch_no,
        hsn_no: d.hsn_no || product?.hsn_no || null,
        expiry_date: d.expiry_date,
        quantity: d.units,
        units_per_pack: upp,
        unit_price: unitPrice,
        purchase_price: buy,
        discount_percent: d.discount || 0,
        line_discount: round2(Math.max(0, d.units * unitPrice - itemTotal)),
        taxable_amount: round2(d.net),
        tax_amount: round2(d.gross - d.net),
        item_total: itemTotal,
        profit: round2(itemTotal - buy * d.units),
        is_manual: !inv,
        stock_deducted: take,
        cgst: gst / 2,
        sgst: gst / 2,
        delivery_status: "Delivered",
      });
    }
    total = round2(total);
    await db.collection("bills").insertOne({
      id,
      bill_no: billNo,
      pharmacy_id: job.pharmacy_id,
      customer_id: customer?.id || null,
      customer_name: customer?.name || first.customer_name || "Walk-in",
      customer_mobile: first.customer_mobile || null,
      customer_email: null,
      billing_date: first.purchase_date,
      items,
      subtotal: total,
      discount_percent: 0,
      discount_amount: 0,
      round_off: 0,
      grand_total: total,
      total_amount: total,
      total_cost: round2(cost),
      profit: round2(total - cost),
      inventory_billed_qty: fromStock,
      negative_billed_qty: unstocked,
      is_paid: true,
      is_advance_paid: false,
      advance_amount: 0,
      is_credit: false,
      credit_amount: 0,
      total_paid: total,
      payments: [{ amount: total, payment_mode: "Cash", paid_at: first.purchase_date, note: "Imported as paid: the old software's report doesn't say how it was paid" }],
      delivery_status: "Delivered",
      due_date: null,
      payment_date: first.purchase_date,
      payment_mode: null,
      notes: `Imported from ${SOURCES[job.source].label} (${job.file_name})`,
      doctor: null,
      has_schedule_h1: false,
      schedule_h1_items: [],
      prescription: null,
      pdf_url: null,
      created_by: "import",
      imported: true,
      stock_deducted: deduct,
      ...stamp(job),
    });
    await db.collection("migration_rows").updateMany({ _id: { $in: ids } }, { $set: { result: "created", result_id: id } });
    await tick(ids.length);
  }
}

async function commit(db, job, actor) {
  let done = 0;
  let last = 0;
  const total = job.counts?.rows?.ok || 0;
  const tick = async (n) => {
    done += n;
    if (Date.now() - last > 1500) {
      last = Date.now();
      await setJob(db, job, { progress: { step: "saving", done, total } });
    }
  };
  if (usesProducts(job.entity)) {
    const ids = await commitProducts(db, job, tick);
    if (job.entity === "stock") await commitStock(db, job, ids, tick);
    else if (job.entity === "purchases") await commitPurchases(db, job, ids, tick);
    else if (job.entity === "sales") await commitSales(db, job, ids, tick);
    else {
      // A product list has no stock: each row is done once its product is
      for await (const r of db.collection("migration_rows").find({ job_id: job.id, status: { $in: importable(job) } })) {
        const id = ids.get(r.data.product_key);
        await db.collection("migration_rows").updateOne({ _id: r._id }, { $set: id ? { result: "created", result_id: id } : { result: "product_skipped" } });
      }
    }
  } else await commitParties(db, job, tick);

  const counts = await countJob(db, job);
  await setJob(db, job, { status: "committed", progress: null, counts, committed_at: now() });
  const who = actor?.type === "admin" ? `DavaDesk team (${actor.email})` : actor?.name || "Admin";
  const made = counts.results.created || 0;
  await logActivity(db, job.pharmacy_id, actor?.id || "davadesk-import", who, "CREATE", "IMPORT", job.id, `Imported ${made} ${ENTITIES[job.entity].label.toLowerCase()} from ${SOURCES[job.source].label} (${job.file_name})`, "/settings");
}

// ---- 5. Undo -----------------------------------------------------------------------------------

// What undoing this import would do: everything it made goes, except records the
// pharmacy has used since (stock it sold from, products and parties on later bills),
// and stock it topped up is taken back by exactly what was added.
async function undoPlan(db, job) {
  const P = job.pharmacy_id;
  const mine = { pharmacy_id: P, import_job_id: job.id };
  const idsOf = (coll, extra = {}) => db.collection(coll).find({ ...mine, ...extra }, { projection: { _id: 0, id: 1 } }).toArray().then((d) => d.map((x) => x.id));
  const usedBy = async (coll, field, ids, not = {}) => {
    const used = new Set();
    for (let i = 0; i < ids.length; i += CHUNK) {
      (await db.collection(coll).distinct(field, { pharmacy_id: P, [field]: { $in: ids.slice(i, i + CHUNK) }, ...not })).forEach((x) => used.add(String(x)));
    }
    return used;
  };
  const notMine = { import_job_id: { $ne: job.id } };
  const plan = { remove: {}, keep: {}, reverse: [], kept_reasons: [] };

  plan.remove.purchases = await idsOf("purchases");
  plan.remove.bills = await idsOf("bills");

  const stock = await db.collection("inventory").find(mine, { projection: { _id: 0, id: 1, product_name: 1, batch_no: 1, quantity: 1, available_quantity: 1 } }).toArray();
  const billed = await usedBy("bills", "items.inventory_id", stock.map((x) => x.id), notMine);
  const sold = stock.filter((x) => x.available_quantity < x.quantity || billed.has(x.id));
  plan.remove.inventory = stock.filter((x) => !sold.includes(x)).map((x) => x.id);
  plan.keep.inventory = sold.map((x) => x.id);
  for (const x of sold.slice(0, 20)) plan.kept_reasons.push(`${x.product_name} batch ${x.batch_no}: ${x.quantity - x.available_quantity} units sold since the import`);

  const changes = await db.collection("import_changes").find({ job_id: job.id }).toArray();
  for (const ch of changes) {
    const doc = await db.collection(ch.collection).findOne({ id: ch.doc_id, pharmacy_id: P }, { projection: { _id: 0, id: 1, available_quantity: 1, product_name: 1, batch_no: 1 } });
    if (!doc) continue;
    // Units a sale took out go back in full; units a purchase added come back out only as far as they're unsold
    if (ch.inc.available_quantity < 0) {
      plan.reverse.push({ change_id: ch._id, collection: ch.collection, doc_id: ch.doc_id, quantity: ch.inc.quantity || 0, available_quantity: ch.inc.available_quantity });
      continue;
    }
    const back = Math.min(ch.inc.available_quantity, Math.max(0, doc.available_quantity || 0));
    plan.reverse.push({ change_id: ch._id, collection: ch.collection, doc_id: ch.doc_id, quantity: back, available_quantity: back });
    if (back < ch.inc.available_quantity) plan.kept_reasons.push(`${doc.product_name} batch ${doc.batch_no}: ${ch.inc.available_quantity - back} of the units added were sold since`);
  }

  const products = await idsOf("products");
  const stockOf = await db.collection("inventory").find({ pharmacy_id: P, product_id: { $in: products }, id: { $nin: plan.remove.inventory } }, { projection: { _id: 0, id: 1, product_id: 1 } }).toArray();
  const withStock = new Set(stockOf.map((x) => x.product_id));
  const inBills = await usedBy("bills", "items.product_id", products, notMine);
  const inPurchases = await usedBy("purchases", "items.product_id", products, notMine);
  plan.remove.products = products.filter((id) => !withStock.has(id) && !inBills.has(id) && !inPurchases.has(id));
  plan.keep.products = products.filter((id) => !plan.remove.products.includes(id));

  for (const [coll, field, by] of [["suppliers", "supplier_id", "purchases"], ["customers", "customer_id", "bills"]]) {
    const ids = await idsOf(coll);
    const used = await usedBy(by, field, ids, notMine);
    plan.remove[coll] = ids.filter((id) => !used.has(id));
    plan.keep[coll] = ids.filter((id) => used.has(id));
  }
  return plan;
}

const planSummary = (plan) => ({
  remove: Object.fromEntries(Object.entries(plan.remove).map(([k, v]) => [k, v.length])),
  keep: Object.fromEntries(Object.entries(plan.keep).map(([k, v]) => [k, v.length])),
  stock_taken_back: plan.reverse.length,
  kept_reasons: plan.kept_reasons,
});

async function undoPreview(db, pharmacyId, jobId) {
  const job = await getJob(db, pharmacyId, jobId);
  if (!["committed", "failed_commit", "partly_undone"].includes(job.status)) throw new JobError("Only a saved import can be undone");
  return planSummary(await undoPlan(db, job));
}

async function undo(db, pharmacyId, jobId, actor) {
  const job = await getJob(db, pharmacyId, jobId);
  if (!["committed", "failed_commit", "partly_undone"].includes(job.status)) throw new JobError("Only a saved import can be undone");
  const claimed = await db.collection("migration_jobs").findOneAndUpdate({ id: job.id, status: job.status }, { $set: { status: "undoing", updated_at: now(), heartbeat_at: now() } });
  if (!claimed) throw new JobError("This import is already being undone", 409);

  try {
    const P = job.pharmacy_id;
    const plan = await undoPlan(db, job);
    // Purchases first, then stock, products and parties, so nothing points at a removed record
    for (const coll of ["bills", "purchases", "inventory", "products", "suppliers", "customers"]) {
      const ids = plan.remove[coll] || [];
      for (let i = 0; i < ids.length; i += CHUNK) await db.collection(coll).deleteMany({ pharmacy_id: P, import_job_id: job.id, id: { $in: ids.slice(i, i + CHUNK) } });
    }
    for (const r of plan.reverse) {
      if (r.available_quantity !== 0) {
        await db.collection(r.collection).updateOne({ id: r.doc_id, pharmacy_id: P }, { $inc: { quantity: -r.quantity, available_quantity: -r.available_quantity }, $set: { updated_at: now() } });
      }
      await db.collection("import_changes").deleteOne({ _id: r.change_id });
    }
    const left = new Set();
    for (const coll of ["inventory", "products", "suppliers", "customers", "purchases", "bills"]) {
      (await db.collection(coll).find({ pharmacy_id: P, import_job_id: job.id }, { projection: { _id: 0, id: 1 } }).toArray()).forEach((d) => left.add(d.id));
    }
    // Keys of removed records go, so the same data can be imported again
    await db.collection("import_keys").deleteMany({ job_id: job.id, doc_id: { $nin: [...left] } });

    const summary = planSummary(plan);
    const keptTotal = Object.values(summary.keep).reduce((a, b) => a + b, 0);
    await setJob(db, job, { status: keptTotal ? "partly_undone" : "undone", undo: { at: now(), by: actor, removed: summary.remove, kept: summary.keep, stock_taken_back: summary.stock_taken_back, kept_reasons: summary.kept_reasons } });
    const who = actor?.type === "admin" ? `DavaDesk team (${actor.email})` : actor?.name || "Admin";
    await logActivity(db, P, actor?.id || "davadesk-import", who, "DELETE", "IMPORT", job.id, `Undid import of ${job.file_name}${keptTotal ? ` (${keptTotal} records kept because they're in use)` : ""}`, "/settings");
    return { removed: summary.remove, kept: summary.keep, stock_taken_back: summary.stock_taken_back };
  } catch (err) {
    await setJob(db, job, { status: job.status, error: `Undo stopped: ${err.message}` });
    throw err;
  }
}

// ---- 6. Report ------------------------------------------------------------------------------

const FILE_FORMAT = (name) => {
  const ext = String(name || "").toLowerCase().split(".").pop();
  return { xls: "Excel 97-2003 workbook (.xls)", xlsx: "Excel workbook (.xlsx)", csv: "CSV text (.csv)", txt: "Text (.txt)" }[ext] || `.${ext} file`;
};

const OPTIONAL_DETAIL = new Set(["patient_name", "customer_name", "customer_mobile", "supplier_gst", "bill_type", "mrp_amount", "discount", "discount_amount", "free", "tax_amount", "manufacturer", "hsn_no"]);

// Everything the import report shows: what came in, what was missing and what was done about it, row by row
async function reportData(db, pharmacyId, jobId) {
  const job = await getJob(db, pharmacyId, jobId);
  const pharmacy = await db.collection("pharmacies").findOne({ id: job.pharmacy_id }, { projection: { _id: 0, name: 1, location: 1, gst_no: 1 } });
  const fields = ENTITIES[job.entity].fields;
  const label = Object.fromEntries(fields.map((f) => [f.key, f.label]));
  const watch = new Set([...(ATTENTION[job.entity] || []), ...fields.filter((f) => f.required).map((f) => f.key)]);
  const left = new Set(job.leave_empty || []);
  const fills = job.fills || {};
  const perField = Object.fromEntries(fields.map((f) => [f.key, { field: f.key, label: f.label, empty_in_file: 0, filled_by_hand: 0, corrected_by_hand: 0, filled_for_all: 0, fill_value: fills[f.key] || null, left_empty: 0, still_empty: 0 }]));
  const records = [];
  const statusCount = {};

  for await (const r of db.collection("migration_rows").find({ job_id: job.id, status: { $ne: "ignored" } }).sort({ row_no: 1 })) {
    statusCount[r.status] = (statusCount[r.status] || 0) + 1;
    const notes = [];
    for (const f of fields) {
      const k = f.key;
      const col = job.mapping?.[k];
      const orig = col === undefined || col === null ? "" : display(r.cells[col]);
      const origEmpty = orig === "" || (k === "batch_no" && /^n\/?a$/i.test(orig));
      const override = r.overrides?.[k];
      const now = r.values?.[k] ?? "";
      const pf = perField[k];
      if (origEmpty) pf.empty_in_file++;
      if (override !== undefined && String(override).trim() !== "") {
        if (origEmpty) {
          pf.filled_by_hand++;
          notes.push({ kind: "hand", text: `${label[k]} filled by hand: ${override}` });
        } else if (String(override).trim() !== orig) {
          pf.corrected_by_hand++;
          notes.push({ kind: "hand", text: `${label[k]} corrected by hand: ${orig} -> ${override}` });
        }
        continue;
      }
      if (!origEmpty) continue;
      // A field the file doesn't have at all is said once in the overview, not on every record
      if ((col === undefined || col === null) && fills[k] === undefined) continue;
      if (fills[k] !== undefined && String(now).trim() !== "") {
        pf.filled_for_all++;
        if (watch.has(k)) notes.push({ kind: "fill", field: k, text: `${label[k]} missing, filled for all: ${fills[k]}` });
      } else if (left.has(k)) {
        pf.left_empty++;
        notes.push({ kind: "left", text: `${label[k]} missing, left empty` });
      } else {
        pf.still_empty++;
        if (watch.has(k)) notes.push({ kind: "missing", text: `${label[k]} missing` });
      }
    }
    const outcome =
      r.status === "error" ? `Not imported: ${(r.errors || []).join("; ")}`
      : r.status === "skipped" ? `Not imported: ${r.skip === "expired" ? "expired batch" : r.skip === "return" ? "a return / credit note (negative quantity)" : "no stock"}`
      : r.result === "duplicate" ? "Skipped: already in DavaDesk"
      : r.result === "product_skipped" ? "Not imported: product left out"
      : r.status === "incomplete" && !r.result && job.options?.import_incomplete === false ? `Not imported (incomplete): ${(r.gaps || []).join("; ")}`
      : r.status === "incomplete" && r.result === "merged" ? `Imported incomplete (added to the same batch): ${(r.gaps || []).join("; ")}`
      : r.status === "incomplete" && r.result === "created" ? `Imported incomplete: ${(r.gaps || []).join("; ")}`
      : r.result === "merged" ? "Imported (added to the same batch)"
      : r.result === "created" ? "Imported"
      : job.status === "ready" ? "Ready to import" : "-";
    if (true) {
      const v = r.values || {};
      records.push({
        row_no: r.row_no,
        who: v.supplier_name || v.patient_name || (/^cash\b/i.test(v.customer_name || "") ? "" : v.customer_name) || v.name || (job.entity === "sales" ? "Walk-in" : ""),
        ref: [v.invoice_no && `Bill ${v.invoice_no}`, v.invoice_date].filter(Boolean).join(" · "),
        item: v.product_name || v.name || "",
        batch: v.batch_no || "",
        expiry: v.expiry_date || "",
        notes,
        outcome,
      });
    }
  }

  // A field missing on every row and filled for all is told once in the overview, not on each record
  const total = Object.values(statusCount).reduce((a, b) => a + b, 0);
  const everywhere = new Set(Object.values(perField).filter((f) => f.filled_for_all === total && total > 0).map((f) => f.field));
  const unmapped = fields.filter((f) => job.mapping?.[f.key] === undefined && !fills[f.key]).map((f) => f.key);
  const kept = records.filter((r) => {
    r.notes = r.notes.filter((n) => !(n.kind === "fill" && everywhere.has(n.field)));
    return r.notes.length || !["Imported", "Ready to import", "Imported (added to the same batch)"].includes(r.outcome);
  });
  records.length = 0;
  records.push(...kept);

  const made = {};
  const P = job.pharmacy_id;
  for (const coll of ["purchases", "bills", "inventory", "products", "suppliers", "customers"]) made[coll] = await db.collection(coll).countDocuments({ pharmacy_id: P, import_job_id: job.id });
  made.stock_taken = job.entity === "sales" ? await db.collection("import_changes").countDocuments({ job_id: job.id, "inc.available_quantity": { $lt: 0 } }) : 0;
  made.incomplete_products = await db.collection("products").countDocuments({ pharmacy_id: P, import_job_id: job.id, catalog_incomplete: true });
  made.topped_up = await db.collection("import_changes").countDocuments({ job_id: job.id, "inc.available_quantity": { $gt: 0 } });
  if (job.entity === "sales") {
    const [u] = await db.collection("bills").aggregate([{ $match: { pharmacy_id: P, import_job_id: job.id } }, { $unwind: "$items" }, { $group: { _id: null, taken: { $sum: "$items.stock_deducted" }, sold: { $sum: "$items.quantity" } } }]).toArray();
    made.units_from_stock = u?.taken || 0;
    made.units_billed = u?.sold || 0;
    made.bills_with_customer = await db.collection("bills").countDocuments({ pharmacy_id: P, import_job_id: job.id, customer_id: { $ne: null } });
  }
  // After an undo the records are gone: report what the import added, and what the undo removed or kept
  if (job.undo) {
    made.kept = {};
    for (const coll of ["purchases", "bills", "inventory", "products", "suppliers", "customers"]) {
      const removed = job.undo.removed?.[coll] || 0;
      const kept = job.undo.kept?.[coll] || 0;
      made[coll] = removed + kept;
      made.kept[coll] = kept;
    }
    made.topped_up = job.undo.stock_taken_back || 0;
  }
  const products = await db.collection("migration_products").aggregate([{ $match: { job_id: job.id } }, { $group: { _id: "$decision", n: { $sum: 1 } } }]).toArray();

  return {
    job: publicJob(job),
    pharmacy: pharmacy || { name: job.pharmacy_name },
    source: SOURCES[job.source]?.label || job.source,
    entity: ENTITIES[job.entity].label,
    format: FILE_FORMAT(job.file_name),
    // Details that are often blank by nature (a walk-in has no patient name) aren't listed as missing
    fields: Object.values(perField).filter((f) => !unmapped.includes(f.field) && !OPTIONAL_DETAIL.has(f.field) && (f.empty_in_file || f.filled_by_hand || f.corrected_by_hand || f.filled_for_all || f.left_empty)),
    not_in_file: unmapped.map((k) => label[k]),
    filled_everywhere: [...everywhere].map((k) => ({ label: label[k], value: fills[k], rows: total })),
    status_count: statusCount,
    made,
    product_decisions: Object.fromEntries(products.map((p) => [p._id || "undecided", p.n])),
    records,
  };
}

async function listJobs(db, pharmacyId) {
  await ensureIndexes(db);
  const jobs = await db.collection("migration_jobs").find({ pharmacy_id: pharmacyId }, { projection: { _id: 0, headers: 0 } }).sort({ created_at: -1 }).limit(100).toArray();
  return jobs;
}

// A job that never got saved can be thrown away with its staged rows
async function discard(db, pharmacyId, jobId) {
  const job = await getJob(db, pharmacyId, jobId);
  if (!["reading", "analysing", "mapped", "ready", "failed"].includes(job.status)) throw new JobError("Only an import that hasn't been saved can be discarded");
  await db.collection("migration_rows").deleteMany({ job_id: job.id });
  await db.collection("migration_products").deleteMany({ job_id: job.id });
  await db.collection("migration_jobs").deleteOne({ id: job.id });
}

// Restarts a background step that stopped (for example, the server restarted)
async function resume(db, pharmacyId, jobId, actor) {
  const job = await getJob(db, pharmacyId, jobId);
  if (job.status === "checking" && isStale(job)) {
    await setJob(db, job, { status: "mapped" });
    return applyMapping(db, pharmacyId, jobId, {});
  }
  if (job.status === "committing" && isStale(job)) return startCommit(db, pharmacyId, jobId, actor);
  if (job.status === "undoing" && isStale(job)) {
    await setJob(db, job, { status: "committed" });
    return undo(db, pharmacyId, jobId, actor);
  }
  // The uploaded file isn't kept, so a read that stopped can only be started again by uploading it again
  if (PREPARING.includes(job.status) && isStale(job, 4 * 60 * 1000)) {
    await setJob(db, job, { status: "failed", error: "Reading the file stopped (the server restarted). Upload the file again." });
    return;
  }
  throw new JobError("Nothing to resume");
}

module.exports = {
  JobError,
  createJob,
  applyMapping,
  decideProduct,
  decideAll,
  editRow,
  leaveEmpty,
  setIncomplete,
  reportData,
  fillField,
  jobView,
  listRows,
  listProducts,
  problemsCsv,
  startCommit,
  undo,
  undoPreview,
  listJobs,
  discard,
  resume,
  matchOne,
};
