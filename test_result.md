#====================================================================================================
# START - Testing Protocol - DO NOT EDIT OR REMOVE THIS SECTION
#====================================================================================================

# THIS SECTION CONTAINS CRITICAL TESTING INSTRUCTIONS FOR BOTH AGENTS
# BOTH MAIN_AGENT AND TESTING_AGENT MUST PRESERVE THIS ENTIRE BLOCK

# Communication Protocol:
# If the `testing_agent` is available, main agent should delegate all testing tasks to it.
#
# You have access to a file called `test_result.md`. This file contains the complete testing state
# and history, and is the primary means of communication between main and the testing agent.
#
# Main and testing agents must follow this exact format to maintain testing data. 
# The testing data must be entered in yaml format Below is the data structure:
# 
## user_problem_statement: {problem_statement}
## backend:
##   - task: "Task name"
##     implemented: true
##     working: true  # or false or "NA"
##     file: "file_path.py"
##     stuck_count: 0
##     priority: "high"  # or "medium" or "low"
##     needs_retesting: false
##     status_history:
##         -working: true  # or false or "NA"
##         -agent: "main"  # or "testing" or "user"
##         -comment: "Detailed comment about status"
##
## frontend:
##   - task: "Task name"
##     implemented: true
##     working: true  # or false or "NA"
##     file: "file_path.js"
##     stuck_count: 0
##     priority: "high"  # or "medium" or "low"
##     needs_retesting: false
##     status_history:
##         -working: true  # or false or "NA"
##         -agent: "main"  # or "testing" or "user"
##         -comment: "Detailed comment about status"
##
##   - task: "Plans on the feature tree: Basic (no AI), admin access per pharmacy, custom package codes, set end date"
##     implemented: true
##     working: true
##     file: "backend-node/services/access/features.js, backend-node/services/access/entitlements.js, backend-node/middleware/auth.js, backend-node/services/billing/{pricing,orders,promos,subscriptions,invoices}.js, backend-node/routes/{billing,desktop,credits,assistant,auth}.js, admin-backend/routes/{access,pricing,promos,subscriptions,users}.js, frontend/src/lib/features.js, frontend/src/components/access/FeatureLocked*.jsx, frontend/src/pages/UpgradePage.jsx, admin-frontend/src/components/{FeatureTree,PharmacyAccessDrawer,PromoGeneratorModal,SubscriptionActionDrawer}.jsx"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: true
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "Tested on the desktop harness: test/plans.test.js 18/18 (cloud routes + admin routes, Cashfree stubbed), test/access.test.js 5/5 (offline desktop), api 16/16, docdb 15/15, salesReturns 3/3, coverage check, both web builds; browser check of Basic upgrade prompt, upgrade page, package code, admin access drawer."
##   - task: "Settings, Forms & bills: required fields per pharmacy; bill PDF terms; logo fills its box"
##     implemented: true
##     working: true
##     file: "backend-node/utils/formRules.js, backend-node/utils/billTerms.js, backend-node/routes/{pharmacy,bills,purchases,suppliers,auth}.js, backend-node/services/pdf.js, backend-node/services/pdfFormats.js, frontend/src/components/settings/FormsSettings.jsx, frontend/src/components/billing/BillPdfTerms.jsx, frontend/src/pages/{BillingPage,PurchasesPage,SuppliersPage,SettingsPage}.jsx"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: true
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "desktop/test/forms.test.js 7/7 (rules on bills, purchases, suppliers; terms limits, per-bill terms, all 5 paper sizes); full test:api 45/45, docdb + salesReturns 18/18; PDFs rendered and inspected (A4, A5, A5 wide + terms page, 80mm); browser: Settings tab saves both, PDF dialog edits terms and keeps them on the bill, mobile shows Optional."
## metadata:
##   created_by: "main_agent"
##   version: "1.0"
##   test_sequence: 0
##   run_ui: false
##
## test_plan:
##   current_focus:
##     - "Auth hardening: staged signup, hashed OTPs, rotating refresh tokens, lockouts, forgot password"
##     - "Pharmacy-level subscriptions, admin-managed pricing, promo/discount codes, free trial, Cashfree checkout"
##     - "Task name 1"
##     - "Task name 2"
##   stuck_tasks:
##     - "Task name with persistent issues"
##   test_all: false
##   test_priority: "high_first"  # or "sequential" or "stuck_first"
##
## agent_communication:
##     -agent: "main"  # or "testing" or "user"
##     -message: "Communication message between agents"

# Protocol Guidelines for Main agent
#
# 1. Update Test Result File Before Testing:
#    - Main agent must always update the `test_result.md` file before calling the testing agent
#    - Add implementation details to the status_history
#    - Set `needs_retesting` to true for tasks that need testing
#    - Update the `test_plan` section to guide testing priorities
#    - Add a message to `agent_communication` explaining what you've done
#
# 2. Incorporate User Feedback:
#    - When a user provides feedback that something is or isn't working, add this information to the relevant task's status_history
#    - Update the working status based on user feedback
#    - If a user reports an issue with a task that was marked as working, increment the stuck_count
#    - Whenever user reports issue in the app, if we have testing agent and task_result.md file so find the appropriate task for that and append in status_history of that task to contain the user concern and problem as well 
#
# 3. Track Stuck Tasks:
#    - Monitor which tasks have high stuck_count values or where you are fixing same issue again and again, analyze that when you read task_result.md
#    - For persistent issues, use websearch tool to find solutions
#    - Pay special attention to tasks in the stuck_tasks list
#    - When you fix an issue with a stuck task, don't reset the stuck_count until the testing agent confirms it's working
#
# 4. Provide Context to Testing Agent:
#    - When calling the testing agent, provide clear instructions about:
#      - Which tasks need testing (reference the test_plan)
#      - Any authentication details or configuration needed
#      - Specific test scenarios to focus on
#      - Any known issues or edge cases to verify
#
# 5. Call the testing agent with specific instructions referring to test_result.md
#
# IMPORTANT: Main agent must ALWAYS update test_result.md BEFORE calling the testing agent, as it relies on this file to understand what to test next.

#====================================================================================================
# END - Testing Protocol - DO NOT EDIT OR REMOVE THIS SECTION
#====================================================================================================



#====================================================================================================
# Testing Data - Main Agent and testing sub agent both should log testing data below this section
#====================================================================================================

