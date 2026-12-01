const cron = require("node-cron");
const mongoose = require("mongoose");
const { checkAndProcessDueReminders } = require("./notifications");
const { withJobLock } = require("./jobs/lock");
const subscriptions = require("./billing/subscriptions");
const orders = require("./billing/orders");
const { sendSubscriptionEmail } = require("./email");
const { deletePrefixFromR2 } = require("./r2");
const prescriptions = require("./prescriptions");
const billingExpiry = require("./billing/expiry");

// Every job takes a Mongo lease so it runs on one container only, including
// while old and new containers overlap during a deploy.
const job = (name, leaseMs, fn) => async () => {
  const db = mongoose.connection.db;
  if (!db) return;
  try {
    await withJobLock(db, name, leaseMs, () => fn(db));
  } catch (err) {
    console.error(`[Cron] ${name} failed:`, err);
  }
};

// Day-before reminder for trials (sent once per trial).
async function remindEndingTrials(db) {
  const now = Date.now();
  const fresh = await db
    .collection("pharmacies")
    .find({
      "subscription.status": "ACTIVE",
      "subscription.kind": "TRIAL",
      "subscription.ends_at": { $gt: new Date(now), $lte: new Date(now + 26 * 60 * 60 * 1000) },
      "subscription.reminder_sent_for": { $exists: false },
    })
    .toArray();
  for (const p of fresh) {
    const owner = await db.collection("users").findOne({ pharmacy_id: p.id, role: "ADMIN", is_primary_admin: true });
    if (!owner) continue;
    const marked = await db.collection("pharmacies").updateOne(
      { id: p.id, "subscription.reminder_sent_for": { $exists: false } },
      { $set: { "subscription.reminder_sent_for": p.subscription.ledger_id || "trial" } }
    );
    if (!marked.modifiedCount) continue;
    await sendSubscriptionEmail(owner.email, owner.name, {
      subject: "Your DavaDesk free trial ends tomorrow",
      badge: "Trial ending",
      title: "Your trial ends tomorrow",
      message: "Choose a plan before your trial ends to keep billing, inventory and reports running without interruption.",
      rows: [
        { label: "Plan", value: p.subscription.plan },
        { label: "Ends on", value: new Date(p.subscription.ends_at).toLocaleString("en-IN") },
      ],
    }).catch((err) => console.warn("[Cron] trial reminder email failed:", err.message));
  }
  return fresh.length;
}

// Files of offboarded accounts. The admin panel deletes the data and queues
// the R2 prefixes here, because only this API holds the R2 keys.
async function purgeOffboardedFiles(db) {
  if (!process.env.R2_ACCOUNT_ID || !process.env.R2_ACCESS_KEY_ID) return 0;
  const reqs = await db.collection("file_purge_requests").find({ status: "PENDING" }).sort({ created_at: 1 }).limit(20).toArray();
  for (const r of reqs) {
    let files = 0;
    const errors = [];
    for (const prefix of r.prefixes || []) {
      try {
        files += await deletePrefixFromR2(prefix);
      } catch (err) {
        errors.push(`${prefix}: ${err.message}`);
      }
    }
    // A whole pharmacy going: its prescriptions are on S3, not R2
    if (r.pharmacy_id && (r.prefixes || []).includes(`bills/${r.pharmacy_id}/`)) {
      try {
        files += await prescriptions.removePharmacyFiles(r.pharmacy_id);
      } catch (err) {
        errors.push(`prescriptions: ${err.message}`);
      }
    }
    const attempts = (r.attempts || 0) + 1;
    await db.collection("file_purge_requests").updateOne(
      { _id: r._id },
      { $set: { status: errors.length ? (attempts >= 5 ? "FAILED" : "PENDING") : "DONE", attempts, files_deleted: (r.files_deleted || 0) + files, errors, finished_at: new Date() } }
    );
  }
  return reqs.length;
}

const startCronJobs = () => {
  // Expire lapsed subscriptions (also enforced per request by requireSubscription)
  cron.schedule(
    "*/15 * * * *",
    job("expire-subscriptions", 10 * 60 * 1000, async (db) => {
      await billingExpiry.expireAddons(db);
      const n = await subscriptions.expireDue(db);
      if (n) console.log(`[Cron] Expired ${n} subscription(s)`);
    })
  );

  // Each pharmacy's copy of its plan's contents (read offline by the desktop app)
  cron.schedule(
    "*/10 * * * *",
    job("plan-access-sync", 9 * 60 * 1000, async (db) => {
      const n = await require("./billing/pricing").syncPlanAccess(db);
      if (n) console.log(`[Cron] Plan contents refreshed on ${n} pharmacy(ies)`);
    })
  );

  // Catch missed webhooks, close abandoned checkouts and release their promos
  cron.schedule(
    "*/10 * * * *",
    job("reconcile-payments", 9 * 60 * 1000, async (db) => {
      const r = await orders.reconcile(db);
      if (r.checked) console.log(`[Cron] Reconciled ${r.checked} order(s), activated ${r.activated}`);
    })
  );

  // Add-ons past their end date, and reminders / expiry notices for the plan
  // and add-ons (hourly, so each stage goes out on its day)
  cron.schedule(
    "20 * * * *",
    job("billing-expiry", 30 * 60 * 1000, async (db) => {
      const expired = await billingExpiry.expireAddons(db);
      const sent = await billingExpiry.sendNotices(db);
      if (expired || sent) console.log(`[Cron] Add-ons expired: ${expired}, billing notices sent: ${sent}`);
    })
  );
  // Invoices or receipt emails that didn't go out
  cron.schedule(
    "*/15 * * * *",
    job("billing-invoice-retry", 10 * 60 * 1000, async (db) => {
      const n = await billingExpiry.retryInvoices(db);
      if (n) console.log(`[Cron] Retried ${n} invoice(s)`);
    })
  );

  // R2 files of offboarded accounts
  cron.schedule(
    "*/10 * * * *",
    job("purge-offboarded-files", 9 * 60 * 1000, async (db) => {
      const n = await purgeOffboardedFiles(db);
      if (n) console.log(`[Cron] Processed ${n} file purge request(s)`);
    })
  );

  // Trial-ending reminders (hourly so the 24h window is never missed)
  // Prescriptions uploaded but never saved with a bill
  cron.schedule(
    "25 * * * *",
    job("purge-unlinked-prescriptions", 30 * 60 * 1000, async (db) => {
      await prescriptions.purgeUnlinked(db);
    })
  );

  cron.schedule("5 * * * *", job("trial-reminders", 30 * 60 * 1000, remindEndingTrials));

  // Restock / refill due reminders (every 3 hours)
  cron.schedule(
    "0 */3 * * *",
    job("refill-reminders", 60 * 60 * 1000, async (db) => {
      const res = await checkAndProcessDueReminders(db);
      if (res.created > 0) {
        console.log(`[DavaDesk Notifications] Processed ${res.processed} reminders, created ${res.created} new refill alerts.`);
      }
    })
  );
};

module.exports = startCronJobs;
