const express = require("express");
const { checkBill } = require("../services/access/billRules");
const router = express.Router();
const mongoose = require("mongoose");
const { queueGlobalCheck } = require("../services/globalReview");
const { v4: uuidv4 } = require("uuid");
const { auth } = require("../middleware/auth");
const { takeFromStock, returnToStock } = require("../services/stock");
const { invoicedView } = require("../services/salesReturns");
const { acceptImages, scanForBilling } = require("../services/ai/scanService");
const { matchForBilling } = require("../services/ai/inventoryMatch");
const { generateBillPDF } = require("../services/pdf");
const { FORMATS, LEGACY_FORMAT } = require("../services/pdfFormats");
const { uploadToR2 } = require("../services/r2");
const billShare = require("../services/billShare");
const { sendBillEmail } = require("../services/email");
const { logActivity } = require("../utils/activityLogger");
const { parseMargin } = require("../utils/margin");
const multer = require("multer");
const prescriptions = require("../services/prescriptions");
const { scheduleLines } = require("../utils/scheduleH1");
const { cleanCustomerDetails, firstError } = require("../utils/customerDetails");
const formRules = require("../utils/formRules");
const billTerms = require("../utils/billTerms");
const prescriptionUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: prescriptions.MAX_BYTES } });
const { requireSubscription } = require("../middleware/subscription");
const { catalogLimiter, GLOBAL_PAGE_SIZE, GLOBAL_MAX_PAGES, MIN_GLOBAL_QUERY } = require("../middleware/security");
const {
  getGlobalDoctorsCollection,
  getCached,
  setCached,
} = require("../utils/globalDb");

const RETURNED_LOCK = "Items on this bill have been returned, so it can't be changed. Cancel its sales returns (in Returns) to change it.";
const hasReturns = (bill) => !!bill?.has_returns || (bill?.sales_returns || []).length > 0;

const escapeRegex = (str) => {
  if (!str) return "";
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
};

// A mobile a customer can be recognised by: ten digits, not a filler like 0000000000
const realMobile = (mobile) => {
  const digits = String(mobile || "").replace(/\D/g, "").slice(-10);
  return digits.length === 10 && !/^0+$/.test(digits) ? digits : null;
};

// Walk-in (quick billing): no customer is saved or linked. Sent as walk_in, or as
// no name / "Walk-in" with no customer picked.
const WALK_IN_RE = /^walk[\s-]?in(\s+customer)?$/i;
const isWalkIn = (body) => {
  if (body?.customer_id) return false;
  const name = String(body?.customer_name || "").trim();
  return body?.walk_in === true || !name || WALK_IN_RE.test(name);
};
// A mobile a new customer can be saved with: 10 digits starting 6-9 (+91 or 0 allowed)
const newCustomerMobile = (mobile) => {
  let d = String(mobile || "").replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
};

// The customer already on file for a name typed on a bill: a real mobile finds
// them first, else the same name (any capitals) unless it has another mobile
async function findCustomer(db, pharmacyId, { name, mobile }) {
  const cleanName = String(name || "").trim();
  const digits = realMobile(mobile);
  let found = null;
  if (digits) {
    found = await db.collection("customers").findOne({ pharmacy_id: pharmacyId, mobile: { $regex: `${digits}$` } });
  }
  if (!found && cleanName) {
    found = await db.collection("customers").findOne({ pharmacy_id: pharmacyId, name: { $regex: `^${escapeRegex(cleanName)}$`, $options: "i" } });
    // Same name but another mobile: a different person
    if (found && digits && realMobile(found.mobile) && realMobile(found.mobile) !== digits) found = null;
  }
  return found;
}

// Checked before anything is saved: walk-in bills can't run on udhar or advance
// (there's no one to owe it), and a new customer needs their mobile
async function billCustomerRule(db, pharmacyId, body, rules = null) {
  const on = (v) => v === true || v === "true";
  if (isWalkIn(body)) {
    if (on(body.is_credit) || on(body.is_advance_paid)) {
      return { detail: "Udhar and advance bills need a customer: pick one, or add them with their mobile", code: "CUSTOMER_NEEDED" };
    }
    return null;
  }
  if (body.customer_id) return null;
  if (await findCustomer(db, pharmacyId, { name: body.customer_name, mobile: body.customer_mobile })) return null;
  // Settings, Forms can make the mobile optional; a mobile that is typed must still be real
  const mobileOptional = rules?.billing?.customer_mobile === "optional";
  const typed = String(body.customer_mobile || "").trim();
  if (mobileOptional && !typed) return null;
  if (!newCustomerMobile(body.customer_mobile)) {
    return mobileOptional
      ? { detail: "That mobile doesn't look right: enter 10 digits starting 6-9, or leave it empty", code: "CUSTOMER_MOBILE" }
      : { detail: "Enter the new customer's 10-digit mobile, or bill as walk-in", code: "CUSTOMER_MOBILE" };
  }
  return null;
}

// The pharmacy's Settings, Forms rules for a bill (customer details, doctor, payment mode)
async function billFormRule(db, pharmacyId, body, rules) {
  const customer = body.customer_id ? await db.collection("customers").findOne({ id: body.customer_id, pharmacy_id: pharmacyId }, { projection: { _id: 0 } }) : null;
  const r = formRules.checkBill(rules, body, { walkIn: isWalkIn(body), customer });
  return r ? r.body : null;
}

// The customer a bill typed by name (no one picked from the list) belongs to: the
// one on file (findCustomer), else a new customer saved with the bill so the list
// offers them next time. A customer saved without a mobile gets the one this bill brings.
async function customerForBill(db, pharmacyId, { name, mobile, email }) {
  const cleanName = String(name || "").trim();
  const digits = realMobile(mobile);
  const found = await findCustomer(db, pharmacyId, { name, mobile });
  if (found) {
    if (digits && !realMobile(found.mobile)) {
      await db.collection("customers").updateOne({ id: found.id, pharmacy_id: pharmacyId }, { $set: { mobile: String(mobile).trim() } });
    }
    return found.id;
  }
  if (!cleanName) return null;
  const id = uuidv4();
  await db.collection("customers").insertOne({
    id,
    pharmacy_id: pharmacyId,
    name: cleanName,
    mobile: newCustomerMobile(mobile) || (digits ? String(mobile).trim() : null),
    email: email || null,
    total_debt: 0,
    created_at: new Date().toISOString(),
  });
  return id;
}

// Address, city, pincode... typed on the bill go onto the customer. Only what was
// filled in: a blank field on the bill never wipes what the customer list holds.
async function saveCustomerDetails(db, pharmacyId, customerId, details) {
  const set = Object.fromEntries(Object.entries(details || {}).filter(([, v]) => v !== null && v !== undefined));
  if (!customerId || !Object.keys(set).length) return;
  await db.collection("customers").updateOne({ id: customerId, pharmacy_id: pharmacyId }, { $set: set });
}

// The bill's customer_details, checked before anything is saved: 400 if wrong
const billCustomerDetails = (body) => {
  const { details, errors } = cleanCustomerDetails(body?.customer_details);
  const error = firstError(errors);
  return error ? { error: { detail: error, code: "CUSTOMER_DETAILS", errors } } : { details };
};

// Generate bill number
const generateBillNo = () => {
  // Timestamp in IST (servers run in UTC), e.g. BILL-20261022143005
  const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  const p = (n) => String(n).padStart(2, "0");
  // The desktop app adds its computer's number (e.g. -D2): two computers working
  // offline can't see each other's bills, so the time alone could repeat
  const tag = process.env.DAVADESK_BILL_TAG ? `-${process.env.DAVADESK_BILL_TAG}` : "";
  return `BILL-${ist.getUTCFullYear()}${p(ist.getUTCMonth() + 1)}${p(ist.getUTCDate())}${p(ist.getUTCHours())}${p(ist.getUTCMinutes())}${p(ist.getUTCSeconds())}${tag}`;
};

// Two counters billing in the same second would otherwise share a number
const uniqueBillNo = async (db, pharmacyId) => {
  const base = generateBillNo();
  let candidate = base;
  for (let i = 2; await db.collection("bills").findOne({ pharmacy_id: pharmacyId, bill_no: candidate }, { projection: { _id: 1 } }); i++) {
    candidate = `${base}-${i}`;
  }
  return candidate;
};

// MRP is GST-inclusive, so a line's amount is qty x MRP less its discount.
// Computed here rather than trusted from the client.
const lineAmounts = (item) => {
  const quantity = parseInt(item.quantity) || 1;
  const unitPrice = parseFloat(item.unit_price) || 0;
  const discountPercent = Math.min(100, Math.max(0, parseFloat(item.discount_percent) || 0));
  const purchasePrice = parseFloat(item.purchase_price) || 0;
  const gross = quantity * unitPrice;
  const itemDiscount = gross * (discountPercent / 100);
  const itemTotal = Math.round((gross - itemDiscount) * 100) / 100;
  return { quantity, unitPrice, discountPercent, purchasePrice, itemTotal, itemProfit: itemTotal - purchasePrice * quantity };
};

// Rounding to the nearest rupee when the user's setting asks for it:
// returns the +/- amount to add (₹0.49 or less either way), 0 when off
const roundOffOf = (total, preferences = {}) => {
  if (preferences.billing_round_off !== true) return 0;
  const t = Math.round((Number(total) || 0) * 100) / 100;
  return Math.round((Math.round(t) - t) * 100) / 100;
};

// Purchase margin that priced the line (the client drops it when the price is
// typed by hand), shown on the bill
const lineMargin = (item) => {
  const margin = parseMargin(item.margin_percent);
  return margin === null ? {} : { margin_percent: margin, margin_capped: item.margin_capped === true };
};

// Profit within ±₹0.50 of zero is "no profit, no loss"; below that, a loss
const BREAK_EVEN_BAND = 0.5;
const marginStatus = (profit) => {
  const p = Number(profit) || 0;
  if (p <= -BREAK_EVEN_BAND) return "loss";
  if (p < BREAK_EVEN_BAND) return "break_even";
  return "profit";
};
const MARGIN_QUERY = {
  loss: { profit: { $lte: -BREAK_EVEN_BAND } },
  break_even: { profit: { $gt: -BREAK_EVEN_BAND, $lt: BREAK_EVEN_BAND } },
};
const RX_PENDING_QUERY = { has_schedule_h1: true, $and: [{ $or: [{ prescription: null }, { prescription: { $exists: false } }] }] };

// GET /api/bills/flags: how many bills wait on a prescription, and how many
// sold at a loss / break-even (the filter chips' counts)
router.get("/flags", auth, requireSubscription(), async (req, res, next) => {
  try {
    const db = mongoose.connection.db;
    const base = { pharmacy_id: req.user.pharmacy_id };
    const [rx_pending, loss, break_even] = await Promise.all([
      db.collection("bills").countDocuments({ ...base, ...RX_PENDING_QUERY }),
      db.collection("bills").countDocuments({ ...base, ...MARGIN_QUERY.loss }),
      db.collection("bills").countDocuments({ ...base, ...MARGIN_QUERY.break_even }),
    ]);
    res.json({ rx_pending, loss, break_even });
  } catch (error) {
    next(error);
  }
});