## user_problem_statement: "Duplicate product entries in inventory when batch details change. Need unique product grouping in search/billing suggestions, inline batch dropdown selection in billing, and an inventory merge feature to safely consolidate existing duplicates without breaking history."
## backend:
##   - task: "Product catalog lookup/creation in Purchases"
##     implemented: true
##     working: true
##     file: "backend-node/routes/purchases.js"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: false
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "Synchronizes products table during purchase creation/edit and links batches by product_id."
##   - task: "Purchase discount, scheme integration & PDF layout"
##     implemented: true
##     working: true
##     file: "backend-node/routes/purchases.js"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: false
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "Computes unit cost price factoring in discount and free scheme items, stocks total quantity in inventory, and generates PDF containing DISC% and SCHEME columns, with optimized column widths to prevent header wrapping."
##   - task: "Grouped medicine search and suggestions"
##     implemented: true
##     working: true
##     file: "backend-node/routes/medicines.js"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: false
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "Groups inventory matching items by product name, sum stock quantities, and return a nested batches array. Passed automated tests successfully."
##   - task: "Inventory Batch Merge API"
##     implemented: true
##     working: true
##     file: "backend-node/routes/inventory.js"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: false
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "Handles merging multiple inventory records, consolidating duplicate batches, updating purchases and bills tables nested records, rewriting deleted inventory IDs, and cleaning up unused products. Passed automated integration tests successfully."
##   - task: "Indexed medicine search (global catalogue n-grams + tenant indexes)"
##     implemented: true
##     working: true
##     file: "backend-node/services/search/medicineSearch.js, backend-node/routes/medicines.js, backend-node/routes/inventory.js"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: true
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "Replaced case-insensitive regex scans of global_medicines (~750ms, full index scan of 409K keys) with precomputed edge n-gram keys and {s_name_grams, rank_score} indexes (2-17ms). Tenant inventory/products searches are token-based and bounded by new pharmacy_id compound indexes, ensured at startup. Removed the 15-minute cache of tenant results so stock in search results is always live; only the static global layer is cached. Verified end to end on a copy of prod global_medicines: /api/medicines/search and /api/inventory/search, multi-word in any order, typos, batch-number lookup, stable pagination, text-index fallback when the catalogue is not backfilled."
##   - task: "Auth hardening: staged signup, hashed OTPs, rotating refresh tokens, lockouts, forgot password"
##     implemented: true
##     working: true
##     file: "backend-node/routes/auth.js, backend-node/services/auth/*, backend-node/middleware/auth.js, backend-node/routes/users.js, backend-node/routes/settings.js"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: true
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "Signup is staged in pending_registrations until the emailed OTP is verified. OTPs are HMAC-hashed, 5 attempts, 60s resend cooldown, 5/hour, never returned in responses. Access token 15m in memory; refresh token httpOnly cookie on /api/auth, rotated each use with reuse detection. Per-IP rate limits + per-account lockout (5 failures/15m). zod validation on every auth body (blocks NoSQL operator injection and markup). Forgot/reset password via OTP revokes all sessions. Staff invites fixed (were unverifiable) and IDOR on DELETE /users fixed. 48/48 local abuse tests pass."
##   - task: "Pharmacy-level subscriptions, admin-managed pricing, promo/discount codes, free trial, Cashfree checkout"
##     implemented: true
##     working: true
##     file: "backend-node/services/billing/*, backend-node/routes/billing.js, backend-node/routes/webhook.js, backend-node/services/cron.js, backend-node/scripts/migrations/2026_10_billing.js"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: true
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "Subscriptions live on pharmacies.subscription (staff inherit). Prices from the plans collection + global offer (admin panel); server-side quotes only. ACCESS and DISCOUNT promo codes with atomic reservation. 7-day trial once per pharmacy via internal trial code + email. Checkout -> payment_orders snapshot -> Cashfree order; webhook (raw body, verified signature), return-page confirm and 10-min reconcile all call one idempotent finalizeOrder. Upgrade credits unused paid days. Cron jobs use Mongo leases. Requires the migration script before deploy. Verified: 41 billing tests incl. real sandbox orders, 11 paid-path tests, 6-step real sandbox UPI payment (PENDING->PAID->activated)."
##   - task: "Admin: pricing, offers, trial settings, promo types, subscription extend/end/grant"
##     implemented: true
##     working: true
##     file: "admin-backend/routes/pricing.js, admin-backend/routes/subscriptions.js, admin-backend/routes/promos.js"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: true
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "Superadmin-only pricing writes; all subscription actions audited in admin_audit_log. 36/36 admin e2e tests on a migrated copy of dev data."
##   - task: "Returns & Expiry: shared return-note engine with stock, purchase and dues consistency"
##     implemented: true
##     working: true
##     file: "backend-node/services/returns/notes.js, backend-node/routes/returns.js, backend-node/routes/expiry.js, backend-node/routes/inventory.js, backend-node/routes/purchases.js"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: true
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "One router factory for /api/returns and /api/expiry (same endpoints). Units leave sellable stock when a note is created (partial returns supported; was: whole batch zeroed only at settlement) and go back exactly on delete. Expiry: move-batch moves expired units off the shelf into expired_quantity (expiry list), restore-batch undoes; notes take from the list first. Batches get returned_quantity and a readable stock_status (In Stock, Expired, Expired · In Expiry List, Expired · In Return Note, Expired & Returned, Expired · Partly Returned, Marked for Return, In Return Note, Returned, Partly Returned). Note lines link to the purchase lines they came from (purchase items: return_refs, returned_units, status Return Pending / Returned / Expiry Return Pending / Expired & Returned; purchase: has_returns, returned_units, returned_value; purchase edits keep the links). Credit: refund modes or 'Adjust against dues' (applied FIFO to the supplier's unpaid purchases as 'Return credit' payments; capped by what is owed). Guards: units <= available, whole units, no duplicate batch, supplier must exist, expired batches only via Expiry and vice versa, no overpayment, no delete/back-to-draft once a payment exists, settled is final, Mark settled writes the remainder as a ledger entry. Unique note numbers after deletes; activity log fixed (was called with wrong arguments). Legacy notes (no stock_v2) settle by their own units instead of zeroing. '-' / '' expiry no longer counted as expired. Verified: 52 API checks + legacy settle check on local Mongo replica set."
##   - task: "Voice typing: Groq Whisper speech-to-text, metered in AI credits"
##     implemented: true
##     working: true
##     file: "backend-node/services/assistant/stt.js, backend-node/routes/assistant.js, backend-node/services/assistant/limits.js, backend-node/services/credits/config.js, backend-node/services/credits/policy.js, admin-backend/services/credits/config.js"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: true
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "POST /api/assistant/transcribe (16 kHz WAV phrase; mode live = whisper-large-v3-turbo, final = whisper-large-v3; lang auto = English/Hinglish in Roman script, hi = Devanagari; never language=en because Whisper then translates Hindi). Prompt carries a style sample, the pharmacy's in-stock medicine names and the text said before. Drops no-speech segments and known silence hallucinations. GET /transcribe/status (credits + key) before the mic opens; POST /transcribe/finish charges the whole dictation once (ref stt:<session>, task dictation, label 'Voice typing (Ns)'); a sweeper charges sessions left open > 2 min. Billed per second (10 s minimum per request) via model_prices (input = USD per 1M seconds: large-v3 30.84, turbo 11.12). Rate limit ASSISTANT_STT_PER_MIN (90). Verified with real Groq calls: Hindi/Hinglish/English clips, closed session 409, bad audio, auth; a 13 s two-phrase dictation = 8 calls, 1.5 credits."
##   - task: "UPI QR for any amount + assistant tool"
##     implemented: true
##     working: true
##     file: "backend-node/utils/upi.js, backend-node/routes/pharmacy.js, backend-node/services/assistant/tools/app.js, backend-node/services/assistant/agents.js"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: true
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "upi_id already existed on the pharmacy; now validated on save (name@psp). GET /api/pharmacy/upi-qr?amount=&note= returns upi://pay?pa=…&pn=…&am=…&cu=INR[&tn=] (@ kept raw for app compatibility) + PNG QR; amounts ₹1-₹1,00,000, 2 decimals, ₹ and commas accepted. Assistant tool upi_payment_qr (billing + app agents) emits a qr block; missing/bad UPI ID -> card with Open Settings (admins). Verified: 15 API checks; QR decoded with the browser BarcodeDetector; 'generate a QR for ₹250' in chat."
##   - task: "Send bill on WhatsApp with secure expiring PDF link"
##     implemented: true
##     working: true
##     file: "backend-node/services/billShare.js, backend-node/routes/bills.js, backend-node/routes/public.js, backend-node/server.js"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: true
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "Existing bill PDFs were permanent public R2 URLs with a guessable key, so not shared. POST /api/bills/:id/share {phone?}: random 128-bit token in bill_shares (BILL_SHARE_DAYS, default 30; reused while > 7 days left; TTL index), message (bill no, date, items, total, paid/due, UPI ID when due, link + validity), normalized number (+91/91/0 prefixes, 6-9 start, +country kept) and wa.me link. DELETE /api/bills/:id/share revokes. GET /api/public/bill/:token renders the current PDF (no login, 30/min/IP, noindex; expired/revoked -> 410 page, deleted bill -> 410). Link base: SHARE_BASE_URL, else BACKEND_URL, else request host. Verified: 16 API checks."
##   - task: "Support queries (app + admin)"
##     implemented: true
##     working: true
##     file: "backend-node/routes/support.js, admin-backend/routes/support.js, admin-backend/server.js"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: true
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "support_tickets (SUP-00001 numbering via counters). App /api/support: list with open/resolved counts, unread count, create (category bug/question/feature/billing/other, title >= 5, details >= 10, 10 per pharmacy per hour, page + browser info attached), read (clears unread), reply (reopens resolved), resolve. Works without an active subscription. Admin /api/support (requireAdminAuth, dev/prod by header): consolidated list across pharmacies with status/category/priority/search/unread filters and counts, open (pharmacy info, clears admin unread), reply (sets Replied + user unread + SUPPORT_REPLY notification with deep link) or internal note (hidden from the pharmacy), status/priority. Verified: 23 end-to-end checks across both backends."
##   - task: "50-50 Launch Offer section + 50-day codes (admin)"
##     implemented: true
##     working: true
##     file: "admin-backend/services/offerLeads.js, admin-backend/routes/offerLeads.js, admin-backend/routes/users.js, admin-backend/services/email.js, admin-frontend/src/pages/OfferLeadsPage.jsx, admin-frontend/src/pages/UsersPage.jsx"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: true
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "Reads the website's 50-50 registrations (krishna_consultation.offerleads via OFFER_LEADS_MONGO_URL, read-only, 1-min cache). Admin /api/offer-leads: list with follow-up state (admin_leads, lead ids 'offer:<_id>', so the normal note/status/connect endpoints and LeadNotesModal work), stage NOT_SENT / CODE_READY / CODE_SENT / REGISTERED (DavaDesk user with same email or mobile) / ACTIVATED (code redeemed; plan, days left, last login). POST /:id/code: single-use 50-day ACCESS code FIFTY-XXXXXX (source OFFER_5050, plan default AGENTIC, must be applied within 30 days by default), reused while unused, regenerate cancels the old one, no new code after activation; returns an email draft (code, steps with the env's register link, misuse warnings). POST /:id/send: sends the reviewed draft via Brevo (must contain the active code; test=true sends to the signed-in admin); logged on the lead + audit log. Users API tags offer_5050 and filter=OFFER_5050. Dev and prod each keep their own codes/follow-ups (per-env DB); registrations come from the same website DB. Verified: 25 checks on a local stack incl. real redemption in the app (50 days AGENTIC) and the Users filter; UI checked in the browser."
##   - task: "Refill reminder: dose-based date calculation"
##     implemented: true
##     working: true
##     file: "frontend/src/lib/refill.js, frontend/src/pages/BillingPage.jsx, backend-node/routes/bills.js"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: true
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "Per medicine in the reminder: dose per day (chips ½/1/2/3 or typed: 0.5, ½, 1½, 1 1/2) or days it lasts (syrups etc.). Days = floor(units ÷ dose); the medicine that runs out first sets the dates; reminder = run-out minus 1 day (≤7 days supply), 2 (≤30), 3 (≤60), 5 (longer), never before tomorrow. Auto mode follows doses/qty/billing date; presets or editing dates switch to custom with 'Use recommended' to go back. Reminder items store dose_per_day, days_supply, runs_out_on (sanitized server-side). Reminder state now resets after a bill. Verified: math unit tests (15 @1/day -> run out day 15, remind day 13; 15 @½ -> 30 days; 10 @1.5 -> 6), API stores 0.5 dose, browser check of auto/custom."
##   - task: "Short book"
##     implemented: true
##     working: true
##     file: "backend-node/routes/shortbook.js, backend-node/routes/bills.js, backend-node/server.js, frontend/src/pages/ShortBookPage.jsx, frontend/src/pages/BillingPage.jsx, frontend/src/components/DashboardLayout.jsx, frontend/src/App.js"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: true
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "/api/shortbook (list with stock on hand + last supplier, add from a bill line or by hand, edit qty/unit/notes/status pending->ordered->received, reopen, delete). One open entry per medicine (partial unique index): adding again merges quantity (packs/units converted via pack size) and keeps every source bill. Bill lines get a short_book mark (kept across bill edits, cleared on delete). Billing: 'Short book' button per item in an expanded bill (pre-filled with packs sold) -> green badge. Top nav 'Short Book' (Alt/⌥+O), tabs To order/Ordered/Received/All, search, inline qty edit, 'Copy order list' grouped by supplier for WhatsApp. Verified: 24 API checks incl. merge, conversion, tenancy, bill edit; UI checked in the browser."
##   - task: "Item QR labels (Purchases) + scan to bill"
##     implemented: true
##     working: true
##     file: "backend-node/services/itemLabels.js, backend-node/routes/purchases.js, backend-node/routes/inventory.js, frontend/src/components/ItemQr.jsx, frontend/src/pages/PurchasesPage.jsx, frontend/src/pages/BillingPage.jsx"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: true
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "POST /api/purchases/:id/labels {lines:[{line,copies}], layout a4_65|roll_50x25|roll_38x25, skip} -> label PDF at exact mm sizes (QR + name on 2 lines, batch, expiry, MRP/unit, pharmacy). QR = DD1|<inventory id>|batch|YYYY-MM|mrp|name (ECC L, 37 modules). Purchases: QR icon per purchase (row key L) and 'Print' per item; copies default to packs incl. free; layout remembered. GET /api/inventory/by-code resolves a label (pharmacy-scoped; flags expired/returned). Billing: a QR scanner typing into the product search (Enter) adds the batch line, keeps whatever the row had, and focuses quantity; 'Scan item QR' camera dialog (BarcodeDetector, jsqr fallback, manual box); the same batch twice focuses its quantity instead of a duplicate. Verified: printed QR decoded from the PDF, API checks, browser scan into empty/filled rows."
##   - task: "Bill PDF with / without UPI QR"
##     implemented: true
##     working: true
##     file: "backend-node/services/pdf.js, backend-node/routes/bills.js, frontend/src/pages/BillingPage.jsx"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: true
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "POST /api/bills/:id/pdf {upi_qr}: true = QR for the amount due (bill total if paid), false = none, omitted = old behaviour (QR while due). 400 NO_UPI_ID when asked without a UPI ID. Returned URL gets ?v= so the browser doesn't show the cached other version. Billing: PDF button opens a With UPI QR / Without QR choice (remembered); same choice in the post-save PDF prompt; tab opened inside the click. Verified by decoding the QR from generated PDFs (paid/due x with/without/default)."
##   - task: "Return / expiry note PDF"
##     implemented: true
##     working: true
##     file: "backend-node/services/returnNotePdf.js, backend-node/services/returns/notes.js, frontend/src/components/returns/ReturnNotesPage.jsx"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: true
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "GET /api/returns/:id/pdf and /api/expiry/:id/pdf: A5-landscape note in the purchase/bill frame (pharmacy + supplier header, items with batch/exp/units/packs/rate/MRP/amount/source purchase invoice, remarks, credit value/received/due, handed-over and supplier signatures, page numbers). Returns/Expiry print buttons open it (replaces the HTML print)."
## frontend:
##   - task: "Billing page batch selection dropdown"
##     implemented: true
##     working: true
##     file: "frontend/src/pages/BillingPage.jsx"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: false
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "Renders batch dropdown for inventory items, automatically selects earliest expiry in stock (FEFO), updates pricing and totals dynamically on batch change, and handles loading batches during edit bill."
##   - task: "Inventory page merge selection UI"
##     implemented: true
##     working: true
##     file: "frontend/src/pages/InventoryPage.jsx"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: false
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "Added checkboxes for multi-select, a Merge Selected button, and a merge configuration Dialog with warning details."
##   - task: "Revamped Purchases items input table & math sync"
##     implemented: true
##     working: true
##     file: "frontend/src/pages/PurchasesPage.jsx"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: false
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "Redesigned items table to 9 columns, synchronized CGST/SGST, and auto-adjusted Rate per Pack when total is overridden."
##   - task: "Batch Dropdown Pagination UI and Supplier Name info"
##     implemented: true
##     working: true
##     file: "frontend/src/pages/BillingPage.jsx"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: false
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "Displays supplier name in each batch item inside the dropdown and limits displayed items to 10 by default, offering a Show More button to load subsequent batches without closing the dropdown."
##   - task: "Database-Level Skip/Limit Pagination"
##     implemented: true
##     working: true
##     file: "backend-node/routes/inventory.js"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: false
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "Replaced in-memory slicing pagination with MongoDB native skip() and limit() cursor operations, adding pagination response fields to both the list and search endpoints."
##   - task: "Product Catalog Details Popup Dialog"
##     implemented: true
##     working: true
##     file: "frontend/src/pages/InventoryPage.jsx"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: false
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "Provides a premium modal to view all associated inventory batches of a product catalog card on click, including batch numbers, expiry dates, quantities, prices, supplier names, and status badges."
##   - task: "Catalog Merge Option inside Details Popup"
##     implemented: true
##     working: true
##     file: "frontend/src/pages/InventoryPage.jsx"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: false
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "Added a sub-merge form toggle inside the details popup letting users select other catalog products, fetches their respective batch IDs, and merges all items in a single transaction under the target product."
##   - task: "Auth pages, in-memory session, redesigned Upgrade + payment result pages"
##     implemented: true
##     working: true
##     file: "frontend/src/App.js, frontend/src/pages/{LoginPage,RegisterPage,ForgotPasswordPage,UpgradePage,PaymentSuccessPage}.jsx"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: true
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "Verified in browser against local backend: register with validation, OTP step with cooldown, auto sign-in, upgrade page with admin-set offer/trial/prices, live discount re-pricing, order summary, Cashfree sandbox redirect, payment result polling -> dashboard, session restore from cookie, logout, forgot password."
##   - task: "Admin Pricing & Subscriptions pages, promo generator types"
##     implemented: true
##     working: true
##     file: "admin-frontend/src/pages/{PricingPage,SubscriptionsPage,PromoCodesPage}.jsx"
##     stuck_count: 0
##     priority: "medium"
##     needs_retesting: true
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "Rendered against migrated dev copy; builds pass."
##   - task: "Returns & Expiry pages (shared ReturnNotesPage)"
##     implemented: true
##     working: true
##     file: "frontend/src/components/returns/ReturnNotesPage.jsx, frontend/src/pages/ReturnsPage.jsx, frontend/src/pages/ExpiryPage.jsx, frontend/src/pages/InventoryPage.jsx, frontend/src/pages/PurchasesPage.jsx"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: true
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "How-it-works steps, clearer statuses (Draft · not handed over / Handed over · credit due / Part credited / Returned & settled), stock tab with server stock_status, Mark expired (single + bulk), Return, Undo, picker per supplier with 'all suppliers' option, units capped at what is available, editable credit rate, 'already handed over' option, note detail with progress, purchase links, ledger incl. dues adjustments, Record credit dialog (refund vs adjust against dues, live validation), AlertDialog confirms, printable note via hidden iframe. Inventory batch cards show the same statuses, expiry-list and returned units. Purchases list shows a Returns chip and per-line return badges with units."
##   - task: "Voice typing in the assistant (no auto-send)"
##     implemented: true
##     working: true
##     file: "frontend/src/components/assistant/useDictation.js, frontend/src/components/assistant/useVoice.js, frontend/src/pages/AssistantPage.jsx, frontend/src/components/assistant/Credits.jsx"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: true
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "Mic starts live transcription at once and keeps going until the user stops (mic button, Enter or Esc); text lands in the box (appended to anything typed) for review; nothing is sent automatically. Live level ring, finishing spinner, Aa / हि script toggle, credit hint, 3-minute cap. Falls back to the browser recognizer (also without auto-send) when there are no credits or Whisper is unavailable; mic-blocked errors handled. Verified in the browser with a fake mic stream (two phrases with a pause): live text, finals replacing previews, no message sent."
##   - task: "UPI QR dialog (Settings, Billing, chat)"
##     implemented: true
##     working: true
##     file: "frontend/src/components/UpiQr.jsx, frontend/src/pages/SettingsPage.jsx, frontend/src/pages/BillingPage.jsx, frontend/src/components/assistant/Blocks.jsx"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: true
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "Settings: UPI ID validation + Generate QR. Billing: UPI QR button (Alt+Q) and per-bill QR for the amount due. Chat qr block. Download PNG and print; missing UPI ID guides admins to Settings."
##   - task: "Send on WhatsApp in Billing"
##     implemented: true
##     working: true
##     file: "frontend/src/components/ShareBillWhatsApp.jsx, frontend/src/pages/BillingPage.jsx"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: true
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "One click when the bill has a valid mobile (tab opened inside the click so pop-up blockers allow it); otherwise a dialog with +91 number field, validation and an editable message, Copy message."
##   - task: "Help & Support page + admin Support Queries page"
##     implemented: true
##     working: true
##     file: "frontend/src/pages/SupportPage.jsx, frontend/src/components/DashboardLayout.jsx, frontend/src/App.js, admin-frontend/src/pages/SupportPage.jsx, admin-frontend/src/App.jsx, admin-frontend/src/components/Sidebar.jsx, admin-frontend/src/api.js"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: true
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "App: user menu + phone More sheet entry with unread badge, Open/Resolved/All tabs, report form, conversation, mark resolved, deep link /support?ticket=. Admin: sidebar entry with unread badge, filters, list + thread (two panes on desktop, bottom drawer on phones), reply / internal note, status + priority."
##   - task: "Keyboard shortcut layer (Marg-style)"
##     implemented: true
##     working: true
##     file: "frontend/src/lib/shortcuts.js, frontend/src/components/shortcuts/Shortcuts.jsx, frontend/src/components/DashboardLayout.jsx, frontend/src/pages/BillingPage.jsx, frontend/src/pages/PurchasesPage.jsx, frontend/src/index.css"
##     stuck_count: 0
##     priority: "high"
##     needs_retesting: true
##     status_history:
##       - working: true
##         agent: "main"
##         comment: "One layer: open dialog (Cmd/Ctrl+Enter or Alt+Enter presses its Save, Esc closes) > page shortcuts > global. Fixes: Alt+S on Billing/Purchases used to open Suppliers instead of saving; Alt+A toggled the activity panel instead of adding a line (activity moved to Alt+L); Purchases AI autofill moved from Alt+I (Inventory) to Alt+G; assistant moved from Ctrl/Cmd+J (browser Downloads) to Alt+J; Esc no longer discards a bill with items without asking. Global: Alt+H/B/P/I/S/C/E/R/Y/, navigation, Alt+N new on the current page (else new bill), Alt+K or / search, Alt+L activity, ? or Alt+/ help. Lists: Tab to a row, arrows/Home/End, Enter opens, row letters (bills: E edit, P PDF, W WhatsApp, Q QR, M mark paid, Del delete; purchases E/P/Del; return notes H/C/P/Del). Letters matched by physical key (Mac Option works); Mac shows ⌥ ⌘, others Alt/Ctrl; Firefox also accepts Alt+Shift+letter. Hold Alt for badges on buttons; non-modal help panel with search; hints hidden on touch screens. After saving a bill, focus returns to New Bill."
## metadata:
##   created_by: "main_agent"
##   version: "1.4"
##   test_sequence: 5
##   run_ui: false
## test_plan:
##   current_focus:
##     - "Plans on the feature tree: Basic (no AI), admin access per pharmacy, custom package codes, set end date"
##     - "Indexed medicine search (global catalogue n-grams + tenant indexes)"
##     - "Product catalog lookup/creation in Purchases"
##     - "Grouped medicine search and suggestions"
##     - "Inventory Batch Merge API"
##     - "Billing page batch selection dropdown"
##     - "Inventory page merge selection UI"
##     - "Batch Dropdown Pagination UI and Supplier Name info"
##     - "Database-Level Skip/Limit Pagination"
##     - "Product Catalog Details Popup Dialog"
##     - "Catalog Merge Option inside Details Popup"
##     - "Purchase discount, scheme integration & PDF layout"
##     - "Revamped Purchases items input table & math sync"
##     - "Returns & Expiry: shared return-note engine with stock, purchase and dues consistency"
##     - "Returns & Expiry pages (shared ReturnNotesPage)"
##     - "Voice typing: Groq Whisper speech-to-text, metered in AI credits"
##     - "Voice typing in the assistant (no auto-send)"
##     - "UPI QR for any amount + assistant tool"
##     - "Send bill on WhatsApp with secure expiring PDF link"
##     - "Support queries (app + admin)"
##     - "Keyboard shortcut layer (Marg-style)"
##     - "50-50 Launch Offer section + 50-day codes (admin)"
##     - "Refill reminder: dose-based date calculation"
##     - "Short book"
##     - "Item QR labels (Purchases) + scan to bill"
##     - "Bill PDF with / without UPI QR"
##     - "Return / expiry note PDF"
##   stuck_tasks: []
##   test_all: true
##   test_priority: "high_first"
## agent_communication:
##   - agent: "main"
##     message: "Successfully implemented discount percentage and scheme quantity math calculations, revamped the purchases table layout into a clean 9-column format, fixed the missing JSX conditional closing tags syntax error, successfully verified build compile, and passed integration calculations unit test."
##   - agent: "main"
##     message: "Medicine search re-architected for speed: new services/search (normalize, medicineSearch, indexes). Global catalogue needs a one-time backfill per database: node backend-node/scripts/search/backfill_global_medicines.js. Response shapes of /medicines/search and /inventory/search are unchanged; please retest Purchases item search and Billing product search, including batch-number search and stock shown immediately after a sale."
##   - agent: "main"
##     message: "Auth + billing redesign. Run backend-node/scripts/migrations/2026_10_billing.js (--dry-run first) on each environment BEFORE deploying the new backend. Everyone is signed out once (new token format). Retest: signup/OTP/login/forgot password, free trial, staff invite + staff access, upgrade page with offers and codes, Cashfree checkout + return page, admin Pricing/Subscriptions/Promo pages."
##   - agent: "main"
##     message: "Inventory/Purchase/Billing stock integrity (services/stock.js). Purchase edit now applies per-batch differences: price/expiry/GST edits work after partial sales; reducing below sold units returns 409 STOCK_CONSUMED with details. Purchase delete: GET /purchases/:id/stock-impact preview; delete_inventory=true refused if stock sold, new delete_inventory=unsold removes only shelf stock. Bill lines record stock_deducted so edit/delete give back exactly what was taken (negative billing no longer inflates stock). Bill line totals computed server-side (qty x MRP less discount); bill edits keep recorded part-payments; bill numbers in IST and unique per pharmacy. New bill PDF (MRP, pack/loose qty, per-line discount, totals breakdown, savings, GST included, real UPI QR). Inventory search fix: 'dolo 650mg' now matches 'Dolo 650mg'. Retest: purchase edit/delete after a sale, bill create/edit/delete stock, oversell then delete, credit bill part-payment then edit, bill PDF, Purchases suggestion groups, Billing customer filter."
##   - agent: "main"
##     message: "AI scanning rebuilt (services/ai/*). Node-only Gemini client (default GEMINI_SCAN_MODEL=gemini-3.5-flash, fallback GEMINI_FALLBACK_MODEL=gemini-2.5-flash, thinking minimal, JSON schema, retries + request hedging). Images resized once (sharp), duplicates dropped, results cached 15 min. Purchase scans queued to the Node worker (WORKER_CONCURRENCY, GEMINI_JOBS_PER_MIN) with images in the job, long-poll status (?wait=1). Billing /bills/scan-product inline: batch (exact, then OCR look-alikes, name must agree) -> name (brand+strength, earliest valid batch) -> negative billing; returns the product's sellable batches. Limits via Redis: SCAN_USER_PER_MIN (30), SCAN_PHARMACY_PER_DAY (1500), SCAN_PHARMACY_INFLIGHT (5). Invoice scan now reads pack size, free qty, discount, GST, invoice date, supplier GSTIN. New UI: ScannerPage, BillingScannerPage, BillingScannerModal (now opened from the new-bill form). Retest: scan packs/invoice on a phone, create purchase from invoice, billing scan -> open bill/draft, modal add-to-bill."
##   - agent: "main"
##     message: "DavaDesk AI assistant (replaces /api/chat + AgentWidget). Backend services/assistant: router (gemini-3.1-flash-lite) picks one of 7 micro-agents (purchase, billing, inventory, customer, supplier, app, medi) and the language (en/hinglish/hi); each agent runs a native Gemini function-calling loop (ASSISTANT_MODEL, default gemini-3.5-flash) over pharmacy-scoped read tools, streamed over SSE (POST /api/assistant/chat). Writes are drafts/confirm cards; Save/confirm buttons execute server-side through the app's own API with single-use nonces and a per-chat Redis lock. Chats in assistant_conversations/assistant_messages with 30-day TTL. Limits: ASSISTANT_USER_PER_MIN (20), ASSISTANT_PHARMACY_PER_DAY (2000). Frontend: full-screen /assistant page (sidebar, voice input hi-IN/en-IN, read aloud, tables/charts/stats/draft/confirm/choice blocks), floating launcher (Ctrl/Cmd+J). Retest: Hinglish purchase creation end to end, data questions per module, intent switching, Hindi replies, delete/payment confirmations, chat rename/pin/delete."
##   - agent: "main"
##     message: "Assistant voice + photos. Spoken turns (mic) get a spoken reply in a natural Gemini voice (POST /api/assistant/tts streams 24 kHz PCM; ASSISTANT_TTS_MODEL default gemini-3.8-flash-tts, ASSISTANT_TTS_VOICE default Kore; typed turns stay silent). Photos: attach/paste/drag up to 4 images in the composer; /api/assistant/chat accepts multipart. Agent photo tools: read_invoice_photo (purchase draft from a supplier invoice), read_product_photo_for_purchase, read_product_photo (adds pack to bill, batch then name), identify_product_photo (inventory/medi). Photos kept 1 h per chat in Redis for follow-ups. Retest: mic question gets spoken answer, invoice photo -> purchase draft -> save, pack photo -> bill, pack photo -> identify."
##   - agent: "main"
##     message: "Assistant analytics: build_report tool (sales/purchases/stock; metrics, day/week/month/weekday/hour/product/customer/payment_mode/doctor/supplier/manufacturer/expiry groupings, filters, top-N, compare_previous with dashed previous-period overlay) and show_chart, available to all module agents; several calls per turn make a dashboard. New ChartBlock renders line/area/bar/hbar/stacked/donut/combo with KPI deltas, table toggle, CSV download, full screen. purchase_insights removed and sales_report reduced to totals. Retest: 'sales ka graph', 'is mahine ka dashboard', 'pichhle hafte se compare', top customers/medicines, stock by manufacturer."
##   - agent: "main"
##     message: "Phone layout (below 768px only; tablet/desktop unchanged). Bottom tab bar (Home, Billing, Scan chooser, Purchases, More sheet with the rest + AI + activity + logout) replaces the hamburger; it hides while typing and while a create/edit Save bar is on screen. Header: pharmacy name + AI button. Tables with mobileCards (bills, purchases, inventory, customers, expiry, returns, users, reports, new/edit bill and purchase item rows, expanded items) render each row as a labelled card. Dialogs/alert dialogs open as bottom sheets. Product/batch suggestion dropdowns span the screen. Save bars wrap to two rows. Stat tiles 2-up. Scan buttons open in the same tab on phones. viewport-fit=cover + safe areas. Retest at 375px: login, nav + More/Scan sheets, create bill (search, batch, qty, save), create purchase, edit bill, delete dialog, lists on every page, notifications."
##   - agent: "main"
##     message: "Assistant voice consistency + mobile mic. Root cause of the occasional male/different voice: gemini-3.8-flash-tts allows 100 requests/day on this key; any error (incl. that 429) fell through to older TTS models whose Kore sounds different. Now one model only (switch only on 404), per-minute 429/5xx retry the same model, daily quota pauses voice until reset (app shows a one-time notice). Each take's pitch is checked on its first 1.6 s (services/assistant/pitch.js, band 172-240 Hz, env ASSISTANT_TTS_PITCH_MIN/MAX); drifted takes are regenerated with another seed before anything plays. Mic: auto-sends after 1.5 s of silence on phones too (Android Chrome / iOS Safari never ended the turn), and sends interim words. Retest: several spoken replies in Hindi/Hinglish/English sound like one voice; on a phone, speak and pause -> message sends by itself."
##   - agent: "main"
##     message: "Assistant purchase flow = manual purchase flow (typed, voice, photo). Names cleaned of invoice pack text (OXALGIN-DP TAB 20S . -> Oxalgin-DP Tab) before matching; each line: catalog (incl. same medicine under another spelling via medicineKey) -> global medicine DB (name/maker/pack from there) -> picker card. Picker card (block type picker) shows closest catalog + medicine-DB matches (or your suppliers + distributors), a search box (GET /api/assistant/lookup) and 'Add as new'; a pick updates the draft directly (op resolve_purchase_line, no AI turn). Suppliers: Hindi names converted to English, sound-alike match against own suppliers (Nilkanth -> Neelkanth). Billing/purchase search no longer lists a global medicine that is already in the catalog under another spelling. Assistant chat uses more width on desktop. Retest: invoice photo with caps/pack-count names, Hindi voice purchase with known supplier, picker pick + add new, billing search for an invoice-named item."
##   - agent: "main"
##     message: "Purchase drafts + assistant robustness. purchase_drafts (GET/POST/PUT/DELETE /api/purchases/drafts; POST /api/purchases with draft_id removes it). Purchases page: Drafts list, Review & save, Save as draft / Update draft. Scanner: Save draft. Assistant: Save as draft button (recommended for photo/voice), save_purchase_as_draft tool. Matching: auto-pick from the medicine DB only on exact brand+variant words, equal strengths (decimals kept, ml/gm pack sizes ignored) and form; variant markers (DS/SR/Forte/D) count. Medicine DB unreachable -> 'couldn't check' instead of 'not found', picker banner, no push to add new. Lines resolved in parallel. Picker: loading/skeleton, retry, restores own matches, undo on failed pick, prefix fallback, sound-alike supplier prefix. Cards locked while a reply streams; failed save no longer shows Saved. Particle loader while thinking/streaming. Retest: invoice with DS/2.5/D variants, DB offline, save draft by button and by words, picker search."
##   - agent: "main"
##     message: "AI credits + cost architecture. services/credits (config: model prices with effective dates, credit value ₹0.10, 25% margin, GST-exclusive pack credits; meter: AsyncLocalStorage token metering of every AI call incl. scans and voice; wallet: per-pharmacy daily allowance (lazy IST refill, plan/trial/override) + balance, atomic charging, idempotent ledger credit_transactions; policy: full / free light mode / blocked, paid tools). Engines: pro=Precision (Gemini light/heavy tier, Groq fallback), swift=Swift (Groq gpt-oss-20b/120b, Gemini fallback); router labels task (question/lookup/report/action) -> tier. Static cacheable system prompt + per-turn <context>; report tools only for report/action; tool results compacted; older history shortened; expiries readable. Credits API /api/credits (+checkout via Cashfree payment_orders purpose CREDITS, settled in finalizeOrder). Scans and /tts gated (402 NO_CREDITS) and charged. Admin: /api/credits (config, wallets, grant/remove/daily override, summary) + AI Credits page. App: credits pill, engine switch, Credits sheet (packs, what-costs-what, history), composer cost hint, per-reply usage chip, out-of-credits card, payment return page for packs. Retest: chat on both engines, out-of-credits light mode, buy a pack in Cashfree sandbox, admin grant/remove/daily, scan + voice charges."
##   - agent: "main"
##     message: "Engine fallback. Each engine runs on its own provider first (Precision: Gemini 3.1 Flash-Lite for routing/questions/lookups, 3.5 Flash for records/reports/photos, 2.5 Flash backup; Swift: Groq gpt-oss-20b light, gpt-oss-120b records). If it can't answer (no key, rate limit, quota, error) the other engine answers, then NVIDIA Nemotron 3.5 Super (NVIDIA_API_KEY, shown as Swift) as the last resort; failed providers cool down (rate limit / bad key) so later steps skip them. Stream event `engine` + saved usage.switched_from/slow -> note on the reply ('Precision is busy right now, so Swift is answering', 'Due to high traffic, responses may be slow'); usage chip and charge use the engine that answered. All down -> 'Due to high demand, our agents will be back in a few moments. Please check back later.' Nemotron must call a tool first on record requests (it claimed drafts it never made). Latin-script messages never answered in Devanagari. /api/credits lists every enabled engine with `ready`; switch is top-left (compact on phones), unavailable engine greyed. Credits sheet: clearer tabs, engine cards. Retest: both engines; Groq key wrong -> Swift replies via Precision with note; Gemini+Groq wrong -> Nemotron with slow note; all wrong -> high-demand notice."
##   - agent: "main"
##     message: "AI mode + cost budget. Admin credit settings: ai_mode auto | gemini | groq | nemotron. Auto: routing on Gemini Flash-Lite; questions/lookups on Swift (Groq), records/reports/photos on Precision (Gemini Flash-Lite, 3.5 Flash backup); other engine covers, Nemotron last (slow note). Fixed mode: that provider only, failure -> 'Something went wrong. Please try again.'; nemotron mode shows the slow note on every reply. App: engine tab is an indicator (AUTO · Precision · Swift), lights the engine answering, unavailable greyed; no manual switch (PUT /api/credits/engine removed). Plan budgets: plan_budget_inr {BASIC 200, ADVANCED 350, AGENTIC 500} per plan year = our max AI cost for included usage; daily credits = budget left / days left at ₹0.08 per credit (cost of a credit), capped at budget_daily_cap_factor (2) × even share; wallet.included tracks cost of daily-credit spend + light mode per plan year; light mode only while budget left; grants/purchases/overrides separate. Admin page: mode picker, budgets with credits/day preview, Plan budget column. Groq: schemas sent without required + nullable fields, mid-stream errors surfaced; draft tools accept field aliases and refuse unnamed items. Internal <ui>/<context> notes never streamed. Measured (auto): question 0.4-0.7, lookup 0.8-1.1, draft 2.7-3.4, report 3.2, invoice photo 6.2 credits. Retest: each ai_mode, budget exhaustion -> blocked, engine tab during replies."
##   - agent: "main"
##     message: "Six features (Oct 24 2026). 1) Returns/Expiry: stock now leaves at note creation by units (partial returns), expiry list holds expired units off the shelf, purchase lines show return status, credit can be adjusted against supplier dues; existing notes keep working (legacy settle deducts their own units instead of zeroing the batch). 2) Voice typing on Groq Whisper (live turbo + final large-v3), no auto-send, charged once per dictation as 'Voice typing'; needs GROQ_API_KEY; browser recognizer fallback. 3) UPI QR (Settings, Billing, per-bill due, chat tool). 4) WhatsApp bill share with expiring token links served at /api/public/bill/:token; set SHARE_BASE_URL (or BACKEND_URL) to the public API origin. 5) Support queries: app /support + admin Support Queries; replies notify the pharmacy. 6) Keyboard layer; see the in-app panel (? key). New collections: support_tickets, bill_shares, stt_sessions, counters(support_ticket). Retest: partial return then delete, expiry list -> note -> adjust against dues -> supplier dues drop, purchase edit after a return, dictation on a real phone mic (Android Chrome, iOS Safari) in Hinglish, WhatsApp share on a phone, QR scan with GPay/PhonePe, admin reply -> app bell, shortcuts on Windows Chrome/Edge and Mac (Option keys), Firefox Alt+Shift."
##   - agent: "main"
##     message: "50-50 Launch Offer (admin panel, Oct 25 2026). New sidebar section lists the website registrations with follow-ups, one-click 50-day code + reviewed email, and their DavaDesk account once they sign up; Users has a 50-50 users filter and badge. Deploy needs on the admin backend (dev and prod): OFFER_LEADS_MONGO_URL (+ optional OFFER_LEADS_COLLECTION), Atlas network access for the server IP, OFFER_APP_URL_PROD / OFFER_APP_URL_DEV (defaults https://store.davadesk.in, https://store-dev.davadesk.in), optional MAIL_OFFER_SENDER_NAME, MAIL_REPLY_TO. Retest: dev send-test-to-me email, then a real lead registers on store-dev and applies the code -> ACTIVATED in admin."
##   - agent: "main"
##     message: "50-50 offer emails now go through Amazon SES (same account/sender as the app, admin-backend services/email.js sendTextEmail), Brevo only as fallback; the error shown in the panel now names the real cause. admin-backend needs @aws-sdk/client-ses (added to package.json) and AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY / AWS_REGION (optional AWS_SES_REGION) in its env on dev and prod. Verified: SES in production mode, davadesk.in verified, real test email delivered via SES."
##   - agent: "main"
##     message: "Refill reminder dose calculator + Short book (Oct 25 2026). New collection short_book. Retest: new bill with 2 medicines at different doses (½ and 1), custom date then Use recommended, bill saved -> reminder fires on the date; expand a bill -> Short book -> badge, same medicine from another bill merges, Short Book page order/received/remove, bill edit keeps the badge."
##   - agent: "main"
##     message: "Item QR labels + scan to bill, bill PDF UPI QR choice, return/expiry note PDF (Oct 25 2026). New frontend dependency jsqr. Retest on real hardware: print an A4 65-up sheet at 100% scale and a 50x25 thermal roll, scan labels with a USB/Bluetooth QR scanner in the product search and with a phone camera (Android Chrome, iPhone Safari), bill PDF with QR scanned by GPay/PhonePe."

  - agent: "main"
    message: "Mini QR labels, sizes per page: the labels dialog (Purchases > row QR icon, or per-item 'Print' in the 'QR label' column) now offers A4 Mini 26x15 mm (126/page), Small 38x21 mm (65), Medium 48x25 mm (44), Large 64x34 mm (24), plus 50x25 and 38x25 label-printer rolls. 'Skip used labels' works on every A4 sheet. Label text is fitted to the size (one name line on Mini, short 'MRP 22.40' when space is tight), no wrapping or overlap. Verified: every size renders, and each label's QR decodes with jsQR at 300 dpi. CI build passes. needs_retesting: true"

  - agent: "main"
    message: "Production readiness (2026-10-25). ROOT CAUSE of purchase 500 on prod: MongoDB ran standalone; purchases use transactions ('Transaction numbers are only allowed on a replica set member'). Prod Mongo is now a single-node replica set rs0 (keyfile auth); MONGO_URL and GLOBAL_MONGO_URI need directConnection=true. Local .env now reaches prod only via scripts/prod-db-tunnel.sh (localhost:27018). Code security: middleware/security.js (Mongo operator stripping on body/query/params, Redis-backed rate limits incl. per-user 120/min + per-pharmacy 6000/day on catalogue search), global medicines/doctors/distributors never listed without a search term and capped at 5 pages (doctors?limit=100000 used to dump the whole global table), reminders search regex escaped, logo upload limited to PNG/JPEG/WebP 2 MB, suppliers?highlight_id 500 fixed (const reassignment), list limits capped, JSON body 10 MB, /api-docs off in production, /health/ready (Mongo+Redis), graceful SIGTERM shutdown, JSON 404 for unknown API paths. Docker: Node 22 slim, npm ci --omit=dev, non-root, HEALTHCHECK. Frontend: source maps off in builds, single toast for HTTP 429. Infra (see deploy/README.md): nginx rate limits/TLS1.2+/HSTS/unknown-host drop, Redis password+AOF, UFW, fail2ban (sshd + nginx-limit-req), SSH hardening, nightly backups to disk + private S3 (restore drill passed), watchdog cron, certbot reload hook, OS patched + reboot recovery verified (~28 s). Security regression tests: scratchpad test-security.js 23/23. needs_retesting: true"

  - agent: "main"
    message: "Admin panel PROD + 50-50 fix (2026-10-26). PROD tab timed out because prod Mongo is now a replica set: admin-backend (and the dev API's GLOBAL_MONGO_URI) reach it through the Lightsail SSH tunnel on 27019 without directConnection, so the driver followed the member address localhost:27017 and failed. Code: admin-backend/db/connections.js and backend-node/utils/globalDb.js now connect directly to single-host mongodb:// URIs. Lightsail env: directConnection=true added; OFFER_LEADS_MONGO_URL/COLLECTION and SES keys added to the admin env (were missing, hence empty 50-50 page). Verified on server: admin PROD connected 176 ms, 65 offer registrations load, dev API global catalogue connected. needs_retesting: true"

  - agent: "main"
    message: "Welcome tour (2026-10-26). frontend/src/components/tour/ProductTour.jsx (TourProvider, useTour, spotlight overlay) + tourSteps.jsx (16 desktop steps, 9 phone steps). Starts by itself the first time a user with an ACTIVE/TRIAL plan reaches /dashboard (and no dialog is open); replay from profile menu 'Take the tour' or the phone More sheet. Next/Back/Skip, ← → Enter Esc, focus on the primary button, steps point at data-tour targets with fallbacks (tab under More → 'sits under More', tablet ☰ → 'Open the ☰ menu'). Saved per user: POST /api/users/me/tour {status completed|skipped, version, step}; /auth/me and /users/me return user.tour; localStorage backup. Dimming uses an SVG mask (box-shadow spread isn't reliably painted); app CSS blurs [role=dialog], so the role is on the card. Verified in browser on local stack: auto-start, all 16 desktop steps land on their targets (0 px), More fallback with hint, tablet ☰ fallback, phone 9 steps, light + dark, finish saved 'completed', Esc saved 'skipped' with step, reload doesn't re-show, profile menu replays. needs_retesting: true"

  - agent: "main"
    message: "Early access launch settings (2026-10-26). (1) Hide prices: pricing_config.display {hide_prices, label}, toggled in admin Pricing & Offers > Price visibility (PUT /api/pricing/display, superadmin, audited). While hidden, GET /api/plans sends no amounts (prices_hidden + launch_label), /billing/quote and /checkout return 403 PRICES_NOT_LAUNCHED, the upgrade page shows ₹XXX + 'Launching soon' on all three cards with the early access code box first; access codes still redeem. (2) Early access terms: /early-access/terms (12 sections + 4 highlights: bugs/report via Help & Support, 7-day inactivity rule, Partner badge, AI credits fair use). Shown after redeeming a code and required once per user (PROMO subscription) via ProtectedRoute; POST /api/users/me/early-access-terms {version:1} stores time/IP/UA; profile menu link. (3) AI credits chip at the top right (reuses CreditsPill/CreditsSheet), refreshes on page change, focus and 'credits-updated' (fired after scans and chat replies); tour step added. Scans (bill, invoice, pack) were already metered with the same settle() as the chatbot; label renamed. (4) npm run dev opens the prod DB SSH tunnel automatically (scripts/ensure-db-tunnel.js). Tests: scratchpad test-earlyaccess.js 20/20; browser: upgrade page hidden, code -> terms -> gate -> accept -> dashboard + tour, credits chip live refresh 0->25, admin toggle. needs_retesting: true"

  - agent: "main"
    message: "Prices masked by default + refill reminder rework (2026-10-26). pricing_config.display.hide_prices now defaults to true (app + admin); prod flag set to hidden. Credit packs: /api/credits omits prices and /credits/checkout returns 403 PRICES_NOT_LAUNCHED while hidden; the credits sheet shows 'Coming soon' and an early access note (current AI limits are for early access; full version gets extended AI usage). Refill reminder in billing: one row per medicine (dose chips -> lasts N days -> restock qty in packs), 'Remind me' chips (on the day / 1 / 2 / 3 days before / pick a date), plain summary; reminder items store product_id, inventory_id, units_per_pack, reorder_units. POST /api/reminders/:id/purchase-draft builds a purchase draft (source 'reminder') from the last purchase of each medicine: supplier, pack size, rate, MRP, GST, HSN, maker, quantity; batch/expiry left blank; idempotent. Tapping a refill notification (or 'Order stock') opens it on Purchases. Tests: scratchpad test-refill.js 14/14; browser: billing card, notification -> prefilled draft. needs_retesting: true"

  - agent: "main"
    message: "UI fixes + features (2026-10-26). (1) Billing suggestions: arrow-up no longer hides the top option under the sticky header (scroll-padding + scroll to top for the first option; duplicate scroll effects removed). (2) Refill reminder card: per-medicine Dose per day / Lasts / Restock blocks with boxed inputs; 'Pick a date' opens the native picker via showPicker(); summary wording fixed. (3) Udhar (Credit) in billing: paid-now amount, rest added to customer dues (bills is_credit, credit_amount, total_paid; 400 if paid now > total). (4) Stock levels unified in services/stockLevels.js: per medicine, unexpired stock vs custom threshold (products.custom_threshold, 0 = untracked) or global Settings threshold (own, else owner's); Low Stock = low, Shortage = low + out, Expiring uses expiry_warning_days, Expired = unsold expired stock; filters AND together; counts on pills; loader overlay + latest-request-wins; fixed Expired filter not refetching; PUT /api/inventory/threshold; Settings per-product editor uses it; dashboard + /alerts + /shortage use the same levels. (5) Customer tiers (services/customerTiers.js): Permanent / Running / Occasional / New / Inactive from visit days in a window, rules + per-tier discount per pharmacy (PUT /api/customers/tiers/config), pin tier / personal discount per customer (PUT /api/customers/:id/tier), filter chips + sort + profile card on Customers, billing shows tier and fills the discount. (6) Bill and purchase lists show the bill/purchase date and the created time separately with a Backdated tag. (7) Purchase suggestion box ~72% wide (860-1100 px), 440 px tall. (8) Item QR: compact DD2:<hex id> labels (version 2 QR vs 5), DD1 still accepted; scanner reads a full-resolution centre crop on alternate frames, every animation frame, 1080p + continuous autofocus. Tests: scratchpad test-batch.js 39/39, test-refill.js 14/14, browser checks. needs_retesting: true"

  - agent: "main"
    message: "Restock section + payment caps + udhar on bills (2026-10-26). (1) Restock page (/restock, nav 'Restock', alt+t): every refill reminder with customer, mobile, bill no, remind and run-out dates, per-medicine needed vs sellable stock, and status (Needs stock / Due / Ordered / Restocked / Done by hand). services/restock.js: auto DONE when unexpired stock covers every medicine's restock qty (reason names the purchase, or 'enough on hand'), checked whenever the list loads; sticky once done. GET /api/reminders/restock?view=open|due|done|all&search=, POST /api/reminders/:id/restock {action: done|reopen, force}; 'done' while short returns 409 STOCK_SHORT with what's short; the page confirms and force-marks it done by hand (overrides the stock check, logs who and what was short). Order stock makes/opens the purchase draft (status ORDERED). Refill notification click now opens Restock with the reminder highlighted. (2) Part payments capped at what's left: purchase Pay Part (dialog shows Total / Paid / Left to pay, inline error, Pay all, save disabled; POST /purchases/:id/payments returns 400 with remaining), Partial paid > total refused on purchase create/edit, bill Record Payment (inline error, dialog stays open, server message with remaining). (3) Number inputs: bill discount (and edit-bill discount) can be cleared, no default 0, capped at 100; Settings number fields, purchase units, reminder days, scan workspace qty/MRP no longer snap back. (4) Bill PDF for udhar: payment line 'UDHAR · PAID RS x', totals show Paid now, Udhar (this bill) and Total udhar (all bills) from the customer's dues. (5) Edit bill: Paid / Udhar switch with paid-now; PUT /api/bills/:id takes is_credit + paid_now, recalculates total_paid, payments, credit_amount and customer dues; paid now > total refused before any stock moves. Tests: scratchpad test-restock.js 34/34, test-batch.js still passing; browser: restock page, override dialog, notification -> restock highlight, Pay Part cap, discount clearing, edit bill Paid -> Udhar. needs_retesting: true"

  - agent: "main"
    message: "Billing product search + purchase supplier keyboard flow (2026-10-26). (1) Billing suggestion box (new bill and edit bill) now uses the Purchases size: ~72% of the screen (860-1100 px), 440 px tall; shared component components/billing/ProductSuggestions.jsx. (2) Filter chips on top: All / In stock / Near expiry (in-stock unexpired batches expiring within the Settings expiry warning days, nearest first), with counts; Alt+1/2/3 switch from the keyboard. Rows show an 'Expires <month>' tag when near expiry. (3) 'Details' button per medicine (or Alt+D on the highlighted one) opens a right-side panel: MRP, rate, maker, supplier, pack, GST, HSN, stock, every batch with expiry/stock/MRP, 'Add to the bill', and 'See alternates': GET /api/inventory/alternates?salt=&exclude= (services/alternates.js) finds in-stock, unexpired medicines in the pharmacy's inventory by salt: same salt & strength, same salt other strength, or sharing part of the salt; shows stock, price per unit vs the current one, near expiry; 'Use this' puts it into the bill row. (4) Manual entry is now the last option, pinned to the bottom edge of the box (keyboard order: medicines first, Manual last). (5) Purchases: saving (Cmd/Ctrl+Enter or the button) without a supplier now opens the supplier dropdown with the search focused and the first supplier highlighted; ↑/↓ + Enter picks it and focus returns to the field, so Cmd/Ctrl+Enter saves straight away; Cmd/Ctrl+Enter on the supplier field no longer reopens it. Tests: alternates API (exact/partial/related, order-independent salts, empty salt 400); browser: wide box, filters + counts, Alt+3, Alt+D details, See alternates, Use this fills the row, Manual entry at bottom, purchase save -> supplier picker -> Enter -> Cmd+Enter saves. needs_retesting: true"

  - agent: "main"
    message: "Dev API outage (2026-10-26), store-dev login showing 'CORS error'. Findings: api-dev.davadesk.in (Lightsail 13.233.245.179) accepts connections but never answers; the box has 412 MB RAM, 4-10 MB free, 440 MB in swap, load 16 on 2 vCPUs; docker CLI unresponsive; container healthchecks (a new node process every 30s, added by the production Dockerfile) piling up; later even SSH timed out. Dev config is the server's own .env + ~/deploy.sh (docker run), so the production merge did not change dev CORS. Code bug found and fixed: the Redis rate limiter (middleware/security.js, also from the production merge) shared the BullMQ connection (maxRetriesPerRequest: null), so if Redis is unreachable every /api request waits forever and the browser reports it as a CORS error. Now uses a lazy fail-fast connection (services/ai/queue.js fastConnection: no offline queue, 3s connect, 2s command timeout) and passOnStoreError lets requests through. Verified locally: Redis stopped -> /api/health 200 in 8 ms, login 200; old settings still waiting after 10s. Needs: reboot dev from the Lightsail console, more RAM (or fewer services) on dev, and deploying the fix. needs_retesting: true"

## Oct 28 2026: bill edit grand total, save shortcuts, bill PDF (needs_retesting: true)
- Billing (new + edit): a typed Grand Total now applies as you type (discount % with as many decimals as needed to hit the exact total), so Update Bill, ⌘/Ctrl+Enter and Alt+S/U all save it. Before, saving with the cursor still in Grand Total sent the old discount.
- Shortcut layer (components/shortcuts/Shortcuts.jsx): save keys (⌘/Ctrl+Enter, Alt+Enter, Alt+S, Alt+U, or `save: true`) pressed inside a field blur it first and save on the next tick, app-wide, including dialog Save buttons.
- Update Bill button shows ⌘↵ on Mac / Ctrl+Enter elsewhere (was a hardcoded "Alt+U"; Alt+U still works). Suggestion filter / details tooltips and the tour note are OS-aware.
- Bill PDF: "UDHAR (CREDIT)" -> "UNPAID" (or "PART PAID · RS x"); totals show Paid / Unpaid for this bill only (no "Total udhar (all bills)"); item DISC cells and Item/Bill discount rows highlighted in green.

## Oct 29 2026: admin offboarding, Global Data Manager, per-user AI credits (needs_retesting: true)
- agent: "main"
- Offboard & delete (admin All Users > user > Danger zone; SUPERADMIN, signed-in session only, not the x-admin-token): GET /api/users/:id/offboard/preview shows counts per collection; POST /offboard/otp emails a 6-digit code to the admin's own email (admin_action_otps: HMAC only, 5 min, single use, 5 attempts, 60 s between sends, 5 per hour, bound to admin + env + target user); POST /offboard {challenge_id, otp, confirm_name} rebuilds the plan on the server and deletes. Owner (or a pharmacy's only user): pharmacy + all its logins + every collection with pharmacy_id/pharmacyId/user_id/userId (found by scanning the DB), assistant messages, otp/auth rows and pending signups by email. Staff: only their login, sessions, settings, chats. Never global_*, admin/config collections, promo_codes, plans. R2 files queued in file_purge_requests; main API cron "purge-offboarded-files" (every 10 min) deletes them. Audited: OFFBOARD_CODE_SENT / _REJECTED, USER_OFFBOARDED with counts.
- Global Data Manager (admin sidebar "Global Data", /api/global-data): search/add/edit global_medicines, global_doctors, global_distributors in the shared global_collections DB (GLOBAL_MONGO_URI, else the prod server). New medicines get product_id/code/slug and the s_name/gram search keys the app's suggestions use. Review queue (global_review_queue, per env DB, one entry per kind + normalised key, sources per pharmacy): new products (products, purchases), suppliers (without global link) and doctors queue a BullMQ job on "global-review" (fire and forget, 5 s delay); the job runs in the scan worker process, fuzzy-matches against the catalogue and queues misses. Admin reviews with a search dropdown, then dismisses as duplicate or completes and adds (claimed, no double add; duplicate check with "add anyway").
- AI credits per user: POST /api/users/:id/credits {credits, reason, request_id} (SUPERADMIN) grants to the user's pharmacy wallet as ADMIN_GRANT with the user id; request_id makes double clicks grant once; audited CREDITS_GRANT via users. User detail shows the balance and "Add credits".
- Tested on a local Docker mongo 7 replica set + redis (no prod data): role/session/OTP binding, wrong code x5 lockout, expiry, replay, wrong name, staff vs owner scope, other pharmacy untouched (68 docs before/after), docs without ids kept, global collections untouched; matcher queued only new names (reordered doctor name, "DOLO 650MG TAB", "Azithral 500 Tab", "Samathu Agencies Pvt Ltd" matched), dedupe across pharmacies, create requests 20-50 ms; queue add/dismiss, admin-added medicine and distributor returned by the app's /medicines/search and /suppliers?include_global=true for another pharmacy; credit grant idempotent. Browser: Global Data page, review drawer dropdown, dismiss, add, Add credits, full offboard flow. Not tested: real R2 deletion, Brevo email delivery.