// GET /api/bills/last-discount?customer_id=&mobile=: the customer's latest bill,
// when it had a discount (a reminder while billing them again)
router.get("/last-discount", auth, requireSubscription(), async (req, res, next) => {
  try {
    const db = mongoose.connection.db;
    const { customer_id, mobile, exclude_bill_id } = req.query;
    const digits = String(mobile || "").replace(/\D/g, "").slice(-10);
    const or = [];
    if (customer_id) or.push({ customer_id: String(customer_id) });
    if (digits.length === 10) or.push({ customer_mobile: { $regex: `${digits}$` } });
    if (!or.length) return res.json({ last: null });
    const query = { pharmacy_id: req.user.pharmacy_id, $or: or };
    if (exclude_bill_id) query.id = { $ne: String(exclude_bill_id) };
    const last = await db
      .collection("bills")
      .find(query, { projection: { _id: 0, id: 1, bill_no: 1, billing_date: 1, created_at: 1, subtotal: 1, discount_percent: 1, discount_amount: 1, grand_total: 1, items: 1 } })
      .sort({ billing_date: -1, created_at: -1 })
      .limit(1)
      .next();
    if (!last) return res.json({ last: null });
    const lineDiscount = (last.items || []).reduce((s, i) => s + (Number(i.line_discount) || 0), 0);
    const billDiscount = Number(last.discount_amount) || 0;
    const total = Math.round((lineDiscount + billDiscount) * 100) / 100;
    if (total < 0.01) return res.json({ last: null });
    const gross = (last.items || []).reduce((s, i) => s + (Number(i.quantity) || 0) * (Number(i.unit_price) || 0), 0);
    res.json({
      last: {
        bill_id: last.id,
        bill_no: last.bill_no,
        billing_date: last.billing_date,
        discount_total: total,
        bill_discount_percent: Number(last.discount_percent) || 0,
        line_discount: Math.round(lineDiscount * 100) / 100,
        discount_share_percent: gross > 0 ? Math.round((total / gross) * 1000) / 10 : 0,
        grand_total: last.grand_total,
        discounted_lines: (last.items || [])
          .filter((i) => Number(i.discount_percent) > 0)
          .map((i) => ({ product_name: i.product_name, discount_percent: Number(i.discount_percent) }))
          .slice(0, 8),
      },
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/bills/:bill_id/prescription { prescription_id }: attach a Schedule
// H1 bill's prescription after it was saved (uploaded first via /prescriptions)
router.post("/:bill_id/prescription", auth, requireSubscription(), async (req, res, next) => {
  try {
    const db = mongoose.connection.db;
    const bill = await db.collection("bills").findOne({ id: req.params.bill_id, pharmacy_id: req.user.pharmacy_id }, { projection: { _id: 0, id: 1, bill_no: 1, prescription: 1 } });
    if (!bill) return res.status(404).json({ detail: "Bill not found" });
    const doc = await prescriptions.findOne(db, req.user.pharmacy_id, req.body.prescription_id);
    if (!doc || (doc.bill_id && doc.bill_id !== bill.id)) return res.status(400).json({ detail: "Upload the prescription again" });
    const prescription = prescriptions.meta(doc);
    await db.collection("bills").updateOne({ id: bill.id, pharmacy_id: req.user.pharmacy_id }, { $set: { prescription, prescription_pending: false } });
    await prescriptions.linkToBill(db, req.user.pharmacy_id, doc.id, bill.id);
    if (bill.prescription?.id && bill.prescription.id !== doc.id) {
      await prescriptions.removeById(db, req.user.pharmacy_id, bill.prescription.id).catch((err) => console.error("Prescription cleanup failed:", err.message));
    }
    await logActivity(db, req.user.pharmacy_id, req.user.id, req.user.name, "UPDATE", "BILLING", bill.id, `Prescription added to Bill ${bill.bill_no}`, `/billing`);
    res.json({ prescription });
  } catch (error) {
    next(error);
  }
});

// GET /api/bills
router.get("/", auth, requireSubscription(), async (req, res, next) => {
  try {
    const db = mongoose.connection.db; // Forces reload for updated customer_ids

    const {
      search,
      customer_id,
      is_paid,
      is_advance_paid,
      start_date,
      end_date,
      page = 1,
      limit = 20,
      sort_by = "billing_date",
      sort_order = "desc",
      highlight_id,
      overdue,
      missing_rate,
      rx_pending,
      margin,
    } = req.query;

    const query = { pharmacy_id: req.user.pharmacy_id };
    // Schedule H1 bills saved without the prescription, to upload it later
    if (rx_pending === "true") Object.assign(query, RX_PENDING_QUERY);
    // Bills sold at no profit (break-even) or at a loss
    if (margin === "loss" || margin === "break_even") Object.assign(query, MARGIN_QUERY[margin]);
    // Bills with a line saved without a rate (MRP 0), to fill in later
    if (missing_rate === "true") {
      query.items = { $elemMatch: { $or: [{ unit_price: { $lte: 0 } }, { unit_price: null }, { unit_price: { $exists: false } }] } };
    }
    // Payment reminders: unpaid bills whose due date has passed
    if (overdue === "true") {
      const todayIst = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
      query.due_date = { $ne: null, $lte: todayIst };
    }

    if (search) {
      const escapedSearch = escapeRegex(search);
      query.$or = [
        { bill_no: { $regex: escapedSearch, $options: "i" } },
        { customer_name: { $regex: escapedSearch, $options: "i" } },
        { customer_mobile: { $regex: escapedSearch, $options: "i" } },
        { customer_email: { $regex: escapedSearch, $options: "i" } },
        { doctor: { $regex: escapedSearch, $options: "i" } },
        { notes: { $regex: escapedSearch, $options: "i" } },
        { billing_date: { $regex: escapedSearch, $options: "i" } },
        { "items.product_name": { $regex: escapedSearch, $options: "i" } },
        { "items.batch_no": { $regex: escapedSearch, $options: "i" } },
      ];
    }

    if (customer_id) {
      query.customer_id = customer_id;
    }

    // 💰 Paid filter
    if (is_paid !== undefined) {
      // Unpaid also covers old bills that never had the flag
      query.is_paid = is_paid === "true" ? true : { $ne: true };
    }

    if (is_advance_paid !== undefined) {
      query.is_advance_paid = is_advance_paid === "true";
    }

    // 📅 Date range filter (billing_date)
    if (start_date || end_date) {
      query.billing_date = {};
      if (start_date) query.billing_date.$gte = start_date;
      if (end_date) query.billing_date.$lte = end_date;
    }

    const sortDir = sort_order === "asc" ? 1 : -1;

    // 🧠 Smart sorting logic
    const sortOptions =
      sort_by === "billing_date"
        ? { billing_date: sortDir, created_at: sortDir }
        : { [sort_by]: sortDir };

    let pageNum = parseInt(page);
    if (highlight_id) {
      const allBillsIds = await db
        .collection("bills")
        .find(query)
        .sort(sortOptions)
        .project({ id: 1 })
        .toArray();
      const targetIndex = allBillsIds.findIndex((b) => b.id === highlight_id);
      if (targetIndex !== -1) {
        pageNum = Math.floor(targetIndex / parseInt(limit)) + 1;
      }
    }

    const skip = (parseInt(pageNum) - 1) * parseInt(limit);

    const bills = await db
      .collection("bills")
      .find(query, { projection: { _id: 0 } })
      .sort(sortOptions)
      .skip(skip)
      .limit(parseInt(limit))
      .toArray();

    const total = await db.collection("bills").countDocuments(query);

    // Bills saved before schedule tracking: work out their scheduled lines now
    await Promise.all(
      bills
        .filter((b) => b.schedule_lines === undefined)
        .map(async (b) => {
          b.schedule_lines = await scheduleLines(db, req.user.pharmacy_id, b.items || []);
          if (b.schedule_h1_items === undefined) {
            b.schedule_h1_items = b.schedule_lines.filter((l) => l.schedule === "H1").map((l) => l.product_name);
            b.has_schedule_h1 = b.schedule_h1_items.length > 0;
          }
        })
    );

    // Ensure totals always exist
    const processedBills = bills.map((bill) => ({
      ...bill,
      grand_total: bill.grand_total || bill.total_amount || 0,
      total_amount: bill.total_amount || bill.grand_total || 0,
      margin_status: marginStatus(bill.profit),
      prescription_pending: !!bill.has_schedule_h1 && !bill.prescription,
    }));

    res.json({
      bills: processedBills,
      pagination: {
        page: pageNum,
        limit: parseInt(limit),
        total,
        total_pages: Math.ceil(total / parseInt(limit)) || 1,
      },
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/bills/insights
router.get("/insights", auth, requireSubscription(), async (req, res, next) => {
  try {
    const db = mongoose.connection.db;
    const { start_date, end_date } = req.query;

    if (!start_date && !end_date) {
      return res.status(400).json({ detail: "Date range required for insights" });
    }

    const query = { pharmacy_id: req.user.pharmacy_id };
    
    // Date filter
    query.billing_date = {};
    if (start_date) query.billing_date.$gte = start_date;
    if (end_date) query.billing_date.$lte = end_date;

    // 1. Core Summary Metrics
    const summaryResult = await db.collection("bills").aggregate([
      { $match: query },
      { 
        $group: { 
          _id: null, 
          total_revenue: { $sum: "$grand_total" },
          total_profit: { $sum: "$profit" },
          total_bills: { $sum: 1 },
          unpaid_bills: { 
            $sum: { $cond: [{ $eq: ["$is_paid", false] }, 1, 0] } 
          },
          unpaid_amount: { 
            $sum: { $cond: [{ $eq: ["$is_paid", false] }, "$grand_total", 0] } 
          }
        } 
      }
    ]).toArray();

    // 2. Top 10 Products by Revenue
    const topProductsResult = await db.collection("bills").aggregate([
      { $match: query },
      { $unwind: "$items" },
      {
        $group: {
          _id: "$items.product_name",
          total_profit: { $sum: "$items.profit" },
          total_revenue: { $sum: "$items.item_total" },
          total_quantity: { $sum: "$items.quantity" }
        }
      },
      { $sort: { total_revenue: -1 } },
      { $limit: 10 }
    ]).toArray();

    const summary = summaryResult.length > 0 ? summaryResult[0] : {
      total_revenue: 0,
      total_profit: 0,
      total_bills: 0,
      unpaid_bills: 0,
      unpaid_amount: 0
    };

    res.json({
      summary,
      top_products: topProductsResult.map(p => ({
        name: p._id,
        profit: p.total_profit,
        revenue: p.total_revenue,
        quantity: p.total_quantity
      }))
    });

  } catch (error) {
    next(error);
  }
});

// GET /api/bills/doctors
router.get("/doctors", auth, requireSubscription(), catalogLimiter, async (req, res, next) => {
  try {
    const db = mongoose.connection.db;
    const { search, page = 1, limit = 20 } = req.query;
    const pharmacyId = req.user.pharmacy_id;

    const pageNum = Math.max(1, parseInt(page) || 1);
    const limitNum = Math.min(Math.max(1, parseInt(limit) || 20), 50);
    const skip = (pageNum - 1) * limitNum;

    const trimmedSearch = String(search || "").trim();
    // Global doctors only for a real search, a few pages deep
    const globalLimit = Math.min(limitNum, GLOBAL_PAGE_SIZE);
    const withGlobal = trimmedSearch.length >= MIN_GLOBAL_QUERY && pageNum <= GLOBAL_MAX_PAGES;
    const cacheKey = `docs:${pharmacyId}:${trimmedSearch.toLowerCase()}:${pageNum}:${limitNum}`;
    const cached = getCached(cacheKey);
    if (cached) return res.json(cached);

    const localQuery = { pharmacy_id: pharmacyId };
    if (trimmedSearch) {
      localQuery.name = { $regex: escapeRegex(trimmedSearch), $options: "i" };
    }

    const [localData, rawGlobal] = await Promise.all([
      (async () => {
        const [localCount, localDocs] = await Promise.all([
          db.collection("doctors").countDocuments(localQuery).catch(() => 0),
          db.collection("doctors")
            .find(localQuery, { projection: { _id: 0 } })
            .sort({ name: 1 })
            .skip(skip)
            .limit(limitNum)
            .toArray()
            .catch(() => [])
        ]);
        return {
          localCount,
          localDoctors: localDocs.map((d) => ({ ...d, source: "local" }))
        };
      })(),

      (async () => {
        try {
          const globalDocCol = await getGlobalDoctorsCollection();
          if (!globalDocCol || !withGlobal) return [];
          {
            const escapedSearch = escapeRegex(trimmedSearch);
            const isMultiWord = trimmedSearch.includes(" ");
            let results = [];

            if (isMultiWord) {
              results = await globalDocCol
                .find({ $text: { $search: trimmedSearch } }, { score: { $meta: "textScore" } })
                .sort({ score: { $meta: "textScore" } })
                .limit(globalLimit)
                .toArray()
                .catch(() => []);
            }

            if (results.length < globalLimit) {
              const prefixMatches = await globalDocCol
                .find(
                  { full_name: { $regex: `^${escapedSearch}`, $options: "i" } }
                )
                .limit(globalLimit - results.length)
                .toArray()
                .catch(() => []);

              const seenIds = new Set(results.map(r => String(r._id)));
              for (const pm of prefixMatches) {
                if (!seenIds.has(String(pm._id))) {
                  seenIds.add(String(pm._id));
                  results.push(pm);
                }
              }
            }

            if (results.length < globalLimit) {
              const subMatches = await globalDocCol
                .find({
                  $or: [
                    { full_name: { $regex: escapedSearch, $options: "i" } },
                    { clinic_hospital: { $regex: escapedSearch, $options: "i" } },
                  ]
                })
                .limit(globalLimit - results.length)
                .toArray()
                .catch(() => []);

              const seenIds = new Set(results.map(r => String(r._id)));
              for (const sm of subMatches) {
                if (!seenIds.has(String(sm._id))) {
                  seenIds.add(String(sm._id));
                  results.push(sm);
                }
              }
            }
            return results;
          }
        } catch (err) {
          console.warn("Global doctors search error:", err.message);
          return [];
        }
      })()
    ]);

    const { localCount, localDoctors } = localData;
    const seenNames = new Set(localDoctors.map((d) => (d.name || "").toLowerCase()));

    const globalDoctors = (rawGlobal || [])
      .filter((gd) => !seenNames.has((gd.full_name || gd.name || "").toLowerCase()))
      .map((gd) => ({
        id: gd.practitioner_code || (gd.practitioner_id ? `DOC-${gd.practitioner_id}` : (gd.id || String(gd._id))),
        global_id: gd.practitioner_code || (gd.practitioner_id ? `DOC-${gd.practitioner_id}` : (gd.id || String(gd._id))),
        name: gd.full_name || gd.name,
        full_name: gd.full_name || gd.name,
        license_number: gd.medical_registration_no || gd.license_number || "",
        registration_no: gd.medical_registration_no || gd.registration_no || "",
        clinic: gd.clinic_hospital || gd.clinic || "",
        locality: gd.locality || "",
        city: gd.city || "",
        state: gd.state || "",
        source: "global",
      }));

    const combinedDoctors = [...localDoctors, ...globalDoctors];
    const hasMore = combinedDoctors.length >= limitNum;
    const totalCount = localCount + (hasMore ? skip + limitNum + 10 : combinedDoctors.length);

    const responseData = {
      doctors: combinedDoctors,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total: totalCount,
        total_pages: Math.ceil(totalCount / limitNum) || 1,
        has_more: hasMore,
      },
    };

    if (combinedDoctors.length > 0) {
      setCached(cacheKey, responseData);
    }
    res.json(responseData);
  } catch (error) {
    next(error);
  }
});

// POST /api/bills/doctors/ensure-global
router.post("/doctors/ensure-global", auth, requireSubscription(), catalogLimiter, async (req, res, next) => {
  try {
    const { name, license_number, registration_no, clinic, city, state } = req.body;
    const db = mongoose.connection.db;
    const pharmacyId = req.user.pharmacy_id;

    if (!name || !name.trim()) {
      return res.status(400).json({ detail: "Doctor name required" });
    }

    const cleanName = name.trim();
    let localDoc = await db.collection("doctors").findOne({
      pharmacy_id: pharmacyId,
      name: { $regex: new RegExp(`^${escapeRegex(cleanName)}$`, "i") },
    });

    if (localDoc) {
      return res.json({ doctor: localDoc, existed: true });
    }

    const newDoc = {
      id: uuidv4(),
      pharmacy_id: pharmacyId,
      name: cleanName,
      license_number: license_number || registration_no || "",
      clinic: clinic || "",
      city: city || "",
      state: state || "",
      created_at: new Date().toISOString(),
    };
    await db.collection("doctors").insertOne(newDoc);
    queueGlobalCheck("doctor", pharmacyId, newDoc);
    res.status(201).json({ doctor: newDoc, existed: false });
  } catch (err) {
    next(err);
  }
});

// GET /api/bills/drafts - Fetch all draft bills for pharmacy
router.get("/drafts", auth, requireSubscription(), async (req, res, next) => {
  try {
    const db = mongoose.connection.db;
    const drafts = await db
      .collection("bill_drafts")
      .find({ pharmacy_id: req.user.pharmacy_id })
      .sort({ created_at: -1 })
      .toArray();

    res.json({ drafts });
  } catch (error) {
    next(error);
  }
});

// POST /api/bills/drafts - Save a new draft bill
router.post("/drafts", auth, requireSubscription(), async (req, res, next) => {
  try {
    const db = mongoose.connection.db;
    const {
      customer_id,
      customer_name,
      customer_mobile,
      customer_email,
      doctor,
      billing_date,
      is_paid,
      payment_mode,
      items,
    } = req.body;

    const draftId = uuidv4();
    const draftNo = `DRAFT-${Date.now().toString().slice(-6)}`;

    const draftData = {
      id: draftId,
      draft_no: draftNo,
      pharmacy_id: req.user.pharmacy_id,
      customer_id: customer_id || null,
      customer_name: customer_name || "Walk-in Customer",
      customer_mobile: customer_mobile || "",
      customer_email: customer_email || "",
      doctor: doctor || "",
      billing_date: billing_date || new Date().toISOString().slice(0, 10),
      is_paid: is_paid !== undefined ? is_paid : true,
      payment_mode: payment_mode || "Cash",
      items: items || [],
      created_by: req.user.id,
      created_at: new Date().toISOString(),
    };

    await db.collection("bill_drafts").insertOne(draftData);

    const { _id, ...draft } = draftData;
    res.status(201).json({ message: "Draft bill created successfully", draft });
  } catch (error) {
    next(error);
  }
});

// DELETE /api/bills/drafts/:draft_id - Delete a draft bill
router.delete("/drafts/:draft_id", auth, requireSubscription(), async (req, res, next) => {
  try {
    const db = mongoose.connection.db;
    const { draft_id } = req.params;

    const query = {
      pharmacy_id: req.user.pharmacy_id,
      $or: [
        { id: draft_id },
        ...(mongoose.Types.ObjectId.isValid(draft_id)
          ? [{ _id: new mongoose.Types.ObjectId(draft_id) }]
          : []),
      ],
    };

    await db.collection("bill_drafts").deleteOne(query);
    res.json({ message: "Draft bill deleted successfully" });
  } catch (error) {
    next(error);
  }
});

// POST /api/bills/prescriptions (multipart "file"): upload a prescription
// for a bill with Schedule H1 medicines; pass its id as prescription_id
router.post("/prescriptions", auth, requireSubscription(), (req, res, next) => {
  prescriptionUpload.single("file")(req, res, async (err) => {
    if (err) return res.status(400).json({ detail: err.code === "LIMIT_FILE_SIZE" ? "Prescription file is over 5 MB" : "Couldn't read the file" });
    try {
      const r = await prescriptions.savePrescription(mongoose.connection.db, req.user, req.file);
      if (r.error) return res.status(400).json({ detail: r.error });
      res.status(201).json(r);
    } catch (error) {
      next(error);
    }
  });
});

// GET /api/bills/prescriptions/:id: a short-lived link to the file on S3, for
// this pharmacy's users only
router.get("/prescriptions/:id", auth, requireSubscription(), async (req, res, next) => {
  try {
    const link = await prescriptions.accessLink(mongoose.connection.db, req.user.pharmacy_id, req.params.id);
    if (!link) return res.status(404).json({ detail: "Prescription not found" });
    res.set("Cache-Control", "private, no-store");
    res.json(link);
  } catch (error) {
    next(error);
  }
});

// POST /api/bills
router.post("/", auth, requireSubscription(), async (req, res, next) => {
  try {
    const rule = checkBill(req.access, req.body);
    if (rule) return res.status(rule.status).json(rule.body);
    const extra = billCustomerDetails(req.body);
    if (extra.error) return res.status(400).json(extra.error);
    const formRuleSet = await formRules.load(mongoose.connection.db, req.user.pharmacy_id);
    const customerRule = await billCustomerRule(mongoose.connection.db, req.user.pharmacy_id, req.body, formRuleSet);
    if (customerRule) return res.status(400).json(customerRule);
    const formRule = await billFormRule(mongoose.connection.db, req.user.pharmacy_id, req.body, formRuleSet);
    if (formRule) return res.status(400).json(formRule);
    const walkIn = isWalkIn(req.body);
    const {
      customer_id,
      customer_name,
      customer_mobile,
      customer_email,
      doctor,
      items,
      discount_percent = 0,
      notes,
      is_paid = true,
      due_date,
      billing_date,
      payment_mode,
      is_advance_paid = false,
      advance_amount = 0,
      draft_id,
    } = req.body;
    // Udhar (credit): delivered now, `paid_now` taken now, the rest owed by the customer
    const isCredit = req.body.is_credit === true || req.body.is_credit === "true";
    const paidNow = isCredit ? Math.max(0, Math.round((Number(req.body.paid_now) || 0) * 100) / 100) : 0;
    const db = mongoose.connection.db;

    // Validate payment mode against mandatory settings preference
    const userPrefs = await db.collection("user_settings").findOne({ user_id: req.user.id });
    const preferences = userPrefs?.preferences || {};
    const isModeMandatory = preferences.billing_payment_mode_mandatory === true;

    const isPaidFlag = is_paid === true || is_paid === 'true';
    const isAdvancePaidFlag = is_advance_paid === true || is_advance_paid === 'true';
    if (isModeMandatory && (isPaidFlag || isAdvancePaidFlag) && (!payment_mode || !["Cash", "UPI", "Card"].includes(payment_mode))) {
      return res.status(400).json({ detail: "Payment mode is mandatory" });
    }

    if (!items || items.length === 0) {
      return res.status(400).json({ detail: "At least one item is required" });
    }
    if (!Array.isArray(items) || items.some((it) => !it || typeof it !== "object" || Array.isArray(it))) {
      return res.status(400).json({ detail: "Each item must be a product line" });
    }

    // Schedule H1 medicines are sold only against a prescription kept with the bill
    const rx = await prescriptions.checkBillPrescription(db, req.user.pharmacy_id, items, req.body.prescription_id);
    if (rx.error) return res.status(rx.error.status).json(rx.error.body);

    const billId = uuidv4();
    const billNo = await uniqueBillNo(db, req.user.pharmacy_id);
    let subtotal = 0;
    let totalProfit = 0;
    const processedItems = [];

    for (const item of items) {
      const { quantity, unitPrice, discountPercent, purchasePrice, itemTotal, itemProfit } = lineAmounts(item);

      subtotal += itemTotal;
      totalProfit += itemProfit;

      // Units that actually came off the shelf; any extra is negative billing
      const stockDeducted = await takeFromStock(db, req.user.pharmacy_id, item.inventory_id, quantity);

      processedItems.push({
        inventory_id: item.inventory_id || null,
        product_name: item.product_name,
        batch_no: item.batch_no || null,
        hsn_no: item.hsn_no || null,
        expiry_date: item.expiry_date || null,
        quantity,
        units_per_pack: parseInt(item.units_per_pack) || null,
        unit_price: unitPrice,
        purchase_price: purchasePrice,
        discount_percent: discountPercent,
        line_discount: Math.round((quantity * unitPrice - itemTotal) * 100) / 100,
        item_total: itemTotal,
        profit: itemProfit,
        is_manual: !item.inventory_id, // Mark as manual if no inventory_id
        stock_deducted: stockDeducted,
        cgst: parseFloat(item.cgst) || 0,
        sgst: parseFloat(item.sgst) || 0,
        ...lineMargin(item),
        delivery_status: !isCredit && is_advance_paid ? "Pending" : "Delivered",
      });
    }

    const discountAmount = subtotal * (discount_percent / 100);
    let totalAmount = subtotal - discountAmount;
    totalProfit -= discountAmount;
    // Setting "Round off bill total": the grand total to the nearest rupee
    const roundOff = roundOffOf(totalAmount, preferences);
    totalAmount += roundOff;
    totalProfit += roundOff;

    // 💰 Distribute bill-level discount to individual items proportionally for consistency
    if (discountAmount > 0 && subtotal > 0) {
      processedItems.forEach(item => {
        const itemProportion = item.item_total / subtotal;
        const itemDiscountShare = discountAmount * itemProportion;
        item.item_total -= itemDiscountShare;
        item.profit -= itemDiscountShare;
      });
    }

    // Handle customer
    let finalCustomerId = customer_id;
    if (!customer_id && customer_name && !walkIn) {
      finalCustomerId = await customerForBill(db, req.user.pharmacy_id, { name: customer_name, mobile: customer_mobile, email: customer_email });
    }
    await saveCustomerDetails(db, req.user.pharmacy_id, finalCustomerId, extra.details);

    // Calculate final customer debt and advance increments
    let activeDebt = 0;
    let activeAdvance = 0;
    if (isCredit && paidNow > totalAmount + 0.005) {
      return res.status(400).json({ detail: "Paid now is more than the bill total. Untick Udhar and mark the bill paid instead." });
    }
    const totalPaid = isCredit ? paidNow : is_paid ? totalAmount : (is_advance_paid ? (Number(advance_amount) || 0) : 0);

    if (isCredit) {
      // Delivered now: whatever isn't paid is owed
      activeDebt = Math.max(0, Math.round((totalAmount - paidNow) * 100) / 100);
      activeAdvance = 0;
    } else if (is_advance_paid) {
      activeAdvance = totalPaid;
      activeDebt = 0;
    } else {
      activeDebt = is_paid ? 0 : totalAmount;
      activeAdvance = 0;
    }

    if (finalCustomerId) {
      await db
        .collection("customers")
        .updateOne(
          { id: finalCustomerId },
          { $inc: { total_debt: activeDebt, total_advance: activeAdvance } }
        );
    }

    // Calculate inventory vs negative billing stats
    const inventoryBilledQty = processedItems.reduce(
      (sum, item) => (item.is_manual ? sum : sum + item.quantity),
      0
    );
    const negativeBilledQty = processedItems
      .filter((item) => item.is_manual)
      .reduce((sum, item) => sum + item.quantity, 0);

    const billData = {
      id: billId,
      bill_no: billNo,
      pharmacy_id: req.user.pharmacy_id,
      customer_id: finalCustomerId || null,
      customer_name: customer_name || "Walk-in",
      customer_mobile: customer_mobile || null,
      customer_email: customer_email || null,
      billing_date: billing_date || new Date().toISOString().slice(0, 10),
      items: processedItems,
      subtotal,
      discount_percent,
      discount_amount: discountAmount,
      round_off: roundOff,
      grand_total: totalAmount, // Use grand_total for consistency with existing data
      total_amount: totalAmount, // Keep for backward compatibility
      total_cost: processedItems.reduce(
        (sum, i) => sum + i.purchase_price * i.quantity,
        0
      ),
      profit: totalProfit,
      inventory_billed_qty: inventoryBilledQty,
      negative_billed_qty: negativeBilledQty,
      is_paid: isCredit ? activeDebt <= 0 : is_paid,
      is_advance_paid: isCredit ? false : is_advance_paid || false,
      advance_amount: !isCredit && is_advance_paid ? (Number(advance_amount) || 0) : 0,
      is_credit: isCredit,
      credit_amount: isCredit ? activeDebt : 0,
      total_paid: totalPaid,
      payments: isCredit
        ? (paidNow > 0 ? [{ amount: paidNow, payment_mode: payment_mode || "Cash", paid_at: new Date().toISOString(), note: "Paid at billing (rest on udhar)" }] : [])
        : is_paid
        ? [{ amount: totalAmount, payment_mode: payment_mode || "Cash", paid_at: new Date().toISOString() }]
        : (is_advance_paid && Number(advance_amount) > 0 
          ? [{ amount: Number(advance_amount), payment_mode: payment_mode || "Cash", paid_at: new Date().toISOString() }]
          : []),
      delivery_status: !isCredit && is_advance_paid ? "Pending" : "Delivered",
      due_date: due_date || null,
      payment_date: (isCredit ? activeDebt <= 0 : is_paid) ? new Date().toISOString() : null,
      payment_mode: payment_mode || null,
      notes: notes || null,
      doctor: doctor || null,
      has_schedule_h1: rx.h1.length > 0,
      schedule_h1_items: rx.h1,
      prescription: rx.prescription,
      prescription_pending: rx.h1.length > 0 && !rx.prescription,
      schedule_lines: rx.schedules,
      margin_status: marginStatus(totalProfit),
      pdf_url: null,
      created_by: req.user.id,
      created_at: new Date().toISOString(),
    };

    await db.collection("bills").insertOne(billData);
    if (rx.prescription) await prescriptions.linkToBill(db, req.user.pharmacy_id, rx.prescription.id, billId);

    // Upsert doctor to pharmacy list
    if (doctor && doctor.trim()) {
      const docName = doctor.trim();
      const docId = uuidv4();
      const docUpsert = await db.collection("doctors").updateOne(
        { pharmacy_id: req.user.pharmacy_id, name: { $regex: new RegExp(`^${docName.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&')}$`, 'i') } },
        {
          $setOnInsert: {
            id: docId,
            pharmacy_id: req.user.pharmacy_id,
            name: docName,
            created_at: new Date().toISOString()
          }
        },
        { upsert: true }
      );
      if (docUpsert.upsertedCount) queueGlobalCheck("doctor", req.user.pharmacy_id, { id: docId, name: docName });
    }

    // If created from a draft bill, cleanup draft record
    if (draft_id) {
      try {
        await db.collection("bill_drafts").deleteOne({
          pharmacy_id: req.user.pharmacy_id,
          $or: [
            { id: draft_id },
            ...(mongoose.Types.ObjectId.isValid(draft_id)
              ? [{ _id: new mongoose.Types.ObjectId(draft_id) }]
              : []),
          ],
        });
      } catch (e) {
        console.error("Failed to cleanup draft bill:", e);
      }
    }

    // Handle Optional Restock / Refill Reminder
    const reminderConfig = req.body.refill_reminder || req.body.restock_reminder;
    if (reminderConfig && (reminderConfig.enabled === true || reminderConfig.enabled === 'true')) {
      try {
        const todayStr = new Date().toISOString().slice(0, 10);
        const bDate = billing_date || todayStr;
        const daysSupply = Math.max(1, parseInt(reminderConfig.days_supply) || 30);
        const remindBeforeDays = parseInt(reminderConfig.remind_before_days) || 5;

        let targetDate = reminderConfig.refill_target_date;
        if (!targetDate) {
          const d = new Date(bDate);
          d.setDate(d.getDate() + daysSupply);
          targetDate = d.toISOString().slice(0, 10);
        }

        let reminderDate = reminderConfig.reminder_date;
        if (!reminderDate) {
          const d = new Date(targetDate);
          d.setDate(d.getDate() - remindBeforeDays);
          reminderDate = d.toISOString().slice(0, 10);
        }

        // Per medicine: units sold, dose per day (decimals, e.g. 0.5) and how many days that lasts
        const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v) * 1000) / 1000 : null);
        const reminderItems = Array.isArray(reminderConfig.items) && reminderConfig.items.length > 0
          ? reminderConfig.items.slice(0, 100).map((i) => ({
              product_name: String(i.product_name || "").slice(0, 200),
              batch_no: i.batch_no || null,
              quantity: num(i.quantity),
              unit_price: num(i.unit_price),
              dose_per_day: num(i.dose_per_day),
              days_supply: parseInt(i.days_supply) || daysSupply,
              // For the restock purchase the reminder turns into
              product_id: i.product_id ? String(i.product_id).slice(0, 80) : null,
              inventory_id: i.inventory_id ? String(i.inventory_id).slice(0, 80) : null,
              units_per_pack: num(i.units_per_pack),
              reorder_units: num(i.reorder_units),
              runs_out_on: /^\d{4}-\d{2}-\d{2}$/.test(i.runs_out_on || "") ? i.runs_out_on : null,
            }))
          : processedItems.map(i => ({
              product_name: i.product_name,
              batch_no: i.batch_no || null,
              quantity: i.quantity,
              unit_price: i.unit_price,
              days_supply: daysSupply,
            }));

        const reminderId = uuidv4();
        await db.collection("reminders").insertOne({
          id: reminderId,
          pharmacy_id: req.user.pharmacy_id,
          customer_id: finalCustomerId || null,
          customer_name: customer_name || "Customer",
          customer_mobile: customer_mobile || null,
          bill_id: billId,
          bill_no: billNo,
          items: reminderItems,
          billing_date: bDate,
          refill_target_date: targetDate,
          reminder_date: reminderDate,
          notes: reminderConfig.notes || `Refill reminder for Bill #${billNo}`,
          is_active: true,
          status: "PENDING",
          notified_at: null,
          completed_at: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });

        // If reminder date is already due today, process immediately
        if (reminderDate <= todayStr) {
          const { checkAndProcessDueReminders } = require("../services/notifications");
          await checkAndProcessDueReminders(db, req.user.pharmacy_id);
        }
      } catch (remErr) {
        console.error("Failed to create refill reminder from bill:", remErr);
      }
    }

    const { _id, ...bill } = billData;
    await logActivity(db, req.user.pharmacy_id, req.user.id, req.user.name, "CREATE", "BILLING", billId, `Created Bill ${billNo} for ₹${totalAmount}`, `/billing`);

    res.status(201).json({ message: "Bill created", id: billId, bill_no: billNo, bill });
  } catch (error) {
    next(error);
  }
});

// GET /api/bills/:bill_id
router.get("/:bill_id", auth, requireSubscription(), async (req, res, next) => {
  try {
    const db = mongoose.connection.db;
    const bill = await db
      .collection("bills")
      .findOne(
        { id: req.params.bill_id, pharmacy_id: req.user.pharmacy_id },
        { projection: { _id: 0 } }
      );

    if (!bill) {
      return res.status(404).json({ detail: "Bill not found" });
    }

    res.json(bill);
  } catch (error) {
    next(error);
  }
});

// PUT /api/bills/:bill_id
router.put("/:bill_id", auth, requireSubscription(), async (req, res, next) => {
  try {
    if (req.access && !req.access.full) {
      const stored = await mongoose.connection.db.collection("bills").findOne({ id: req.params.bill_id, pharmacy_id: req.user.pharmacy_id }, { projection: { created_at: 1, billing_date: 1 } });
      const rule = checkBill(req.access, req.body, stored);
      if (rule) return res.status(rule.status).json(rule.body);
    }
    const extra = billCustomerDetails(req.body);
    if (extra.error) return res.status(400).json(extra.error);
    const formRuleSet = await formRules.load(mongoose.connection.db, req.user.pharmacy_id);
    const customerRule = await billCustomerRule(mongoose.connection.db, req.user.pharmacy_id, req.body, formRuleSet);
    if (customerRule) return res.status(400).json(customerRule);
    const formRule = await billFormRule(mongoose.connection.db, req.user.pharmacy_id, req.body, formRuleSet);
    if (formRule) return res.status(400).json(formRule);
    const walkIn = isWalkIn(req.body);
    const {
      customer_id,
      customer_name,
      customer_mobile,
      customer_email,
      doctor,
      items,
      discount_percent = 0,
      notes,
      is_paid,
      due_date,
      billing_date,
      payment_mode,
      is_advance_paid,
      advance_amount,
      is_credit,
      paid_now,
    } = req.body;

    const db = mongoose.connection.db;

    // Validate payment mode against mandatory settings preference
    const userPrefs = await db.collection("user_settings").findOne({ user_id: req.user.id });
    const preferences = userPrefs?.preferences || {};
    const isModeMandatory = preferences.billing_payment_mode_mandatory === true;

    const isPaidFlag = is_paid === true || is_paid === 'true';
    const isAdvancePaidFlag = is_advance_paid === true || is_advance_paid === 'true';
    const creditFlag = is_credit === undefined ? undefined : is_credit === true || is_credit === "true";
    if (isModeMandatory && (isPaidFlag || isAdvancePaidFlag || (creditFlag && Number(paid_now) > 0)) && (!payment_mode || !["Cash", "UPI", "Card"].includes(payment_mode))) {
      return res.status(400).json({ detail: "Payment mode is mandatory" });
    }

    const bill = await db.collection("bills").findOne({
      id: req.params.bill_id,
      pharmacy_id: req.user.pharmacy_id,
    });

    if (!bill) {
      return res.status(404).json({ detail: "Bill not found" });
    }
    if (hasReturns(bill)) return res.status(409).json({ detail: RETURNED_LOCK, code: "BILL_HAS_RETURNS" });
    if (!Array.isArray(items) || items.length === 0 || items.some((it) => !it || typeof it !== "object" || Array.isArray(it))) {
      return res.status(400).json({ detail: "A bill needs at least one product line" });
    }

    // Udhar "paid now" checks before any stock moves
    if (creditFlag || (creditFlag === undefined && bill.is_credit && !isPaidFlag && !isAdvancePaidFlag)) {
      const hasPaidNow = paid_now !== undefined && paid_now !== null && paid_now !== "";
      if (hasPaidNow && (isNaN(Number(paid_now)) || Number(paid_now) < 0)) {
        return res.status(400).json({ detail: "Paid now can't be negative" });
      }
      const sub = (items || []).reduce((sum, it) => sum + lineAmounts(it).itemTotal, 0);
      const est = Math.round(sub * (1 - (Number(discount_percent) || 0) / 100) * 100) / 100;
      const paidCheck = hasPaidNow ? Number(paid_now) : bill.is_credit ? Number(bill.total_paid) || 0 : 0;
      if (Math.round(paidCheck * 100) / 100 > est) {
        return res.status(400).json({
          detail: `Paid now ₹${paidCheck.toFixed(2)} is more than the bill total ₹${est.toFixed(2)}. Mark it Paid instead.`,
        });
      }
    }

    // Schedule H1: the bill's prescription (or a new one sent with the edit)
    const rx = await prescriptions.checkBillPrescription(
      db,
      req.user.pharmacy_id,
      items || [],
      req.body.prescription_id || bill.prescription?.id,
      bill.id
    );
    if (rx.error) return res.status(rx.error.status).json(rx.error.body);

    /* ---------------- Reverse old inventory ---------------- */

    for (const oldItem of bill.items || []) {
      await returnToStock(db, req.user.pharmacy_id, oldItem);
    }

    /* ---------------- Process new items ---------------- */

    let subtotal = 0;
    let totalProfit = 0;
    const processedItems = [];

    for (const item of items) {
      const { quantity, unitPrice, discountPercent, purchasePrice, itemTotal, itemProfit } = lineAmounts(item);

      subtotal += itemTotal;
      totalProfit += itemProfit;

      const isAdvance = is_advance_paid !== undefined ? is_advance_paid : bill.is_advance_paid;
      let finalDeliveryStatus = "Delivered";
      if (isAdvance) {
        const matchingOld = bill.items?.find(o => o.product_name === item.product_name && o.batch_no === item.batch_no);
        finalDeliveryStatus = matchingOld ? (matchingOld.delivery_status || "Pending") : "Pending";
      }

      const stockDeducted = await takeFromStock(db, req.user.pharmacy_id, item.inventory_id, quantity);

      processedItems.push({
        inventory_id: item.inventory_id || null,
        product_name: item.product_name,
        batch_no: item.batch_no || null,
        hsn_no: item.hsn_no || null,
        expiry_date: item.expiry_date || null,
        quantity,
        units_per_pack: parseInt(item.units_per_pack) || null,
        unit_price: unitPrice,
        purchase_price: purchasePrice,
        discount_percent: discountPercent,
        line_discount: Math.round((quantity * unitPrice - itemTotal) * 100) / 100,
        item_total: itemTotal,
        profit: itemProfit,
        is_manual: !item.inventory_id,
        stock_deducted: stockDeducted,
        cgst: parseFloat(item.cgst) || 0,
        sgst: parseFloat(item.sgst) || 0,
        ...lineMargin(item),
        delivery_status: finalDeliveryStatus,
      });
    }

    /* ---------------- Calculate totals ---------------- */

    const discountAmount = subtotal * (discount_percent / 100);
    let totalAmount = subtotal - discountAmount;
    totalProfit -= discountAmount;
    const roundOff = roundOffOf(totalAmount, preferences);
    totalAmount += roundOff;
    totalProfit += roundOff;

    // 💰 Distribute bill-level discount to individual items proportionally for consistency
    if (discountAmount > 0 && subtotal > 0) {
      processedItems.forEach(item => {
        const itemProportion = item.item_total / subtotal;
        const itemDiscountShare = discountAmount * itemProportion;
        item.item_total -= itemDiscountShare;
        item.profit -= itemDiscountShare;
      });
    }

    const totalCost = processedItems.reduce(
      (sum, i) => sum + i.purchase_price * i.quantity,
      0
    );

    const inventoryBilledQty = processedItems.reduce(
      (sum, item) => (item.is_manual ? sum : sum + item.quantity),
      0
    );

    const negativeBilledQty = processedItems
      .filter((item) => item.is_manual)
      .reduce((sum, item) => sum + item.quantity, 0);

    /* ---------------- Handle customer ---------------- */

    let finalCustomerId = customer_id;

    if (!customer_id && customer_name && !walkIn) {
      finalCustomerId = await customerForBill(db, req.user.pharmacy_id, { name: customer_name, mobile: customer_mobile, email: customer_email });
    }
    await saveCustomerDetails(db, req.user.pharmacy_id, finalCustomerId, extra.details);

    /* ---------------- Adjust customer debt and advance ---------------- */

    // Calculate old active values
    const oldPaid = bill.total_paid !== undefined ? bill.total_paid : (bill.is_paid ? bill.total_amount : (bill.advance_amount || 0));
    let oldDeliveredValue = 0;
    if (bill.is_advance_paid) {
      oldDeliveredValue = (bill.items || []).reduce((sum, i) => i.delivery_status === "Delivered" ? sum + (i.item_total || 0) : sum, 0);
    } else {
      oldDeliveredValue = bill.total_amount;
    }
    const oldDebt = Math.max(0, oldDeliveredValue - oldPaid);
    const oldAdvance = Math.max(0, oldPaid - oldDeliveredValue);

    // Calculate new active values
    let finalIsPaid = is_paid !== undefined ? is_paid : bill.is_paid;
    let finalIsAdvancePaid = is_advance_paid !== undefined ? is_advance_paid : bill.is_advance_paid;
    let finalAdvanceAmount = is_advance_paid !== undefined ? (Number(advance_amount) || 0) : (bill.advance_amount || 0);

    // Udhar (credit): switched on/off in the edit, or kept from the bill
    // unless the edit marks it paid / advance.
    const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
    const finalIsCredit = creditFlag !== undefined ? creditFlag : !!bill.is_credit && !isPaidFlag && !isAdvancePaidFlag;
    let creditPaid = 0;
    let creditPaymentsKept = false;
    if (finalIsCredit) {
      const hasPaidNow = paid_now !== undefined && paid_now !== null && paid_now !== "";
      creditPaid = Math.min(r2(totalAmount), hasPaidNow ? r2(paid_now) : bill.is_credit ? r2(bill.total_paid) : 0);
      creditPaymentsKept = !!bill.is_credit && creditPaid === r2(bill.total_paid);
      finalIsAdvancePaid = false;
      finalAdvanceAmount = 0;
      finalIsPaid = creditPaid >= r2(totalAmount);
    }

    // A credit bill that stays on credit keeps the part-payments already
    // recorded against it; editing items must not wipe them.
    const keepRecordedPayments = !finalIsCredit && !finalIsPaid && !finalIsAdvancePaid && !bill.is_paid && !bill.is_advance_paid && (Number(bill.total_paid) || 0) > 0;
    const recordedPaid = keepRecordedPayments ? Number(bill.total_paid) || 0 : 0;
    if (keepRecordedPayments && recordedPaid >= totalAmount) finalIsPaid = true;

    const newPaid = finalIsCredit ? creditPaid : keepRecordedPayments ? recordedPaid : finalIsPaid ? totalAmount : (finalIsAdvancePaid ? finalAdvanceAmount : 0);
    let newDeliveredValue = 0;
    if (finalIsAdvancePaid) {
      newDeliveredValue = processedItems.reduce((sum, i) => i.delivery_status === "Delivered" ? sum + (i.item_total || 0) : sum, 0);
    } else {
      newDeliveredValue = totalAmount;
    }
    const newDebt = Math.max(0, newDeliveredValue - newPaid);
    const newAdvance = Math.max(0, newPaid - newDeliveredValue);

    // Deltas
    const deltaDebt = newDebt - oldDebt;
    const deltaAdvance = newAdvance - oldAdvance;

    if (bill.customer_id && bill.customer_id !== finalCustomerId) {
      // Customer changed
      await db.collection("customers").updateOne(
        { id: bill.customer_id },
        { $inc: { total_debt: -oldDebt, total_advance: -oldAdvance } }
      );
      if (finalCustomerId) {
        await db.collection("customers").updateOne(
          { id: finalCustomerId },
          { $inc: { total_debt: newDebt, total_advance: newAdvance } }
        );
      }
    } else if (finalCustomerId) {
      await db.collection("customers").updateOne(
        { id: finalCustomerId },
        { $inc: { total_debt: deltaDebt, total_advance: deltaAdvance } }
      );
    }

    /* ---------------- Update bill ---------------- */

    let finalPayments = bill.payments || [];
    if (finalIsCredit) {
      if (!creditPaymentsKept) {
        finalPayments = creditPaid > 0
          ? [{ amount: creditPaid, payment_mode: payment_mode || bill.payment_mode || "Cash", paid_at: new Date().toISOString(), note: "Paid (bill edited, rest on udhar)" }]
          : [];
      }
    } else if (keepRecordedPayments) {
      // unchanged
    } else if (finalIsPaid) {
      finalPayments = [{ amount: totalAmount, payment_mode: payment_mode || bill.payment_mode || "Cash", paid_at: new Date().toISOString() }];
    } else if (finalIsAdvancePaid) {
      if (finalPayments.length === 0 && finalAdvanceAmount > 0) {
        finalPayments = [{ amount: finalAdvanceAmount, payment_mode: payment_mode || bill.payment_mode || "Cash", paid_at: new Date().toISOString() }];
      } else if (finalPayments.length > 0 && finalAdvanceAmount !== bill.advance_amount) {
        finalPayments[0] = { ...finalPayments[0], amount: finalAdvanceAmount };
      }
    } else {
      finalPayments = [];
    }

    // Short-book marks live on the stored lines; the edit form doesn't send them
    for (const item of processedItems) {
      const old = (bill.items || []).find((o) => o.short_book && o.product_name === item.product_name && (o.batch_no || null) === (item.batch_no || null));
      if (old) item.short_book = old.short_book;
    }

    const updates = {
      customer_id: finalCustomerId || null,
      customer_name: customer_name || "Walk-in",
      customer_mobile: customer_mobile || null,
      customer_email: customer_email || null,
      billing_date: billing_date || bill.billing_date,
      items: processedItems,
      subtotal,
      discount_percent,
      discount_amount: discountAmount,
      round_off: roundOff,
      grand_total: totalAmount,
      total_amount: totalAmount,
      total_cost: totalCost,
      profit: totalProfit,
      margin_status: marginStatus(totalProfit),
      inventory_billed_qty: inventoryBilledQty,
      negative_billed_qty: negativeBilledQty,
      is_paid: finalIsPaid,
      is_advance_paid: finalIsAdvancePaid,
      advance_amount: finalAdvanceAmount,
      total_paid: newPaid,
      payments: finalPayments,
      is_credit: finalIsCredit,
      credit_amount: finalIsCredit ? Math.max(0, r2(totalAmount - newPaid)) : 0,
      delivery_status: finalIsAdvancePaid 
        ? (processedItems.every(i => i.delivery_status === "Delivered") 
          ? "Delivered" 
          : (processedItems.some(i => i.delivery_status === "Delivered") ? "Partially Delivered" : "Pending"))
        : "Delivered",
      due_date: due_date || null,
      payment_date: finalIsPaid ? new Date().toISOString() : null,
      payment_mode: payment_mode || null,
      notes: notes || null,
      doctor: doctor || null,
      updated_at: new Date().toISOString(),
    };

    // Calculate Edit History Changes
    const changes = [];
    const compareField = (fieldName, label, formatter = (v) => v) => {
      const oldVal = bill[fieldName];
      const newVal = updates[fieldName];
      const normalizedOld = (oldVal === undefined || oldVal === null) ? "" : oldVal;
      const normalizedNew = (newVal === undefined || newVal === null) ? "" : newVal;
      if (normalizedOld !== normalizedNew) {
        changes.push({
          field: fieldName,
          old_value: formatter(oldVal),
          new_value: formatter(newVal),
          description: `Changed ${label} from "${formatter(oldVal) || "none"}" to "${formatter(newVal) || "none"}"`
        });
      }
    };

    compareField("customer_name", "Customer Name");
    compareField("customer_mobile", "Customer Mobile");
    compareField("doctor", "Doctor");
    compareField("discount_percent", "Discount %", (v) => v !== undefined && v !== null ? `${v}%` : "0%");
    compareField("grand_total", "Grand Total", (v) => v !== undefined && v !== null ? `₹${Number(v).toFixed(2)}` : "₹0.00");
    compareField("is_paid", "Payment Status", (v) => v ? "Paid" : "Unpaid");
    compareField("is_advance_paid", "Is Advance Paid", (v) => v ? "Yes" : "No");
    compareField("is_credit", "Udhar", (v) => v ? "Yes" : "No");
    compareField("total_paid", "Amount Paid", (v) => `₹${(Number(v) || 0).toFixed(2)}`);
    compareField("advance_amount", "Advance Amount", (v) => v !== undefined && v !== null ? `₹${Number(v).toFixed(2)}` : "₹0.00");
    compareField("payment_mode", "Payment Mode");
    compareField("due_date", "Due Date", (v) => v ? new Date(v).toLocaleDateString() : "");
    compareField("billing_date", "Billing Date", (v) => v ? new Date(v).toLocaleDateString() : "");

    // Items Comparison
    const oldItemsMap = {};
    const oldCounts = {};
    (bill.items || []).forEach(item => {
      const pId = item.inventory_id || item.product_name;
      oldCounts[pId] = (oldCounts[pId] || 0) + 1;
      const key = `${pId}_${oldCounts[pId]}`;
      oldItemsMap[key] = item;
    });

    const newItemsMap = {};
    const newCounts = {};
    processedItems.forEach(item => {
      const pId = item.inventory_id || item.product_name;
      newCounts[pId] = (newCounts[pId] || 0) + 1;
      const key = `${pId}_${newCounts[pId]}`;
      newItemsMap[key] = item;
    });

    const itemChanges = [];
    processedItems.forEach(item => {
      const pId = item.inventory_id || item.product_name;
      const count = newCounts[pId] || 0;
      const key = `${pId}_${count}`;
      const oldItem = oldItemsMap[key];
      if (!oldItem) {
        itemChanges.push(`Added item ${item.product_name} (Qty: ${item.quantity})`);
      } else {
        const changesList = [];
        
        const checkItemField = (oldField, newField, label, formatter = (v) => v) => {
          const oldVal = oldItem[oldField];
          const newVal = item[newField];
          const normalizedOld = (oldVal === undefined || oldVal === null) ? "" : String(oldVal).trim();
          const normalizedNew = (newVal === undefined || newVal === null) ? "" : String(newVal).trim();
          if (normalizedOld !== normalizedNew) {
            changesList.push(`${label}: ${formatter(oldVal) || "none"} -> ${formatter(newVal) || "none"}`);
          }
        };

        if (parseInt(oldItem.quantity) !== parseInt(item.quantity)) {
          changesList.push(`Qty: ${oldItem.quantity} -> ${item.quantity}`);
        }

        checkItemField("batch_no", "batch_no", "Batch");
        checkItemField("expiry_date", "expiry_date", "Expiry");
        checkItemField("cgst", "cgst", "CGST", (v) => `${v}%`);
        checkItemField("sgst", "sgst", "SGST", (v) => `${v}%`);
        checkItemField("discount_percent", "discount_percent", "Discount", (v) => `${v}%`);

        const oldPrice = oldItem.unit_price || 0;
        const newPrice = item.unit_price || 0;
        if (parseFloat(oldPrice).toFixed(2) !== parseFloat(newPrice).toFixed(2)) {
          changesList.push(`Rate: ₹${parseFloat(oldPrice).toFixed(2)} -> ₹${parseFloat(newPrice).toFixed(2)}`);
        }

        if (changesList.length > 0) {
          itemChanges.push(`Updated item ${item.product_name} (${changesList.join(", ")})`);
        }
      }
    });

    // Lines taken off the bill are kept in its history, so they can be put back
    const removedItems = [];
    (bill.items || []).forEach(item => {
      const pId = item.inventory_id || item.product_name;
      const key = `${pId}_${oldCounts[pId] || 1}`;
      if (!newItemsMap[key]) {
        itemChanges.push(`Removed item ${item.product_name} (Qty: ${item.quantity})`);
        const { short_book, ...kept } = item;
        removedItems.push(kept);
      }
    });

    if (itemChanges.length > 0) {
      changes.push({
        field: "items",
        description: itemChanges.join("; ")
      });
    }

    if (changes.length > 0) {
      const historyEntry = {
        updated_at: new Date().toISOString(),
        updated_by_id: req.user.id,
        updated_by_name: req.user.name,
        updated_by_avatar: req.user.image_url || null,
        changes: changes,
        ...(removedItems.length ? { removed_items: removedItems } : {}),
      };
      updates.history = [...(bill.history || []), historyEntry];
    }

    updates.has_schedule_h1 = rx.h1.length > 0;
    updates.schedule_h1_items = rx.h1;
    // A bill that no longer has H1 lines keeps the prescription it had
    if (rx.prescription) updates.prescription = rx.prescription;
    updates.prescription_pending = rx.h1.length > 0 && !(rx.prescription || bill.prescription);
    updates.schedule_lines = rx.schedules;

    await db
      .collection("bills")
      .updateOne({ id: req.params.bill_id }, { $set: updates });
    if (rx.prescription && rx.prescription.id !== bill.prescription?.id) {
      await prescriptions.linkToBill(db, req.user.pharmacy_id, rx.prescription.id, bill.id);
      // Replaced: the old file goes
      if (bill.prescription?.id) {
        await prescriptions.removeById(db, req.user.pharmacy_id, bill.prescription.id).catch((err) => console.error("Prescription cleanup failed:", err.message));
      }
    }

    // Upsert doctor to pharmacy list
    if (doctor && doctor.trim()) {
      const docName = doctor.trim();
      const docId = uuidv4();
      const docUpsert = await db.collection("doctors").updateOne(
        { pharmacy_id: req.user.pharmacy_id, name: { $regex: new RegExp(`^${docName.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&')}$`, 'i') } },
        {
          $setOnInsert: {
            id: docId,
            pharmacy_id: req.user.pharmacy_id,
            name: docName,
            created_at: new Date().toISOString()
          }
        },
        { upsert: true }
      );
      if (docUpsert.upsertedCount) queueGlobalCheck("doctor", req.user.pharmacy_id, { id: docId, name: docName });
    }
      
    await logActivity(db, req.user.pharmacy_id, req.user.id, req.user.name, "UPDATE", "BILLING", req.params.bill_id, `Updated Bill ${bill.bill_no}`, `/billing`);

    const updated = await db
      .collection("bills")
      .findOne({ id: req.params.bill_id }, { projection: { _id: 0 } });

    res.json({ message: "Bill updated", bill: updated });
  } catch (error) {
    next(error);
  }
});

// DELETE /api/bills/:bill_id
router.delete(
  "/:bill_id",
  auth,
  requireSubscription(),
  async (req, res, next) => {
    try {
      const { restore_inventory } = req.query;
      const db = mongoose.connection.db;

      const bill = await db.collection("bills").findOne({
        id: req.params.bill_id,
        pharmacy_id: req.user.pharmacy_id,
      });

      if (!bill) {
        return res.status(404).json({ detail: "Bill not found" });
      }
      const rule = checkBill(req.access, null, bill);
      if (rule) return res.status(rule.status).json(rule.body);
      if (hasReturns(bill)) {
        return res.status(409).json({ detail: "Items on this bill have been returned, so it can't be deleted. Cancel its sales returns (in Returns) first.", code: "BILL_HAS_RETURNS" });
      }

      // Restore inventory if requested
      if (restore_inventory === "true") {
        for (const item of bill.items || []) {
          await returnToStock(db, req.user.pharmacy_id, item);
        }
      }

      // Update customer debt and advance
      if (bill.customer_id) {
        const totalPaid = bill.total_paid !== undefined ? bill.total_paid : (bill.is_paid ? bill.total_amount : (bill.advance_amount || 0));
        let deliveredValue = 0;
        if (bill.is_advance_paid) {
          deliveredValue = (bill.items || []).reduce((sum, i) => i.delivery_status === "Delivered" ? sum + (i.item_total || 0) : sum, 0);
        } else {
          deliveredValue = bill.total_amount;
        }
        const activeDebt = Math.max(0, deliveredValue - totalPaid);
        const activeAdvance = Math.max(0, totalPaid - deliveredValue);

        await db
          .collection("customers")
          .updateOne(
            { id: bill.customer_id },
            { $inc: { total_debt: -activeDebt, total_advance: -activeAdvance } }
          );
      }

      await db.collection("bills").deleteOne({ id: req.params.bill_id });
      await prescriptions.removeForBill(db, req.user.pharmacy_id, req.params.bill_id).catch((err) => console.error("Prescription cleanup failed:", err.message));
      await logActivity(db, req.user.pharmacy_id, req.user.id, req.user.name, "DELETE", "BILLING", req.params.bill_id, `Deleted Bill ${bill.bill_no}`, `/billing`);
      res.json({
        message: "Bill deleted",
        inventory_restored: restore_inventory === "true",
      });
    } catch (error) {
      next(error);
    }
  }
);

// POST /api/bills/:bill_id/mark-paid
router.post(
  "/:bill_id/mark-paid",
  auth,
  requireSubscription(),
  async (req, res, next) => {
    try {
      const db = mongoose.connection.db;

      const bill = await db.collection("bills").findOne({
        id: req.params.bill_id,
        pharmacy_id: req.user.pharmacy_id,
      });

      if (!bill) {
        return res.status(404).json({ detail: "Bill not found" });
      }

      if (bill.is_paid) {
        return res.status(400).json({ detail: "Bill already paid" });
      }

      const grandTotal = bill.grand_total || bill.total_amount || 0;
      const oldPaid = bill.total_paid !== undefined ? bill.total_paid : (bill.is_paid ? grandTotal : (bill.advance_amount || 0));
      let oldDeliveredValue = 0;
      if (bill.is_advance_paid) {
        oldDeliveredValue = (bill.items || []).reduce((sum, i) => i.delivery_status === "Delivered" ? sum + (i.item_total || 0) : sum, 0);
      } else {
        oldDeliveredValue = grandTotal;
      }
      const oldDebt = Math.max(0, oldDeliveredValue - oldPaid);
      const oldAdvance = Math.max(0, oldPaid - oldDeliveredValue);

      // Fully paid updates
      const newPaid = grandTotal;
      const newDebt = 0;
      const settled = Math.round((grandTotal - oldPaid) * 100) / 100;
      const newAdvance = Math.max(0, newPaid - oldDeliveredValue);

      const deltaDebt = newDebt - oldDebt;
      const deltaAdvance = newAdvance - oldAdvance;

      if (bill.customer_id) {
        await db.collection("customers").updateOne(
          { id: bill.customer_id },
          { $inc: { total_debt: deltaDebt, total_advance: deltaAdvance } }
        );
      }

      // Keep the payment history complete: the amount that settled the bill
      // is a payment too (earlier money paid becomes the first entry)
      const paidAt = new Date().toISOString();
      const mode = ["Cash", "UPI", "Card"].includes(req.body?.payment_mode) ? req.body.payment_mode : bill.payment_mode && bill.payment_mode !== "none" ? bill.payment_mode : "Cash";
      let paymentsList = bill.payments || [];
      if (paymentsList.length === 0 && oldPaid > 0) {
        paymentsList = [{ amount: oldPaid, payment_mode: bill.payment_mode || "Cash", paid_at: bill.created_at || bill.billing_date || paidAt }];
      }
      if (settled > 0) paymentsList = [...paymentsList, { amount: settled, payment_mode: mode, paid_at: paidAt, by: req.user.name || null }];

      await db
        .collection("bills")
        .updateOne(
          { id: req.params.bill_id },
          { $set: { is_paid: true, total_paid: newPaid, paid_at: paidAt, payment_date: paidAt, payments: paymentsList, ...(settled > 0 ? { payment_mode: mode } : {}) } }
        );
      
      await logActivity(db, req.user.pharmacy_id, req.user.id, req.user.name, "UPDATE", "BILLING", req.params.bill_id, `Marked Bill ${bill.bill_no} as Paid`, `/billing`);

      res.json({ message: "Bill marked as paid" });
    } catch (error) {
      next(error);
    }
  }
);

// POST /api/bills/:bill_id/pdf
router.post(
  "/:bill_id/pdf",
  auth,
  requireSubscription(),
  async (req, res, next) => {
    try {
      const db = mongoose.connection.db;

      const bill = await db.collection("bills").findOne({
        id: req.params.bill_id,
        pharmacy_id: req.user.pharmacy_id,
      });

      if (!bill) {
        return res.status(404).json({ detail: "Bill not found" });
      }

      const pharmacyDoc = await db
        .collection("pharmacies")
        .findOne({ id: req.user.pharmacy_id }, { projection: { _id: 0 } });

      const pharmacy = pharmacyDoc ? {
        id: pharmacyDoc.id || null,
        name: pharmacyDoc.name || "",
        location: pharmacyDoc.location || "",
        license_no: pharmacyDoc.license_no || "",
        years_old: pharmacyDoc.years_old || null,
        logo_url: pharmacyDoc.logo_url || null,
        contact: pharmacyDoc.contact || "",
        pan: pharmacyDoc.pan || "",
        bank_name: pharmacyDoc.bank_name || "",
        bank_ifsc: pharmacyDoc.bank_ifsc || "",
        bank_acc_no: pharmacyDoc.bank_acc_no || "",
        bank_holder: pharmacyDoc.bank_holder || "",
        upi_id: pharmacyDoc.upi_id || "",
        gst_no: pharmacyDoc.gst_no || "",
        bill_terms: pharmacyDoc.bill_terms || null,
        created_at: pharmacyDoc.created_at || null
      } : {
        id: null,
        name: "",
        location: "",
        license_no: "",
        years_old: null,
        logo_url: null,
        contact: "",
        pan: "",
        bank_name: "",
        bank_ifsc: "",
        bank_acc_no: "",
        bank_holder: "",
        upi_id: "",
        gst_no: ""
      };

      // Generate PDF (upi_qr: true/false = with/without the UPI payment QR)
      const upiQr = req.body?.upi_qr === undefined ? undefined : req.body.upi_qr === true || req.body.upi_qr === "true";
      if (upiQr && !String(pharmacyDoc?.upi_id || "").trim()) {
        return res.status(400).json({ detail: "Add your UPI ID in Settings to put a payment QR on bills", code: "NO_UPI_ID" });
      }
      const format = req.body?.format;
      if (format !== undefined && !FORMATS.includes(format)) {
        return res.status(400).json({ detail: "Unknown PDF format" });
      }
      if (bill.schedule_h1_items === undefined || bill.schedule_lines === undefined) {
        bill.schedule_lines = await scheduleLines(db, req.user.pharmacy_id, bill.items || []);
        if (bill.schedule_h1_items === undefined) bill.schedule_h1_items = bill.schedule_lines.filter((l) => l.schedule === "H1").map((l) => l.product_name);
      }
      // Terms changed while making this PDF: kept on the bill for every later copy
      // (a list, [] for none; null goes back to the pharmacy's default)
      let termsUpdate = null;
      if (req.body && Object.prototype.hasOwnProperty.call(req.body, "terms")) {
        const t = billTerms.clean(req.body.terms);
        if (t.error) return res.status(400).json({ detail: t.error, code: "TERMS_INVALID" });
        if (t.points === null) {
          delete bill.terms;
          termsUpdate = { $unset: { terms: "" } };
        } else {
          bill.terms = t.points;
          termsUpdate = { $set: { terms: t.points } };
        }
      }
      const pdfBuffer = await generateBillPDF(invoicedView(bill), pharmacy, { upiQr, format });
      if (termsUpdate) await db.collection("bills").updateOne({ id: req.params.bill_id, pharmacy_id: req.user.pharmacy_id }, termsUpdate);

      // Upload to R2
      const key = `bills/${req.user.pharmacy_id}/${bill.bill_no}${format && format !== LEGACY_FORMAT ? `-${format}` : ""}.pdf`;
      const pdfUrl = await uploadToR2(key, pdfBuffer, "application/pdf");

      // Update bill with PDF URL
      await db
        .collection("bills")
        .updateOne({ id: req.params.bill_id }, { $set: { pdf_url: pdfUrl } });

      // With and without QR share one file name: make the browser fetch this one
      res.json({ pdf_url: `${pdfUrl}${pdfUrl.includes("?") ? "&" : "?"}v=${Date.now()}`, upi_qr: !!upiQr });
    } catch (error) {
      next(error);
    }
  }
);

// POST /api/bills/:bill_id/share {phone?} - WhatsApp: expiring PDF link,
// ready message, and the wa.me link when the number is valid
router.post("/:bill_id/share", auth, requireSubscription(), async (req, res, next) => {
  try {
    const db = mongoose.connection.db;
    const bill = await db.collection("bills").findOne({ id: req.params.bill_id, pharmacy_id: req.user.pharmacy_id }, { projection: { _id: 0 } });
    if (!bill) return res.status(404).json({ detail: "Bill not found" });
    const pharmacy = await db.collection("pharmacies").findOne({ id: req.user.pharmacy_id }, { projection: { _id: 0, name: 1, upi_id: 1 } });

    const link = await billShare.getOrCreateLink(db, { bill, pharmacyId: req.user.pharmacy_id, userId: req.user.id });
    const url = `${billShare.publicBase(req)}/api/public/bill/${link.token}`;
    const message = billShare.buildMessage({ bill, pharmacy, url, expiresAt: link.expires_at });
    const raw = req.body?.phone !== undefined ? req.body.phone : bill.customer_mobile;
    const phone = billShare.normalizeMobile(raw);
    res.json({
      url,
      expires_at: link.expires_at,
      message,
      phone,
      phone_given: String(raw || "").trim(),
      wa_url: phone ? `https://wa.me/${phone}?text=${encodeURIComponent(message)}` : null,
    });
    logActivity(db, req.user.pharmacy_id, req.user.id, req.user.name, "SHARE", "BILLING", bill.id, `Shared bill ${bill.bill_no}${phone ? ` with +${phone}` : ""}`, "/billing").catch(() => {});
  } catch (error) {
    next(error);
  }
});

// DELETE /api/bills/:bill_id/share - stop every shared link of this bill
router.delete("/:bill_id/share", auth, requireSubscription(), async (req, res, next) => {
  try {
    const db = mongoose.connection.db;
    const bill = await db.collection("bills").findOne({ id: req.params.bill_id, pharmacy_id: req.user.pharmacy_id }, { projection: { id: 1 } });
    if (!bill) return res.status(404).json({ detail: "Bill not found" });
    res.json({ revoked: await billShare.revokeLinks(db, { billId: bill.id, pharmacyId: req.user.pharmacy_id }) });
  } catch (error) {
    next(error);
  }
});

// POST /api/bills/:bill_id/email
router.post(
  "/:bill_id/email",
  auth,
  requireSubscription(),
  async (req, res, next) => {
    try {
      const db = mongoose.connection.db;

      const bill = await db.collection("bills").findOne({
        id: req.params.bill_id,
        pharmacy_id: req.user.pharmacy_id,
      });

      if (!bill) {
        return res.status(404).json({ detail: "Bill not found" });
      }

      if (!bill.customer_email) {
        return res.status(400).json({ detail: "Customer email not available" });
      }

      let pdfUrl = bill.pdf_url;

      // Generate PDF if not exists
      if (!pdfUrl) {
        const pharmacyDoc = await db
          .collection("pharmacies")
          .findOne({ id: req.user.pharmacy_id }, { projection: { _id: 0 } });

        const pharmacy = pharmacyDoc ? {
          id: pharmacyDoc.id || null,
          name: pharmacyDoc.name || "",
          location: pharmacyDoc.location || "",
          license_no: pharmacyDoc.license_no || "",
          years_old: pharmacyDoc.years_old || null,
          logo_url: pharmacyDoc.logo_url || null,
          contact: pharmacyDoc.contact || "",
          pan: pharmacyDoc.pan || "",
          bank_name: pharmacyDoc.bank_name || "",
          bank_ifsc: pharmacyDoc.bank_ifsc || "",
          bank_acc_no: pharmacyDoc.bank_acc_no || "",
          bank_holder: pharmacyDoc.bank_holder || "",
          upi_id: pharmacyDoc.upi_id || "",
          gst_no: pharmacyDoc.gst_no || "",
          created_at: pharmacyDoc.created_at || null
        } : {
          id: null,
          name: "",
          location: "",
          license_no: "",
          years_old: null,
          logo_url: null,
          contact: "",
          pan: "",
          bank_name: "",
          bank_ifsc: "",
          bank_acc_no: "",
          bank_holder: "",
          upi_id: "",
          gst_no: ""
        };

        const pdfBuffer = await generateBillPDF(invoicedView(bill), pharmacy);
        const key = `bills/${req.user.pharmacy_id}/${bill.bill_no}.pdf`;
        pdfUrl = await uploadToR2(key, pdfBuffer, "application/pdf");

        await db
          .collection("bills")
          .updateOne({ id: req.params.bill_id }, { $set: { pdf_url: pdfUrl } });
      }

      // Send email
      const sent = await sendBillEmail(
        bill.customer_email,
        bill.customer_name,
        bill.bill_no,
        pdfUrl,
        bill.total_amount,
        { pharmacyName: pharmacyDoc?.name || "Pharmacy Store" }
      );

      if (!sent) {
        return res.status(500).json({ detail: "Failed to send email" });
      }

      res.json({ message: "Email sent successfully" });
    } catch (error) {
      next(error);
    }
  }
);

// POST /api/bills/:bill_id/record-payment
router.post(
  "/:bill_id/record-payment",
  auth,
  requireSubscription(),
  async (req, res, next) => {
    try {
      const db = mongoose.connection.db;
      const { amount } = req.body;
      // "Advance": paid from the customer's advance credit.
      // keep_extra: more than the due was paid; the rest becomes advance credit.
      const payment_mode = ["Cash", "UPI", "Card", "Advance"].includes(req.body.payment_mode) ? req.body.payment_mode : "Cash";
      const keepExtra = req.body.keep_extra === true || req.body.keep_extra === "true";

      let paymentAmount = Number(amount);
      if (isNaN(paymentAmount) || paymentAmount <= 0) {
        return res.status(400).json({ detail: "Invalid payment amount" });
      }

      const bill = await db.collection("bills").findOne({
        id: req.params.bill_id,
        pharmacy_id: req.user.pharmacy_id,
      });

      if (!bill) {
        return res.status(404).json({ detail: "Bill not found" });
      }

      const grandTotal = bill.grand_total || bill.total_amount || 0;
      const currentPaid = bill.total_paid !== undefined ? bill.total_paid : (bill.is_paid ? grandTotal : (bill.advance_amount || 0));
      const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
      const remainingUnpaid = r2(Math.max(0, grandTotal - currentPaid));

      if (remainingUnpaid <= 0) {
        return res.status(400).json({ detail: "This bill is already fully paid" });
      }
      let extra = 0;
      if (keepExtra && r2(paymentAmount) > remainingUnpaid) {
        if (!bill.customer_id) return res.status(400).json({ detail: "Pick a customer on the bill to keep the extra as advance" });
        if (payment_mode === "Advance") return res.status(400).json({ detail: "Pay from advance up to the amount due" });
        extra = r2(paymentAmount - remainingUnpaid);
        paymentAmount = remainingUnpaid;
      }
      let customerDoc = null;
      if (payment_mode === "Advance") {
        customerDoc = bill.customer_id ? await db.collection("customers").findOne({ id: bill.customer_id, pharmacy_id: req.user.pharmacy_id }, { projection: { advance_credit: 1 } }) : null;
        const credit = r2(customerDoc?.advance_credit || 0);
        if (credit <= 0) return res.status(400).json({ detail: "This customer has no advance to use" });
        if (r2(paymentAmount) > credit) return res.status(400).json({ detail: `Only ₹${credit.toFixed(2)} advance is left. Enter ₹${credit.toFixed(2)} or less.`, advance_left: credit });
      }
      if (r2(paymentAmount) > remainingUnpaid) {
        return res.status(400).json({
          detail: `Only ₹${remainingUnpaid.toFixed(2)} is due on this bill (₹${r2(grandTotal).toFixed(2)} total, ₹${r2(currentPaid).toFixed(2)} paid). Enter ₹${remainingUnpaid.toFixed(2)} or less.`,
          remaining: remainingUnpaid,
        });
      }

      // Calculate old debt/advance
      let oldDeliveredValue = 0;
      if (bill.is_advance_paid) {
        oldDeliveredValue = (bill.items || []).reduce((sum, i) => i.delivery_status === "Delivered" ? sum + (i.item_total || 0) : sum, 0);
      } else {
        oldDeliveredValue = grandTotal;
      }
      const oldDebt = Math.max(0, oldDeliveredValue - currentPaid);
      const oldAdvance = Math.max(0, currentPaid - oldDeliveredValue);

      // New paid amount. In rupees and paise: a last instalment that clears
      // the balance marks the bill paid even after float rounding
      const newPaid = r2(currentPaid + paymentAmount);
      const isPaid = newPaid >= r2(grandTotal);

      // New debt/advance
      const newDebt = Math.max(0, oldDeliveredValue - newPaid);
      const newAdvance = Math.max(0, newPaid - oldDeliveredValue);

      const deltaDebt = newDebt - oldDebt;
      const deltaAdvance = newAdvance - oldAdvance;

      if (bill.customer_id) {
        await db.collection("customers").updateOne(
          { id: bill.customer_id },
          { $inc: { total_debt: deltaDebt, total_advance: deltaAdvance } }
        );
      }

      let paymentsList = bill.payments || [];
      if (paymentsList.length === 0 && currentPaid > 0) {
        paymentsList = [
          {
            amount: currentPaid,
            payment_mode: bill.payment_mode || "Cash",
            paid_at: bill.created_at || bill.billing_date || new Date().toISOString()
          }
        ];
      }
      const paidAt = new Date().toISOString();
      paymentsList.push({
        amount: r2(paymentAmount),
        payment_mode: payment_mode || "Cash",
        paid_at: paidAt,
        by: req.user.name || null,
        ...(extra > 0 ? { extra_to_advance: extra } : {}),
      });

      // Advance credit moves: used for this bill, or the extra kept
      if (bill.customer_id && (payment_mode === "Advance" || extra > 0)) {
        const delta = payment_mode === "Advance" ? -r2(paymentAmount) : extra;
        await db.collection("customers").updateOne(
          { id: bill.customer_id, pharmacy_id: req.user.pharmacy_id },
          {
            $inc: { advance_credit: delta },
            $push: {
              advance_ledger: {
                $each: [{ id: uuidv4(), type: delta < 0 ? "used" : "extra", amount: Math.abs(delta), payment_mode: payment_mode === "Advance" ? "Advance" : payment_mode, bill_id: bill.id, bill_no: bill.bill_no, at: paidAt, by: req.user.name || null }],
                $slice: -500,
              },
            },
          }
        );
      }

      await db.collection("bills").updateOne(
        { id: req.params.bill_id },
        { 
          $set: { 
            total_paid: newPaid,
            is_paid: isPaid,
            payment_date: new Date().toISOString(),
            payment_mode: payment_mode || bill.payment_mode,
            payments: paymentsList
          } 
        }
      );

      await logActivity(db, req.user.pharmacy_id, req.user.id, req.user.name, "UPDATE", "BILLING", req.params.bill_id, `Recorded payment of ₹${paymentAmount} for Bill ${bill.bill_no}`, `/billing`);

      res.json({ message: extra > 0 ? `Payment recorded; ₹${extra.toFixed(2)} kept as advance` : "Payment recorded successfully", total_paid: newPaid, is_paid: isPaid, kept_as_advance: extra });
    } catch (error) {
      next(error);
    }
  }
);

// POST /api/bills/:bill_id/update-delivery
router.post(
  "/:bill_id/update-delivery",
  auth,
  requireSubscription(),
  async (req, res, next) => {
    try {
      const db = mongoose.connection.db;
      const { items_delivery } = req.body; // Array of { item_index: number, delivery_status: "Pending" | "Delivered" }

      const bill = await db.collection("bills").findOne({
        id: req.params.bill_id,
        pharmacy_id: req.user.pharmacy_id,
      });

      if (!bill) {
        return res.status(404).json({ detail: "Bill not found" });
      }
      if (hasReturns(bill)) return res.status(409).json({ detail: RETURNED_LOCK, code: "BILL_HAS_RETURNS" });

      const grandTotal = bill.grand_total || bill.total_amount || 0;
      const currentPaid = bill.total_paid !== undefined ? bill.total_paid : (bill.is_paid ? grandTotal : (bill.advance_amount || 0));

      // Calculate old stats
      let oldDeliveredValue = 0;
      if (bill.is_advance_paid) {
        oldDeliveredValue = (bill.items || []).reduce((sum, i) => i.delivery_status === "Delivered" ? sum + (i.item_total || 0) : sum, 0);
      } else {
        oldDeliveredValue = grandTotal;
      }
      const oldDebt = Math.max(0, oldDeliveredValue - currentPaid);
      const oldAdvance = Math.max(0, currentPaid - oldDeliveredValue);

      // Update bill items
      const updatedItems = [...bill.items];
      items_delivery.forEach(({ item_index, delivery_status }) => {
        if (updatedItems[item_index]) {
          updatedItems[item_index].delivery_status = delivery_status;
          if (delivery_status === "Delivered") {
            updatedItems[item_index].delivered_at = new Date().toISOString();
          } else {
            delete updatedItems[item_index].delivered_at;
          }
        }
      });

      // Calculate new stats
      const newDeliveredValue = updatedItems.reduce((sum, i) => i.delivery_status === "Delivered" ? sum + (i.item_total || 0) : sum, 0);
      const newDebt = Math.max(0, newDeliveredValue - currentPaid);
      const newAdvance = Math.max(0, currentPaid - newDeliveredValue);

      const deltaDebt = newDebt - oldDebt;
      const deltaAdvance = newAdvance - oldAdvance;

      if (bill.customer_id) {
        await db.collection("customers").updateOne(
          { id: bill.customer_id },
          { $inc: { total_debt: deltaDebt, total_advance: deltaAdvance } }
        );
      }

      const allDelivered = updatedItems.every(i => i.delivery_status === "Delivered");
      const someDelivered = updatedItems.some(i => i.delivery_status === "Delivered");
      const overallDeliveryStatus = allDelivered ? "Delivered" : (someDelivered ? "Partially Delivered" : "Pending");

      await db.collection("bills").updateOne(
        { id: req.params.bill_id },
        { 
          $set: { 
            items: updatedItems,
            delivery_status: overallDeliveryStatus
          } 
        }
      );

      await logActivity(db, req.user.pharmacy_id, req.user.id, req.user.name, "UPDATE", "BILLING", req.params.bill_id, `Updated delivery status of Bill ${bill.bill_no} to ${overallDeliveryStatus}`, `/billing`);

      res.json({ message: "Delivery status updated successfully", delivery_status: overallDeliveryStatus });
    } catch (error) {
      next(error);
    }
  }
);

// POST /api/bills/match-inventory - Smart batch-first inventory matching for billing
// POST /api/bills/match-inventory - map scanned lines to stock (batch first, then name)
router.post("/match-inventory", auth, requireSubscription(), async (req, res, next) => {
  try {
    const { items } = req.body;
    if (!Array.isArray(items) || items.length === 0) {
      return res.json({ success: true, matches: [] });
    }
    const db = mongoose.connection.db;
    const matches = await Promise.all(
      items.slice(0, 100).map(async (item) => {
        const scanned = {
          product_name: String(item?.product_name || item?.name || "").trim(),
          batch_no: String(item?.batch_no || item?.batch || "").trim(),
        };
        const m = await matchForBilling(db, req.user.pharmacy_id, scanned);
        const hit = m.match_type !== "negative_billing" ? m.matched_item : null;
        return {
          scanned_name: scanned.product_name,
          scanned_batch: scanned.batch_no,
          match_type: m.match_type,
          confidence: m.confidence,
          batch_match: hit && m.match_type.startsWith("batch") ? { ...hit, type: m.match_type } : null,
          exact_name_match: hit && m.match_type === "name_matched" ? { ...hit, type: "name_exact" } : null,
          matched_item: m.matched_item,
          suggestions: [
            ...(hit ? [{ ...hit, score: m.confidence, is_batch_match: m.match_type.startsWith("batch"), is_high_confidence: true }] : []),
            ...m.alternatives.map((a) => ({ ...a, score: 50, is_high_confidence: false })),
          ],
        };
      })
    );
    res.json({ success: true, matches });
  } catch (error) {
    next(error);
  }
});

// POST /api/bills/scan-product - read a pack photo and map it to stock
router.post("/scan-product", auth, requireSubscription(), acceptImages(6), scanForBilling);

module.exports = router;