## Oct 29 2026: Broadcasts (notifications, offers, coming soon) from the admin panel (needs_retesting: true)
- agent: "main"
- Admin "Broadcasts" (sidebar MARKETING & OFFERS, /api/broadcasts): templates (blank, feature launch, coming soon, offer, service notice), composer with live banner + details preview (desktop/phone, light/dark). Types ANNOUNCEMENT / PROMOTION / COMING_SOON. Banner: headline, overview, emoji, picture, button text, ETA label; look: 8 gradient themes + custom colours, texture (glow, dots, grid, stripes, plain). Details elements: heading, paragraph (**bold**, *italic*, [link](path)), image, gallery, callout, feature cards, steps, big numbers, button, quote, YouTube video, countdown, tags, divider; cover picture; main button. Audience: everyone / pharmacies / specific users (search picker) + "pharmacy admins only", live reach count. Schedule: start, expiry (required except coming soon), display Banner / Spotlight (opens details once) / Notifications only, pin. Drafts: SUPERADMIN/ADMIN/OPERATOR; publish, edit live, archive, delete: SUPERADMIN/ADMIN; all audited (BROADCAST_*). Detail drawer: targeted / seen / opened / clicked / dismissed / cleared, recent viewers. Images uploaded to broadcast_assets (checked by bytes: PNG/JPEG/WebP/GIF, 2 MB, compressed in the browser), served publicly by both APIs.
- App: GET /api/broadcasts returns what is live for the user now (published, started, not expired, in audience), so users signed out at publish time see it on their next visit; expired ones disappear by themselves. POST /api/broadcasts/:id/event seen|open|click|dismiss|clear (live + targeted only; coming soon can't be cleared), POST /clear-all. Receipts in broadcast_receipts (one per broadcast + user). Banner carousel above page content (not on billing/purchases/assistant/scanner), hides once dismissed or opened; details in a modal; bell panel tabs "Updates" (clearable) and "Upcoming" (coming soon, permanent until archived); bell count includes unopened broadcasts. Spotlight waits for the welcome tour. Shared renderer components/broadcast/BroadcastRender.jsx is identical in frontend and admin-frontend (KEEP IN SYNC).
- Tested on a local Docker mongo 7 replica set + redis (no prod data): roles (support 403, publish only SUPERADMIN/ADMIN), audience (all / pharmacy / user / admins only), draft and scheduled hidden, expired hidden and can't be republished, user created after publish sees it, events + 404 for untargeted/draft, coming soon clear refused, clear persists, stats match, archive hides, delete only after archive (receipts removed), audience fields not sent to the app, validation (javascript: links, http images, non-YouTube video, unknown element, missing expiry/targets), SVG upload refused. Browser: composer with uploads and all elements, publish, banner carousel, modal (dark), main button navigates and counts a click, Updates/Upcoming tabs, clear, phone width, spotlight auto-open once.
- Follow-up (Oct 29): the full-width banner is now a floating notification card (top right, full width on phones): entrance slide-in with blur/spring, moving gradient border and glow, "new" ping, stacked look + n/N pager and auto-advance line when several, animated dismiss. Pictures are shown whole (contained over a blurred copy) in the card and the details cover; image zoom is portalled to <body> so it fills the screen (it was trapped inside the transformed modal), and closing it keeps the details open. Admin preview shows the card over a mock app screen with a replay button. Checked in the browser: dark + light, phone width, details + zoom.

## Oct 29 2026: admin-issued password reset links (email + WhatsApp) (needs_retesting: true)
- agent: "main"
- Admin All Users > user > "Password reset link" (SUPERADMIN/ADMIN, signed-in session only, not the x-admin-token): pick validity 15 min / 1 h / 6 h / 24 h / 3 days / 7 days or "Until…" (15 min to 7 days), optionally email it (SES, Brevo fallback); then copy the link or "Send on WhatsApp" (wa.me with the user's mobile and a ready message, sent from the admin's WhatsApp; there is no WhatsApp API in the project). History with ACTIVE / USED / EXPIRED / REVOKED, opened time, channels, revoke. Audited PASSWORD_LINK_ISSUED / _REVOKED (no token in logs or audit).
- Security: 256-bit random token; only sha256 stored (password_reset_links, per env DB, purged 90 days after expiry); plain link returned once to the issuing admin. Link = <app>/reset-password/link#<token> (fragment: never sent to servers or in Referer; the page strips it from the address bar and sets no-referrer, then POSTs it). Single use (atomic claim; two parallel submits -> one 200, one 410), bound to one user and their email at issue time, void if revoked, replaced by a newer link, expired, or the password changed after it was issued. Weak password -> 400 without burning the link. Success bumps token_version, revokes all refresh tokens, revokes the user's other links, clears login lockout. One generic 410 for every failure, Cache-Control no-store, OTP rate limiter (15 / 15 min per IP) on /api/auth/reset-link/*. App URL per env: APP_URL_PROD / APP_URL_DEV, else OFFER_APP_URL_*, else store(-dev).davadesk.in.
- Tested on local Docker mongo + redis: roles (SUPPORT 403, system token 403), validity bounds, no token in DB/audit/history, check/complete, malformed and operator tokens 410, weak password keeps link, old session 401 after reset, new password logs in and old doesn't, reuse 410, race, replace, revoke (and double revoke 409), expired, password changed since issue, email changed since issue, no-store, rate limit 429. Browser: admin drawer create (email failure shown when mail keys missing), WhatsApp button, history; app page strips the token, shows masked email + validity, sets password, reused link shows "This link can't be used". Not tested: real SES/Brevo delivery, opening on a phone from WhatsApp.

## Nov 1 2026: purchase margin, supplier default margin, margin pricing in billing (needs_retesting: true)
- agent: "main"
- What it means: margin % over the batch's landed cost per unit, i.e. the purchase_price already stored on the batch (GST included, net of discount, free scheme units spread over the units). Billing sells at landed cost x (1 + margin%), rounded to paise, and never above MRP: if cost + margin is higher, the price is MRP and the line is flagged "capped at MRP". Blank margin = no margin = today's behaviour (bill at MRP); 0 = sell at landed cost. Shared helper: backend-node/utils/margin.js, frontend/src/lib/margin.js (same rules).
- Storage: purchases.items[].margin_percent and inventory.margin_percent (null when none); suppliers.default_margin_percent; bill lines get margin_percent + margin_capped only when the line sells at the margin price (hand-typed prices carry none). Existing records have no field and keep MRP pricing.
- Purchase API: POST /api/purchases takes items[].margin_percent; a line WITHOUT the field takes the supplier's default, "" / null means no margin. PUT keeps the stored line margin when the field is missing, writes it to the batch, and logs "Margin: x -> y" in edit history. Drafts store the field as sent. Suppliers: POST/PUT take default_margin_percent (0-1000; negative -> 400; PUT leaves it alone when not sent; "" clears); list/detail return it (also for local suppliers matched in the global list).
- Billing data: /inventory/search batches, /inventory/by-code (item labels) and the AI bill-scan matcher return margin_percent.
- UI: Purchases line table has a "Margin %" column after Amount (Enter: Amount -> Margin -> next row / new row) showing "Sell ₹x/u" or amber "MRP ₹x/u" when capped; the supplier's default fills every line the user hasn't touched (new rows, CSV, scan, restock, drafts without the field) and follows supplier changes; editing a purchase shows saved margins and never refills them. Phone: the field shows in the line card. Scanner page purchase scan: "Margin %" field per line with the same default and preview. Suppliers: "Default margin %" in add/edit (Enter saves), badge on the card and in details. Billing (new + edit bill): picking a product, batch, label scan or bill scan line prices a margin batch from it, with a "10% margin" (or "50% margin · capped at MRP") tag under the price; typing another price turns the tag into a link that restores the margin price; product suggestions show the margin price for the first in-stock batch; saved bill details show the tag. The bill PDF is unchanged (margin is internal, not printed for the customer).
- Assistant: draft_purchase takes items[].margin_percent (omitted -> supplier default), shows a Margin column ("10% → ₹12.32/u", "(MRP)" when capped) and saves it; draft_bill prices margin batches from it (Rate column "₹11.00 (10% margin)") and commits unit_price + margin to the bill.
- Profit: reports read bill/line profit (sale price - landed cost), so margin sales report correctly without changes (checked: 10% on 11.20 -> 1.12/unit profit; dashboard stats load).
- Tested on a local Docker mongo 7 replica set + redis (no prod data), backend :8093, scratchpad test-margin.js 54/54: supplier default create/update/clear/keep, negative rejected; purchase margins 10 (default) / 0 / blank / 50 (capped) / 20 with free units; batch fields; search + label lookup; bill lines, capped flag, hand-typed price, profit; edit purchase after billing (sold units kept, new margin for new bills, old bill price unchanged, history), edit without the field keeps margins, blank clears; partial supplier return (7 of 30) keeps margin price, return valued at landed cost, purchase edit afterwards keeps stock and return link; draft -> purchase; draft_purchase / draft_bill run + commit. Browser (frontend build on :3011): supplier edit, new purchase with default fill, keyboard flow, capped preview, blank kept, save, edit purchase (0% on a blank line, history), billing pick/tag/hand price/restore/save, suggestion price, batch switch re-prices, edit bill keeps saved margin price, phone layout of purchase card and bill card (no horizontal scroll). frontend CI=true build passes. Not tested: real AI scans (no AI keys used), Scanner page in the browser (logic shared with Purchases; API body checked).

## Nov 2 2026: margin in CSV import, Schedule H1 + prescriptions, purchase scheme discount (needs_retesting: true)
- agent: "main"
- CSV import: new "Margin %" column (auto-detected from margin / markup headers); a blank cell or no column leaves the line on the supplier's default. POST /api/purchases/bulk-import (CSV "Create directly") now stores margin_percent (row value, else supplier default, "" = none) on lines and batches, and reads the preview rows' `units` key (it ignored units per pack before, so every CSV row was 1 unit/pack). CSV preview line totals now include GST, discount and scheme discount.
- Schedule H1 (backend-node/utils/scheduleH1.js, frontend/src/lib/scheduleH1.js): a medicine is H1 when the pharmacy marked its product (products.schedule_h1 true/false overrides), else when the medicine database says so (drug_schedule contains H1), else when its composition or name has an H1 salt (the 46 salts of GSR 588(E) 2013, e.g. cefixime, ceftriaxone, levofloxacin, tramadol, alprazolam, zolpidem, codeine, rifampicin). /inventory/search and /medicines/search return schedule_h1; batches without a composition use the product's. Products POST/PUT take schedule_h1 (true/false/null = auto); the new-product modal has Auto/Yes/No and the billing product Details panel has the same switch.
- Highlighting: red "Schedule H1 · Rx" tag in billing and purchase suggestion boxes; "H1 · Rx" tag on bill lines and "H1" on purchase lines; bills and purchases lists get a red left bar + tag (bill rows also "View prescription" or "No prescription"). GET /bills works out H1 for bills saved before this; GET /purchases works it out from today's catalog on every load.
- Prescriptions: POST /api/bills/prescriptions (multipart "file", PDF or JPG/PNG/WebP checked by the file's bytes, max 5 MB; photos are compressed in the browser) stores the file in MongoDB bill_prescriptions, never at a public URL; GET /api/bills/prescriptions/:id serves it only to that pharmacy (no-store). POST and PUT /api/bills refuse a bill with H1 lines unless prescription_id points to an unused upload of that pharmacy (400 PRESCRIPTION_REQUIRED with the H1 names, before any stock moves). Saved bills store has_schedule_h1, schedule_h1_items and prescription {id, name, mime, size, uploaded_at, uploaded_by_name}; the upload is linked to the bill. Unlinked uploads expire after 24 h (TTL index, services/billing/indexes.js). Editing keeps the bill's prescription; attaching a new one replaces (deletes) the old; deleting a bill deletes its prescription. Billing page (new + edit): red "Prescription required" card with Attach (PDF or photo), View, Replace, remove; saving without it shows a toast and focuses Attach. Assistant draft_bill: H1 bills can't be saved from chat; the card's button opens them on the Billing page (lines, customer, doctor carried over) to attach the prescription.
- Purchase scheme (backend-node/utils/purchaseLine.js, frontend/src/lib/purchaseLine.js): each line has free packs (scheme) and/or a scheme discount, % of the line or ₹ off it (scheme_discount, scheme_discount_type percent|amount; % clamped to 100, ₹ capped at the line). Order: packs x rate -> trade Disc % -> scheme discount -> GST. It lowers the line total, the purchase total and the landed cost per unit (so margins apply to the lower cost). Stored on lines (plus scheme_discount_amount) and batches; used in create, edit (missing field keeps the stored value; history logs "Scheme discount: x -> y"), CSV bulk import ("Scheme Discount %" column), drafts total, purchase PDF, Scanner page, and the assistant's draft_purchase (scheme_discount + scheme_discount_type). Purchases page: "Scheme" column = Free + discount box with a %/₹ toggle (keys: % or p, ₹ or r); Enter goes Free -> scheme discount -> Disc %; under it "+2 Free · -₹300.00"; saved purchase details show it.
- Tested on local Docker mongo 7 replica set + redis, backend :8093: scratchpad test-h1-scheme.js 58/58 (CSV margins/units/scheme; scheme % after trade discount with free packs 191.52 / 6.384 per unit, ₹30 off 100, cap, clamp, totals, batch fields, margin on scheme cost; edit change + history + keep; drafts; assistant purchase; H1 detection by salt, product marks both ways, medicines/search; purchase list flag; bill refused without prescription and no stock moved; non-PDF bytes and >5 MB refused; PDF and photo upload; serve, no-store, 401, other pharmacy 404 and can't use it; save links + removes expiry; reuse refused; non-H1 bill; edit keep/replace/add-H1 refused; legacy bill flagged; delete removes file; TTL index; draft_bill H1 hand-over). test-margin.js still 54/54. Browser (:3011): bills list highlight + View prescription, suggestion tag, line tag, save blocked + focus, attach (file injected into the input), save, purchases list highlight, scheme column keyboard + ₹ switch + totals, saved scheme in details, phone layout of purchase scheme card, bill list and edit bill card, Details panel H1 switch. Not tested: picking a file through the OS dialog / phone camera, popups from the in-app browser (View opened the file over the network, 200), real AI scans.

#### Nov 2 (later): prescriptions on S3, H1 and scheme UI pass, customer picker
- agent: "main"
  message: "Prescriptions moved from MongoDB to S3 (services/s3.js; bucket AWS_PRIVATE_S3_BUCKET, else AWS_S3_BUCKET). GET /bills/prescriptions/:id returns a 5-minute signed link. Replacing a prescription or deleting a bill removes the file; uploads with no bill are swept hourly; offboarding a pharmacy removes its folder. Schedule H1 restyled to one violet tag and thin row accent (components/ScheduleH1Badge.jsx). Inventory: H1 tag, row accent, detail note, filter chip (schedule_h1=true) with count. Purchase table: tightened columns, scheme discount has a visible % / ₹ switch (components/purchases/SchemeDiscountField.jsx, also on Scanner), Margin placeholder fixed, phone footer fits. Billing: saving without a customer focuses and opens the customer list; list shows on focus without typing; tier badge explains itself on hover or tap. API tests 54/54 and 67/67 against real S3, with test files removed afterwards. CI build passes. Needs retesting by hand: real file picker, real hover, opening the signed link in a new tab."

#### Nov 2 (later): proper catalog details required before a purchase
- agent: "main"
  message: "Catalog form now requires manufacturer, salt (medicines only), units per pack and MRP, with inline errors, prefilled from the purchase row (utils/catalogDetails.js, lib/catalogDetails.js). Save Purchase is blocked for any row not linked to the catalog (temp-/prod-/csv- ids no longer count; renaming a linked row unlinks it) and for catalog rows still missing manufacturer or salt after autofill. Server: POST /products refuses incomplete details, completes an old same-name entry with gaps, returns 409 with the existing entry when complete. POST/PUT /purchases refuse new unknown products without details (CATALOG_REQUIRED), which also covers Scanner and assistant. Drafts stay allowed. CSV Create directly is NOT covered. API tests 54/54 and 79/79, browser flow checked, CI build passes."

#### Nov 2 (later): closest-match mapping for CSV, scans and typed rows, duplicate prevention
- agent: "main"
  message: "matchForPurchase now scores with closeness() (tolerates misreads and extra words, different strengths never match) and also searches the global medicine database for /purchases/match-suggestions and the scan worker. Purchases page: CSV rows, opened drafts and unlinked rows at Save are looked up; the same name written differently or an exact batch maps automatically and shows 'Read as ... Change'; anything else shows MatchChooser under the row (Use / more / It's new) and blocks Save until decided; nothing close opens the catalog form. Catalog form lists similar products. Server treats names differing only in spacing, punctuation or case as the same product (POST /products, POST and PUT /purchases). Scanner page: close matches must be chosen before Create Purchase. Unused CSV direct-create handler removed; /purchases/bulk-import follows the catalog rule. API tests 54/54 and 90/90, browser CSV flow checked end to end, CI build passes. Not checked: a real AI scan on the Scanner page, phone layout of the chooser."
##   - agent: "main"
##     message: "Desktop app added in desktop/ (Electron; backend routes on an encrypted SQLite document store; packages for Mac Intel, Mac Apple Silicon and Windows). Opens with no setup; optional main computer and counters with a one-time code. Web frontend only gains IS_DESKTOP checks, false on the web. Tests: docdb 15/15, API 14/14. From the Intel Mac DMG: first run, purchase, bill on screen, PDF, no outside network requests, main and counter, main off, reopen. Not run: Windows and Apple Silicon packages (built and format-checked only). Not built: cloud sync, browser sign-in, licence, medicine catalogue, auto-update, code signing."
##   - agent: "main"
##     message: "Desktop app linked to the cloud: routes/desktop.js (browser approval, signed licence, device sessions, two-way sync, catalogue), services/desktop/*, change log started from server.js. Frontend: /desktop/authorize, /download, Sync Center, choice dialog, devices card; LoginPage now keeps the query string through login. Tests: docdb 15/15, offline API 14/14, sync 15/15 against a private Docker cloud. Packaged Intel Mac checked on screen against that cloud. Tamper attempts on the production build refused. Not run: Windows and Apple Silicon packages; anything against production; a real 4 lakh catalogue; real AI features through forwarding. Not deployed and not uploaded."
##   - agent: "main"
##     message: "Desktop release pipeline for dev: .github/workflows/desktop-dev.yml builds and publishes to S3 on push to main; /api/desktop/releases serves files by short-lived links; app updates itself on Windows and offers the download on Mac until signed; popup and download page on store-dev only; first setup waits for the full catalogue; AI autofill and sharing are off offline, with one needs-internet message elsewhere; npm run check flags new collections and libraries. Tests: docdb 15/15, offline API 16/16, sync 15/15, every write route offline. Not yet seen running: the workflow itself, Windows and Apple Silicon installers, updating from one version to another."
##   - agent: "main"
##     message: "Purchases CSV blank screen fixed: parse-csv drops empty column names (trailing commas crashed the mapping dropdowns), numbers repeated ones, skips rows of bare commas and strips the byte-order mark; non-text salt or manufacturer on a matched product no longer crashes the form; a file that can't be read clears the previous file's rows. New components/ErrorBoundary.jsx shows a reload message if any page fails to draw. needs_retesting: true."
##   - agent: "main"
##     message: "Purchase matching finds medicines by salt as well as brand: services/ai/inventoryMatch.js searches on brand or salt plus strength without mg/form words, adds same-salt suggestions (never auto-mapped), drops other dosage forms, ranks the invoice's manufacturer first and searches the catalog's salt too. MatchChooser shows 'Same salt'. A failed lookup now shows a message and leaves rows unchecked so Save retries. needs_retesting: true."
##   - agent: "main"
##     message: "Bill and purchase PDFs have paper sizes: services/pdfFormats.js lays out A4, A5 and 80mm/58mm receipts; the original layout stays as a5_landscape, the default. POST /bills/:id/pdf and /purchases/:id/pdf take format. components/PdfFormatPicker.jsx is in the PDF dialogs and remembers the choice. needs_retesting: true."
##   - agent: "main"
##     message: "Purchases take part packs (1.75 billed + 0.25 free, as distributors print them): quantity and free packs keep decimals on the form, edit, scanner, CSV ('1.75+0.25' in one cell), AI scan, POST/PUT/bulk-import. Stock stays whole: a line that doesn't come to whole units is refused (UNITS_NOT_WHOLE). needs_retesting: true."
##   - agent: "main"
##     message: "Purchase form: Free has its own column beside Sch. Disc, and rows with free or part packs show the working (Pay for 0.75 + 0.25 free = 1 Strip = 15 units). Bill scan and chatbot read '1.75+0.25' as billed + free; the chatbot draft flags lines that don't come to whole units. needs_retesting: true."
##   - agent: "main"
##     message: "Guided tours (pilot: Billing). frontend/src/components/guide/: tour engine (focus iris, travelling assistant orb that presses and types, chapter cards, motion graphics, word-by-word captions), Hindi/English choice at start, recorded assistant voice (backend-node/scripts/build-guide-audio.js -> frontend/public/guide-audio, captions-only when a line has no recording or voice is off), demo-data sandbox (module calls answered from memory, other writes swallowed, auth passes through, localStorage overlay). Billing tour: 7 chapters, 62 beats. Entry: Watch tour on Billing, Guided tours in the profile menu and phone More sheet. BillingPage only gains data-guide attributes and the button. Tested headless: full tour desktop (English) and phone (Hindi) to the end, zero non-GET API calls, page restored after closing. Audio: 76 of 124 lines recorded (daily voice quota). Other modules listed as coming soon. needs_retesting: true."
##   - agent: "main"
##     message: "Guided tours: Purchases (46 beats) and AI Assistant (23 beats) tours added, both languages, narration recorded with Cloud TTS (all 262 lines across the three tours). Tour player now at app level (App.js) so it also runs on /assistant; assistant replies in demo mode are scripted (sandbox/assistantDemo.js), no AI calls or credits. Tour button glows with a short explanation on a user's first 3 visits to a page. Tested headless: Purchases desktop EN + phone HI, Assistant desktop EN + phone HI, Billing regression desktop EN; all to the end, zero non-GET API calls. Desktop pixel diff vs 979db36: only the new tour buttons on Billing, Purchases and Assistant differ. needs_retesting: true."
##   - agent: "main"
##     message: "Desktop sync no longer overwrites silently. Each change from the app carries the record's previous values (was); routes/desktop.js writes a field only if the cloud still holds that value, never recreates a record deleted in the cloud (no more empty shells), keeps a record deleted on the device if it changed elsewhere, and tells the app about overselling. Those come back as review items in the Sync Center (Keep this computer's / Keep the other, Bring it back / Leave it deleted, Keep it / Delete anyway, shelf count); the header chip shows 'N to review'. Bills always stand; a bill's stock_deducted is cut to what the cloud could actually give, so returns don't inflate stock. Desktop bill numbers end in the computer's number (-D1). Refused changes can now be dropped (cloud copy restored via POST /api/desktop/sync/docs). needs_retesting: true."
##   - agent: "main"
##     message: "Launch billing and accounts (Nov 12). One plan COMPLETE (₹3999 + 18% GST/yr, editable in admin Pricing; older plans closed to new buyers, existing subscribers unchanged; 20 daily AI credits via credit_config.daily_credits.COMPLETE). Cashfree checkout now adds GST server-side and takes GST invoice details (state, optional GSTIN with checksum). Every paid order gets a sequential GST tax invoice (DD/26-27/000001; CGST+SGST in UP, IGST elsewhere; SAC 998314; PDF stored in billing_invoices) and a welcome/receipt email with the PDF attached. Add-ons (services/billing/addons.js, account_addons): extra pharmacist users ₹79/month or ₹790/year, linked pharmacy ₹2000/year, renewals; all priced server-side. Linked pharmacies: pharmacies.account_id, switch from the pharmacy name (token carries pid; auth middleware validates it), records fully separate. One live web session per user (user_sessions, users.active_session_id, token sid); login elsewhere returns SESSION_ACTIVE_ELSEWHERE + one-time ticket, /auth/login/continue signs the other device out. Settings: Devices (sessions, history, team sessions, desktop apps) and Billing & plan (add-ons with end dates, renew, invoices). Pharmacist access (services/access/*): modules x view/create/edit/delete, rules (no credit bills, max discount, same-day edits, no due clearing, no supplier payments, no manual stock edits), pharmacies; enforced centrally in middleware/auth.js for every route and for desktop sync pushes; tree editor on Users with presets and copy-from-user; switch users on/off. Expiry: hourly job flips add-ons, reminders at 7/3/1 days and at expiry by email + notification, invoice/email retry. Admin: GST, add-on prices, invoice seller details, add-ons per customer with extend/end/grant, Invoices page with view/resend. Tests: backend e2e 130/130 (local Docker Mongo, mocked Cashfree, signed webhooks, negative and tampering cases), admin API 22/22, desktop offline API 16/16, desktop coverage check OK, web and admin builds pass, browser check of login takeover, switcher, billing tab, pricing page, invoice PDF. Not tested: real Cashfree sandbox payment, real SES/Brevo delivery with attachment, desktop app on a linked pharmacy. needs_retesting: true."
##   - agent: "main"
##     message: "Launch billing, round 2 (Nov 12). Prices: extra pharmacist user ₹199/month (₹1,990/year), linked pharmacy ₹3,499/year, all + GST; a one-time startup step moves stored values still at the old defaults (admin-changed values are kept). Logins: each user gets two live sessions, one computer and one phone (users.active_sessions {pc, mobile}; services/auth/deviceProof.js). Browsers make a non-extractable WebCrypto P-256 key (frontend/src/lib/deviceIdentity.js) and sign login/continue/refresh (X-Device-Proof, 10-min skew, replay store device_proofs); sessions are bound to the key so a copied refresh cookie fails (DEVICE_MISMATCH); wrong clock gets DEVICE_CLOCK + server_time and the app retries. Phone slot only when UA, client hints, touch, coarse pointer, screen and GPU all agree; a key once seen with desktop graphics stays a computer (auth_devices); no key = computer. Access in the UI: every route guarded (RequireAccess) with a 'Sorry, you can't open X' page that asks the owner in one tap (POST /api/account/access-request -> owner-only notification; notifications.admins_only hidden from pharmacists); add/edit/delete/pay/scan buttons hidden per module/action and restriction on Inventory, Billing, Purchases, Customers, Suppliers, Expiry, Returns, Short book, Restock, Dashboard, AI launcher; Settings pharmacy tab hidden or view-only; access re-read when the server denies or the tab returns. Tests: backend e2e 161/161, admin 22/22, desktop 16/16, builds pass."
##   - agent: "main"
##     message: "Tester's sheet (Software Fixes, all Pending rows, Nov 13). Billing: search by MRP ('dolo 30'), batch numbers in results, stock already on the bill taken off at once (search and AVAIL.), strip MRP in suggestions/batch picker, Near Expiry first ON/OFF hint, Cosmetics filter and category tag, editable line totals (discount or rate), 'Check before saving' (rate above MRP, expired batch, removed lines), removed lines kept in edit history with Restore, payments box on every unpaid bill (part payment, mark due paid, numbered history incl. mark-paid), Part paid / Due badge, Unpaid / Paid / Overdue (Udhar) / Items without rate filters (GET /bills is_paid false = $ne true, overdue, missing_rate), pay reminder days -> due_date + WhatsApp reminder, round-off setting (billing_round_off; bills.round_off, PDF line), day filter with prev/next, Revenue/Profit/Unpaid links to Reports (?tab=), search boxes reset per bill tab, list row stays in place on expand. Customers: advance credit (POST /customers/:id/advance, advance_credit + advance_ledger; record-payment payment_mode Advance and keep_extra), Monthly Account tab + statement PDFs (GET /customers/:id/statement, services/customerStatementPdf.js), word-start customer search. Purchases: rate alerts on net cost per pack (price-history current_net, last_purchase, rate_lowered) + bill-level rate change summary, auto margin from net, S-H1 per line only, All/Paid/Unpaid filter, total qty, Copy line, checked tick per line, 4-decimal rate from typed amount, catalog spelling kept for matched products, 'Not in stock (deleted)' line tag, Edit catalog + Merge same names from the product panel. Suppliers: ledger filters + payment history, DL number. Inventory: Set stock (can be negative, PATCH /inventory/:id/set-quantity), Edit details (GET /products/one, PUT), possible duplicates + merge (GET /inventory/duplicates), Missing details list (GET /products/missing) with AI fill / Ask AI. Catalog form: salt search (GET /medicines/salts), medicine type required for medicines, drug schedule field. AI enrich answers cached (ai_answer_cache, CLOUD_ONLY). Short book: MRP/rate/net/pack size, cheapest supplier + history, Medicines/Cosmetics sections, need-by date from billing. Restock: tick several + Order selected (POST /reminders/bulk-purchase-draft), How Restock works. Reports: Product Performance tab (GET /dashboard/product-performance) with Short book buttons. Settings: Expiry and Returns sections, near-expiry alternates (on/off, months). Tested: API checks against local Docker Mongo for each backend change; browser checks of billing new bill, unpaid filter, payments box, monthly account; frontend CI build. needs_retesting: true."
##   - agent: "main"
##     message: "Sales returns (Nov 19). Returns now opens on a choice: Sales returns or Purchase returns (?view=sales|purchase; the purchase screen is unchanged). Sales return = credit note against a bill (collection sales_returns, SR-YYYYMM-0001, routes/salesReturns.js, services/salesReturns.js, services/salesReturnPdf.js): return some units of any line or the whole bill, from the bill's Return button on Billing or from Returns > New Sales Return (bill picker by bill #, customer, mobile, medicine). The bill is netted down (line qty/amount/profit, bill total/profit/cost) so dashboard, reports, dues and payment-mode sums stay right; originals kept as original_* and the bill PDF still prints as invoiced with the returns noted. Money: what was still due is reduced first; anything already paid for the returned goods is refunded in Cash/UPI/Card (negative payment on the bill) or kept as the customer's advance credit (not for walk-ins); customer total_debt follows. Units go back to their batch, or are written off (damaged/expired, hand-typed lines). Bills with returns can't be edited, deleted or have delivery changed (409 BILL_HAS_RETURNS); bills with undelivered advance items can't take a return. Only the latest return on a bill can be cancelled: bill restored from its snapshot, refund entry removed, advance taken back (refused if already spent), restocked units taken out again (shortfall reported if resold). Access: /api/sales-returns under the returns module (billing update also allowed). Desktop: route mapped, sales_returns syncs two-way. Tests: new desktop/test/salesReturns.test.js 3/3 (part return + cash refund, whole bill to advance, locks, PDFs, cancel order, udhar dues, walk-in, bill discount), existing desktop API 16/16, frontend build passes, browser check on an isolated local database of the chooser, bill picker, part return with UPI refund, whole-bill return to advance from Billing, Returned / Part returned badges, edit lock, cancel. Not tested: against cloud MongoDB, pharmacist accounts with limited access, two computers making returns offline at once. needs_retesting: true."
##   - agent: "main"
##     message: "Schedules, Rx later, margin warnings, discount reminder, no blur, without-bill purchases (Nov 19). (1) Every drug schedule has its own tag and row accent: H1 violet, H sky, X fuchsia, NDPS black, G teal, C amber (components/ScheduleBadge.jsx; ScheduleH1Badge now wraps it). utils/scheduleH1.js adds normalizeSchedule/scheduleOf/scheduleLines: H1 by salt or mark, else the product's drug_schedule, else the medicine database's; flagScheduleH1 sets schedule_code on inventory/search results; bills store schedule_lines, purchases return them; bill PDF marks lines (Sch H / NDPS...). Tags on Inventory rows and detail, billing suggestions and lines, All bills rows and expanded lines, Purchases rows, lines and suggestions. (2) Schedule H1 prescription is no longer mandatory: checkBillPrescription only rejects an invalid id (PRESCRIPTION_INVALID); bills save prescription_pending; the Rx card says 'needed', Upload now, or later from Billing > Rx pending; POST /bills/:id/prescription attaches it later ('Rx pending · Upload' on the row); AI assistant can save H1 bills too. (3) Before a bill is created or edited: yellow modal at break-even (profit within ±₹0.50), red modal at a loss, with lines below cost (components/billing/MarginCheck.jsx); bills store margin_status; All bills tints those rows, tags them 'No profit' / 'Loss ₹x', and GET /bills takes rx_pending=true and margin=loss|break_even; GET /bills/flags gives the chip counts. (4) GET /bills/last-discount (customer id or mobile): new bill shows 'Last time they got ₹x off' when the customer's latest bill had a bill or line discount. (5) All blur removed: backdrop-blur classes stripped, the CSS rule that put a 12px backdrop blur on every dialog/sticky header removed, global backdrop-filter: none, dialog/popover keyframes no longer animate filter: blur (tailwind.config.js), decorative blur glows replaced by .soft-glow mask, inline blur styles removed (Reports tooltips, broadcasts, guide). Overlays bg-black/55. (6) Purchases: 'Bought without bill' checkbox on new/edit/draft (without_bill), 'Without bill' tag and 'No bill' in place of the invoice no., Without bill filter (GET /purchases?without_bill=true). Tested: API on an isolated local Docker Mongo replica set (H1 bill saved with prescription_pending, bad prescription id 400, schedule_lines H1/H/NDPS, profit/break_even/loss statuses, flags counts, all three filters, last-discount incl. line discounts, without_bill filter); browser check of All bills tags/tints/chips, new bill reminder, Rx card, yellow and red modals, saving an H1 bill without Rx, Purchases tags/filter/checkbox, Inventory tags, dialogs computed with no backdrop-filter/filter; frontend build passes. Not tested: uploading a prescription later (needs S3), edit-bill margin modal, desktop offline app, cloud MongoDB. needs_retesting: true."
##   - agent: "main"
##     message: "Release to production (Nov 30). Checked before merging main into production: desktop check-coverage (74 collections, 24 libraries), test:db 15/15, test:api 16/16, salesReturns 3/3, frontend production build with no warnings. Nov 19 features on the desktop offline database (scratch test): margin_status profit/break_even/loss on create and on edit, GET /bills/flags, margin and rx_pending filters, H1 bill saved as prescription_pending, prescription uploaded later and attached (POST /bills/:id/prescription, local store on desktop) clears the flag, bad prescription id 400, H1 bill PDF, last-discount by customer id and by mobile, purchases without_bill and filter. Browser check of the desktop web build on that database: All bills chips (Rx pending, Loss, No profit), tinted and tagged rows, S-H1 tag, new bill discount reminder, red loss modal then Save anyway, Purchases No bill / Without bill tag and filter; no console errors. Fixes: the support unread poll no longer runs on an offline desktop (every page change showed 'This needs internet'); salesReturns test filters its search by bill_id (bill numbers are per-second timestamps, so the first test's deleted bill could share the number). Not run here: test:sync (needs Docker; CI runs it), edit-bill margin modal in the browser, cloud MongoDB. needs_retesting: true."
##   - agent: "main"
##     message: "Billing without a mobile + desktop release reliability (Nov 30). Billing: only the customer name is required; Mobile is optional on new and edited bills (label and 'Optional' placeholder); Tab on an empty mobile no longer fills 0000000000; a picked customer with no mobile leaves the field empty. routes/bills.js customerForBill (create and edit): a real 10-digit mobile finds the customer first, else the same name in any capitals, else a new customer is saved (no mobile) so the dropdown offers them next time; filler mobiles like 0000000000 never match; same name with a different real mobile is a new customer; a customer saved without a mobile gets the one a later bill brings. Desktop pipelines: the sync test (Docker cloud copy) is tried a second time before the release is blocked; the version history notes run from the last version actually published (latest.json commit), so changes in a failed build aren't lost. Tested: desktop server API test of the five customer cases, desktop check/db/api/salesReturns and the Nov 19 tests, web build, browser check of a name-only bill and picking that customer again. needs_retesting: true."
##   - agent: "main"
##     message: "Optional customer details on bills (Nov 30). New bill: 'More details' button beside Doctor opens components/billing/CustomerMoreDetails.jsx with Address, City, Pincode, Gender, Date of birth (age shown), GSTIN; a picked customer fills them in (badge shows how many are saved). All optional; what's typed must be right: lib/customerDetails.js (frontend) and utils/customerDetails.js (server) check pincode 6 digits not starting 0, GSTIN 15-character format (uppercased), date of birth real/not future/within 120 years, city letters only, address 3+ characters, gender Male/Female/Other; mobile (10 digits starting 6-9, +91/0 allowed) and email are checked when filled, on new and edited bills. Wrong entries show under the field and block saving; the server answers 400 CUSTOMER_DETAILS before any stock or bill is touched. POST/PUT /bills save filled details onto the customer (blanks never wipe); POST/PUT /customers accept the same fields ('' clears). Bill PDF BILLED TO adds city - pincode and GSTIN. Tested: desktop server API (details saved, 8 kinds of wrong input refused with nothing saved, picked customer updated without wiping, bill edit, customers create/edit checks, plain bill unchanged), all desktop suites, web build, browser: bad pincode blocked with message, letters stripped from pincode, GSTIN uppercased, save, details filled back on picking the customer. needs_retesting: true."
##   - agent: "main"
##     message: "Walk-in quick billing + new customers need a mobile (Nov 30). Billing: Walk-in is its own option (link beside Customer Name, the dropdown's bottom row when nothing is typed, Tab on an empty name): no customer saved, mobile/email disabled, More details hidden; old 'Walk-in' customer records are hidden from the dropdown (picking one bills as walk-in). A new customer typed in needs name + a 10-digit mobile starting 6-9 (Mobile * label, message under the field); customers picked from the list are kept as they are; address and the rest stay optional. Server (routes/bills.js billCustomerRule, create and edit, before stock is touched): walk-in (walk_in, empty name or 'Walk-in') links no customer and can't be udhar/advance (400 CUSTOMER_NEEDED); a name not on file without a valid mobile is 400 CUSTOMER_MOBILE. AI assistant bill card warns when a new customer has no mobile. Tested: desktop server API (walk-in variants save no customer, walk-in udhar/advance refused, 4 bad mobiles refused with no stock taken, +91 mobile saved as 10 digits, existing by name/mobile/picked, udhar for a real customer, edits), all desktop suites, web build, browser: Walk-in link and row, Mobile * with message, save after entering mobile. Not checked in the browser: a full walk-in save and the walk-in udhar message. needs_retesting: true."
##   - agent: "main"
##     message: "Motion pass: sign-in companion, code-built brand intro, theme switch, assistant face (Dec 1). (1) components/mascot/RxBuddy.jsx on LoginPage: the Rx bottle from the mark; eyes follow the pointer, read along the email caret, cap slides over its eyes for the password, peeks when the password is shown, rattles while signing in, X-eyes + red flush + head shake on a wrong password, dozes when rate-limited (429), pops its cap with pill/plus confetti on success (sign-in waits 900ms for it via holdIntro). (2) components/motion/IntroFilm.jsx rebuilt in code (the two mp4s removed): stand rises, the D sweeps in, its screen flickers on, the bottle drops in with a squash and sparkles, DavaDesk rises letter by letter, a heartbeat line runs under it, the tagline types in; then the screen irises down into the top-bar logo ([data-brand-logo] in DashboardLayout) as the mark flies into place. Click or any key skips; reduced motion just fades. (3) lib/themeTransition.js switchTheme: view transition where the new theme opens as a circle from the pressed button and settles from a slight zoom while the old sinks and dims; colour transitions held during the switch; sun/moon icon spins (ThemeIcon); used by ThemeToggle, the top bar, the phone menu and the saved-setting load; repeat requests while one runs are ignored; no view transitions or reduced motion = instant. (4) components/assistant/AssistantFace.jsx: orange orb with violet rim and sheen; face pans to follow the pointer, blinks, looks at the caret and smiles while the box is focused, thinks (eyes up, fast sheen, orbiting dot), beams when poked, dozes after 20s idle; on the assistant welcome screen, in the thinking line and on the floating launcher. Tested: CI=true web build (no warnings), browser on a local build: bubble + moods for idle, email (reading along), password (cap down), peek, network error (X eyes, red), intro frames through the iris landing on the nav logo, theme switch (transition runs; the hidden pane renders at 2 fps so timing wasn't judged), assistant face tracking and listening. Not tested: a real successful sign-in (confetti then intro) and the 429 dozing state, both need the cloud backend. needs_retesting: true."
##   - agent: "main"
##     message: "Motion pass, round 2 (Dec 1). Intro (components/motion/IntroFilm.jsx): the stage follows the theme (warm off-white in light, warm near-black in dark; wordmark and tagline colours follow); tagline is now 'Pharmacy Management Simplified'; playIntro(pharmacy) from completeLogin: when the pharmacy has a logo_url (preloaded during the brand part), the DavaDesk mark turns over like a card to the pharmacy's logo while the wordmark flips to the pharmacy name ('on DavaDesk' under it), then the logo flies into the top-bar logo ([data-brand-logo]) and the name into the top-bar name ([data-brand-name]) as the screen irises in; no logo (or it fails to load) = the DavaDesk exit as before. Slogan 'Pharmacy Management Simplified' under the logo on login, register, forgot password, reset link, download and the auth left panel. DavaDesk AI is now the same Rx bottle (components/mascot/RxBuddy.jsx variant=\"ai\": violet-indigo cap, violet-pink-orange label with a twinkling sparkle and 'AI', shimmer across the glass, orbiting sparks while thinking) on the assistant welcome screen (reads along the caret while typing), the thinking line and the floating launcher; the orb face was removed. Both bottles doze off after 20s with no pointer/key activity (eyes closed, slump, breathing, z's, 'Zzz…' bubble on sign-in) and hop when poked. Tested: CI=true build, browser on a local build: light intro, flip to a stand-in pharmacy logo and name, landing on the dashboard; dark intro; AI bottle on the assistant page and launcher. needs_retesting: true."
##   - agent: "main"
##     message: "Plans, feature access, custom packages, end dates (Dec 1). (1) Feature tree (backend-node/services/access/features.js, copy in admin-backend; a test keeps them identical): 15 modules, 50 features, 97 action leaves (view/create/edit/delete/use), every API mount mapped (a test fails if server.js gains an unmapped mount; unmapped mounts are refused). Rule sets {grant, revoke}, most specific node wins, layered plan -> custom package -> account overrides -> pharmacy overrides. Stored on the pharmacy doc (plan_access copy of plans.access with version, subscription.package, access_overrides, account_overrides on linked pharmacies), so the desktop app enforces offline from the pulled record. middleware/auth.js checks every request fresh (403 FEATURE_LOCKED {feature, upgrade}); skipped while the subscription isn't active so SUBSCRIPTION_* still answers. Desktop sign-in/session refused when desktop.app is off (older apps see SUBSCRIPTION_EXPIRED and push pending work). (2) New plan ESSENTIAL shown as 'DavaDesk Basic', Rs 1,999 + GST/yr, rules * minus ai; seeded once by ensureLaunchCatalogue; legacy BASIC renamed 'Basic (old plan)'; legacy plans keep full access. AI blocked at the routes (assistant incl. conversations, voice, scans, scan status, enrich, ai-tips, imports, credit packs, engine) and below them (decideTurn PLAN_NO_AI, canSpend, scan requireCredits + scan worker re-check, aiLayout for user imports, credit checkout service, daily allowance 0). (3) Upgrades: money credit = taxable paid x unused days / term days, off the new plan's price after offers/codes, GST on the rest, new plan a full term from today (credit beyond the price becomes days); same-plan renewals still carry days. Invoice line shows the credit. (4) PACKAGE promo codes (admin: name, features from the tree, price before GST, days, code expiry, uses, optional lock to one pharmacy); app: /api/billing/code, /quote {package_code}, /checkout {package_code} through Cashfree with GST invoice; sub.plan CUSTOM + package, access exactly the package. (5) Admin: plan contents editor on Pricing (applies to every pharmacy on the plan at once, cron plan-access-sync every 10 min as backstop), Access drawer per pharmacy (Plan/On/Off at module/feature/action, note, audit; main pharmacy's overrides copied to linked ones), plan names everywhere, Set end date (any date; past = ends now; before start refused; ledger SET_END_DATE row, users mirror, linked pharmacies, trial reminder re-armed; notices/licences/daily credits key on ends_at). (6) App: user.features on /auth/me, can() also checks the pharmacy, AI entry points stay visible and open an upgrade dialog with today's pro-rated price, locked pages for direct URLs, upgrade page with Basic/Complete cards, pro-rated upgrade prices, package card. Not tested: real Cashfree sandbox payment, cloud MongoDB (test:sync), the scan worker path (needs Redis). needs_retesting: true."
##   - agent: "main"
##     message: "Forms & bills settings (Dec 1). Settings > Forms & bills (owner/admin edits, everyone can view): for Billing (customer mobile for new customers [default required], email, doctor, address, city, pincode, gender, DOB, GSTIN, payment mode), Purchases (invoice no. unless 'Bought without bill', batch, expiry, MRP, HSN on every line, payment mode) and Suppliers (phone, email, address, GSTIN, DL no.) each field is Required or Optional. Stored on pharmacies.form_rules (utils/formRules.js; defaults = previous behaviour), so it reaches the desktop app; GET/PUT /api/pharmacy/form-rules; enforced on POST/PUT bills, purchases (drafts never), suppliers (400 FIELD_REQUIRED {form, field}); the app marks and checks the same before saving. Mobile optional: a new customer saves without one, a typed wrong one is still refused; walk-in never asks for customer fields. Fixed on the way: supplier quick-add and edit sent phone/gstin that the server dropped. Bill PDF terms (utils/billTerms.js): default list in Settings (on/off, up to 8 points, 160 characters each, 600 in all, word and character counters), editable per bill in both PDF dialogs (kept on bills.terms, 'Use the terms from Settings' resets); POST /bills/:id/pdf {terms}. Every format wraps them with a hanging indent: A4/A5 full width flowing onto a new page, receipts at the end, A5 wide up to 3 lines under the remarks, longer on a terms page of its own. Logo: empty or transparent edges trimmed (sharp, cloud), fills the A5 wide box edge to edge and keeps its shape on A4/A5. needs_retesting: true."
##   - agent: "main"
##     message: "Admin panel: routes and CRM (Dec 3). (1) Every page and nested view has its own address (admin-frontend/src/App.jsx, react-router-dom 7; user/pharmacy/promo popups are routes over the page; scripts/spa-fallback.mjs writes index.html per page for hosting). (2) CRM at /crm (overview, this week, leads, lead, converted, payments, activity, settings); API admin-backend/routes/crm.js + services/crm. One lead = the owner who registered, with extra users and linked pharmacies shown on it. Only money received counts as paid (order PAID, amount > 0, not marked not_a_sale); granted is separate everywhere (dashboard, users, funnel, CRM). services/crm/baseline.js corrects PROD's history once, on the first CRM/dashboard/users open: payments before 3 Dec 2026 of anyone but TRUCARE PHARMACY and JOHN CHEMIST AND COSMETICS are marked granted, reversible in CRM > Payments. (3) Contact = checkpoint, then finish popup (answered / didn't answer / didn't connect + time rung, lead type incl. custom, notes, call again, WhatsApp by wa.me). 3 a week per lead, Monday to Sunday IST, past weeks kept. Every contact, type change, custom type, note and manual conversion carries who did it. (4) Phones: tables are cards (components/DataTable.jsx), popups keep 28px under the last item, dropdown arrows have room. A page that crashes shows a message instead of blanking the panel. Tests: desktop/test/crm.test.js (7) in test:api, 52/52 pass; admin-frontend build passes; every page opened on seeded data at 375px and 1280px with no sideways overflow. needs_retesting: true on PROD data: the two paid customers and their amounts could not be checked from here (database not reachable)."
##   - agent: "main"
##     message: "Purchase bill scan made clear (Dec 3). /scan opens on Purchase bill (was product packs), listed first; tabs say 'Reads all items' and 'Reads 1 product only'. Purchase bill asks for a photo of every page, up to 10. Single product has a note that it reads one product, not a bill, with a link to the bill tab; photos already added move across and are made again at that tab's size. 'Supplier invoice' reads 'purchase bill' on the scan page, menus, dashboard and tour. Phones: the Purchases page has a full-width 'AI purchase bill scan' card, and the Scan button in the bottom bar lists it first. The AI reading itself is unchanged. Checked at 375px and 1280px on sample data with a stand-in for the AI reply. needs_retesting: false"
