const express = require("express");
const features = require("../services/access/features");
const formRules = require("../utils/formRules");
const billTerms = require("../utils/billTerms");
const router = express.Router();
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const { v4: uuidv4 } = require("uuid");
const { auth } = require("../middleware/auth");
const { sendOTPEmail, sendWelcomeEmail } = require("../services/email");
const { issueOtp, verifyOtp, sendOtpError, OtpError } = require("../services/auth/otp");
const tokens = require("../services/auth/tokens");
const attempts = require("../services/auth/attempts");
const schemas = require("../services/auth/schemas");
const resetLinks = require("../services/auth/resetLinks");
const subscriptions = require("../services/billing/subscriptions");
const sessions = require("../services/auth/sessions");
const deviceProof = require("../services/auth/deviceProof");
const account = require("../services/account");
const permissions = require("../services/access/permissions");

const BCRYPT_ROUNDS = 12;
// Unverified signups are kept for 14 days: admin's lead CRM follows up on them
const PENDING_TTL_MS = 14 * 24 * 60 * 60 * 1000;
// Compared against when the email doesn't exist, so response timing doesn't
// reveal which emails have accounts.
const DUMMY_HASH = bcrypt.hashSync("davadesk-timing-equaliser", 10);

const db = () => mongoose.connection.db;

const normalizePharmacy = (pharmacy) => ({
  id: pharmacy?.id || null,
  name: pharmacy?.name || "",
  location: pharmacy?.location || "",
  license_no: pharmacy?.license_no || "",
  years_old: pharmacy?.years_old || null,
  logo_url: pharmacy?.logo_url || null,
  contact: pharmacy?.contact || "",
  pan: pharmacy?.pan || "",
  bank_name: pharmacy?.bank_name || "",
  bank_ifsc: pharmacy?.bank_ifsc || "",
  bank_acc_no: pharmacy?.bank_acc_no || "",
  bank_holder: pharmacy?.bank_holder || "",
  upi_id: pharmacy?.upi_id || "",
  gst_no: pharmacy?.gst_no || "",
  created_at: pharmacy?.created_at || null,
  // Settings, Forms: which fields the pharmacy wants filled
  form_rules: formRules.rulesOf(pharmacy),
  // Bill PDF terms and conditions (default text, shown on every bill unless changed on it)
  bill_terms: billTerms.termsOf(pharmacy),
});

// The only user fields ever sent to the client.
// `resolved`: the pharmacy's features as the auth middleware worked them out
// (fresher in the cloud); otherwise read from the pharmacy document
const publicUser = (user, pharmacy, resolved = null) => {
  const subscription = subscriptions.describe(pharmacy?.subscription);
  const active = subscription.status === "ACTIVE" || subscription.status === "TRIAL";
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    mobile: user.mobile,
    phone: user.mobile,
    role: user.role,
    pharmacy_id: user.pharmacy_id,
    is_primary_admin: !!user.is_primary_admin,
    image_url: user.image_url || null,
    created_at: user.created_at || null,
    subscription_plan: active ? subscription.plan : null,
    subscription_expiry: active ? subscription.ends_at : null,
    subscription,
    // Early access terms accepted (version + when), or null
    early_access_terms: user.early_access_terms
      ? { version: user.early_access_terms.version || 1, accepted_at: user.early_access_terms.accepted_at }
      : null,
    // Welcome tour: null until the user finishes or skips it
    tour: user.onboarding_tour
      ? { status: user.onboarding_tour.status, version: user.onboarding_tour.version || 1, at: user.onboarding_tour.at }
      : null,
    // What this user may do (the server enforces the same rules)
    access: accessView(user),
    // What the pharmacy may use: plan, custom package, DavaDesk's overrides
    features: features.view(resolved || features.resolve(pharmacy)),
  };
};

function accessView(user) {
  const eff = permissions.effective(user);
  return {
    full: eff.full,
    is_owner: !!user.is_primary_admin,
    modules: eff.modules,
    restrictions: eff.full ? {} : eff.restrictions,
    pharmacies: eff.pharmacies,
  };
}

// The pharmacies a user can switch between, and which one is open
async function pharmaciesView(user, activeId) {
  const list = await account.accountPharmacies(db(), user.home_pharmacy_id || user.pharmacy_id);
  const allowed = account.allowedPharmacyIds(user, list);
  return {
    active_pharmacy_id: activeId,
    account_id: user.home_pharmacy_id || user.pharmacy_id,
    pharmacies: list
      .filter((p) => allowed.includes(p.id))
      .map((p) => ({
        id: p.id,
        name: p.name || "Pharmacy",
        location: p.location || "",
        logo_url: p.logo_url || null,
        primary: p.id === (user.home_pharmacy_id || user.pharmacy_id),
        active: subscriptions.isActive(p.subscription),
        ends_at: p.subscription?.ends_at || null,
      })),
  };
}

async function sessionResponse(req, res, user, extra = {}, ident = null) {
  const active = await account.resolveActivePharmacy(db(), user, user.last_pharmacy_id);
  if (!active.pharmacyId) {
    return res.status(403).json({ code: "NO_PHARMACY_ACCESS", detail: "You don't have access to any pharmacy on this account. Ask the owner." });
  }
  const pharmacy = await db().collection("pharmacies").findOne({ id: active.pharmacyId }, { projection: { _id: 0 } });
  const { accessToken, refreshToken, session } = await tokens.startSession(db(), user, req, { pharmacyId: active.pharmacyId, ident });
  tokens.setRefreshCookie(req, res, refreshToken);
  return res.json({
    ...extra,
    session_slot: session.slot,
    token: accessToken,
    user: publicUser(user, pharmacy),
    pharmacy: normalizePharmacy(pharmacy),
    ...(await pharmaciesView(user, active.pharmacyId)),
  });
}

const SEAT_TEXT = {
  SEAT_EXPIRED: "Your user licence has expired. Ask the pharmacy owner to renew it from Users.",
  SEAT_REQUIRED: "Your user account doesn't have a licence yet. Ask the pharmacy owner to add one from Users.",
};

const sendCode = async (email, name, purpose, scenario, data = null) => {
  const otp = await issueOtp(db(), { purpose, subject: email, data });
  const sent = await sendOTPEmail(email, name, otp, scenario);
  if (!sent) {
    throw new OtpError("EMAIL_FAILED", "We couldn't send the verification email. Please try again shortly.", 503);
  }
};

// POST /api/auth/register — stage the signup; nothing is created until the
// email is verified.
router.post("/register", async (req, res, next) => {
  try {
    const data = schemas.validate(schemas.registerSchema, req.body, res);
    if (!data) return;

    const existing = await db().collection("users").findOne({ email: data.email }, { projection: { verified: 1 } });
    if (existing && existing.verified !== false) {
      return res.status(409).json({
        code: "EMAIL_EXISTS",
        detail: "An account with this email already exists. Sign in or reset your password.",
      });
    }

    const now = new Date();
    await db().collection("pending_registrations").updateOne(
      { email: data.email },
      {
        $set: {
          email: data.email,
          name: data.name,
          mobile: data.mobile,
          password_hash: await bcrypt.hash(data.password, BCRYPT_ROUNDS),
          pharmacy: {
            name: data.pharmacy.name,
            location: data.pharmacy.location,
            license_no: data.pharmacy.license_no || null,
            years_old: data.pharmacy.years_old || null,
          },
          ip: req.ip,
          updated_at: now,
          expires_at: new Date(now.getTime() + PENDING_TTL_MS),
        },
        $setOnInsert: { id: uuidv4(), created_at: now },
      },
      { upsert: true }
    );

    await sendCode(data.email, data.name, "signup", "signup");
    res.status(201).json({
      message: "We've sent a 6-digit code to your email.",
      email: data.email,
      email_sent: true,
    });
  } catch (error) {
    sendOtpError(res, error, next);
  }
});

// Create the pharmacy + owner from a verified pending registration.
async function materializeRegistration(pending) {
  const now = new Date().toISOString();
  const pharmacyId = uuidv4();
  const userId = uuidv4();
  const user = {
    id: userId,
    name: pending.name,
    email: pending.email,
    mobile: pending.mobile,
    password_hash: pending.password_hash,
    role: "ADMIN",
    pharmacy_id: pharmacyId,
    is_primary_admin: true,
    verified: true,
    token_version: 0,
    image_url: null,
    subscription_id: null,
    subscription_plan: null,
    subscription_expiry: null,
    created_at: now,
  };
  await db().collection("pharmacies").insertOne({
    id: pharmacyId,
    name: pending.pharmacy.name,
    location: pending.pharmacy.location,
    license_no: pending.pharmacy.license_no || null,
    years_old: pending.pharmacy.years_old || null,
    logo_url: null,
    subscription: null,
    created_at: now,
  });
  try {
    await db().collection("users").insertOne(user);
  } catch (err) {
    await db().collection("pharmacies").deleteOne({ id: pharmacyId });
    if (err.code === 11000) {
      throw new OtpError("EMAIL_EXISTS", "An account with this email already exists. Sign in instead.", 409);
    }
    throw err;
  }
  await db().collection("pending_registrations").deleteOne({ email: pending.email });
  sendWelcomeEmail(user.email, user.name, pending.pharmacy.name).catch(() => {});
  return user;
}

// POST /api/auth/verify-otp — completes signup (or verifies a legacy
// unverified account) and starts a session.
router.post("/verify-otp", async (req, res, next) => {
  try {
    const data = schemas.validate(schemas.verifySchema, req.body, res);
    if (!data) return;

    await verifyOtp(db(), { purpose: "signup", subject: data.email, otp: data.otp });

    const pending = await db().collection("pending_registrations").findOne({ email: data.email });
    let user;
    if (pending) {
      user = await materializeRegistration(pending);
    } else {
      user = await db().collection("users").findOne({ email: data.email });
      if (!user) throw new OtpError("OTP_INVALID", "Invalid or expired code");
      if (user.verified === false) {
        await db()
          .collection("users")
          .updateOne({ id: user.id }, { $set: { verified: true }, $unset: { otp: "", otp_expiry: "", otp_attempts: "" } });
        user.verified = true;
      }
    }

    return sessionResponse(req, res, user, { message: "Email verified successfully" });
  } catch (error) {
    sendOtpError(res, error, next);
  }
});

// POST /api/auth/resend-otp — same generic answer whether or not the email
// is pending, so it can't be used to probe for accounts.
router.post("/resend-otp", async (req, res, next) => {
  try {
    const data = schemas.validate(schemas.emailSchema, req.body, res);
    if (!data) return;

    const pending = await db().collection("pending_registrations").findOne({ email: data.email });
    const legacy = pending
      ? null
      : await db().collection("users").findOne({ email: data.email, verified: false }, { projection: { name: 1 } });
    if (pending || legacy) {
      await sendCode(data.email, (pending || legacy).name, "signup", "verification");
    }
    res.json({ message: "If this email is awaiting verification, a new code has been sent.", email_sent: true });
  } catch (error) {
    sendOtpError(res, error, next);
  }
});

// POST /api/auth/login
router.post("/login", async (req, res, next) => {
  try {
    const data = schemas.validate(schemas.loginSchema, req.body, res);
    if (!data) return;

    const lockKey = `login:${data.email}`;
    const lock = await attempts.lockStatus(db(), lockKey);
    if (lock.locked) {
      return res.status(429).json({
        code: "ACCOUNT_LOCKED",
        detail: `Too many failed attempts. Try again in ${Math.ceil(lock.retryAfter / 60)} minute(s) or reset your password.`,
        retry_after: lock.retryAfter,
      });
    }

    const user = await db().collection("users").findOne({ email: data.email });
    const hash = user ? user.password_hash || user.password : null;
    const valid = await bcrypt.compare(data.password, hash || DUMMY_HASH);
    if (!user || !hash || !valid) {
      const r = await attempts.recordFailure(db(), lockKey);
      return res.status(401).json({
        code: "INVALID_CREDENTIALS",
        detail: r.locked
          ? "Too many failed attempts. Your account is locked for 15 minutes."
          : "Invalid email or password",
      });
    }
    await attempts.clearFailures(db(), lockKey);

    if (user.verified === false) {
      return res.status(403).json({ code: "EMAIL_NOT_VERIFIED", detail: "Email not verified", email: user.email });
    }

    // Transparently upgrade old bcrypt cost factors
    if (bcrypt.getRounds(hash) < BCRYPT_ROUNDS) {
      bcrypt
        .hash(data.password, BCRYPT_ROUNDS)
        .then((h) => db().collection("users").updateOne({ id: user.id }, { $set: { password_hash: h }, $unset: { password: "" } }))
        .catch(() => {});
    }
    if (user.disabled_at) {
      return res.status(403).json({ code: "USER_DISABLED", detail: "This user has been switched off by the pharmacy owner." });
    }
    const seat = await account.seatProblem(db(), user);
    if (seat) return res.status(403).json({ code: seat, detail: SEAT_TEXT[seat] });

    // One computer and one phone: if another device holds this device's
    // slot, ask before taking over
    const ident = await deviceProof.identify(db(), req, "login");
    if (ident.proof_code === "DEVICE_PROOF_STALE") return res.status(400).json({ code: "DEVICE_CLOCK", detail: "Your device clock is off.", server_time: Date.now() });
    const decision = await sessions.loginDecision(db(), user, ident);
    if (decision.conflict) {
      const ticket = await sessions.issueTicket(db(), user, req, ident);
      const what = deviceProof.SLOT_LABEL[ident.slot];
      return res.status(409).json({
        code: "SESSION_ACTIVE_ELSEWHERE",
        detail: `Your account is already signed in on another ${what}.`,
        slot: ident.slot,
        session: sessions.publicSession(decision.session),
        ticket,
      });
    }

    return sessionResponse(req, res, user, {}, ident);
  } catch (error) {
    next(error);
  }
});

// POST /api/auth/login/continue { ticket } — sign the other device out and
// this one in. The ticket is single use, five minutes, this browser only.
router.post("/login/continue", async (req, res, next) => {
  try {
    const ident = await deviceProof.identify(db(), req, "continue");
    if (ident.proof_code === "DEVICE_PROOF_STALE") return res.status(400).json({ code: "DEVICE_CLOCK", detail: "Your device clock is off.", server_time: Date.now() });
    const t = await sessions.consumeTicket(db(), req.body?.ticket, req, ident);
    if (!t) return res.status(401).json({ code: "TICKET_INVALID", detail: "That sign-in has expired. Please sign in again." });
    const user = await db().collection("users").findOne({ id: t.user_id });
    if (!user || user.verified === false || user.disabled_at || (user.token_version || 0) !== (t.token_version || 0)) {
      return res.status(401).json({ code: "TICKET_INVALID", detail: "That sign-in has expired. Please sign in again." });
    }
    const seat = await account.seatProblem(db(), user);
    if (seat) return res.status(403).json({ code: seat, detail: SEAT_TEXT[seat] });
    return sessionResponse(req, res, user, { signed_out_other: true }, ident);
  } catch (error) {
    next(error);
  }
});

// GET /api/auth/me
router.get("/me", auth, async (req, res, next) => {
  try {
    const pharmacy = await db().collection("pharmacies").findOne({ id: req.user.pharmacy_id }, { projection: { _id: 0 } });
    res.json({ user: publicUser(req.user, pharmacy, req.features), pharmacy: normalizePharmacy(pharmacy), ...(await pharmaciesView(req.user, req.user.pharmacy_id)) });
  } catch (error) {
    next(error);
  }
});

// POST /api/auth/switch-pharmacy { pharmacy_id } — work in another pharmacy
// of the account. Returns a new access token for it.
router.post("/switch-pharmacy", auth, async (req, res, next) => {
  try {
    const target = typeof req.body?.pharmacy_id === "string" ? req.body.pharmacy_id : "";
    if (!req.sessionId) return res.status(400).json({ detail: "Switch pharmacies from the web app" });
    const list = await account.accountPharmacies(db(), req.account_id);
    if (!account.allowedPharmacyIds(req.user, list).includes(target)) {
      return res.status(403).json({ code: "PHARMACY_ACCESS_DENIED", detail: "You don't have access to that pharmacy" });
    }
    await sessions.setActivePharmacy(db(), req.sessionId, target, req.user.id);
    const user = { ...req.user, pharmacy_id: target };
    const pharmacy = await db().collection("pharmacies").findOne({ id: target }, { projection: { _id: 0 } });
    res.json({
      token: tokens.signAccess(user, { sid: req.sessionId, pid: target }),
      user: publicUser(user, pharmacy),
      pharmacy: normalizePharmacy(pharmacy),
      ...(await pharmaciesView(user, target)),
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/auth/refresh — rotates the httpOnly refresh cookie
router.post("/refresh", async (req, res, next) => {
  try {
    const presented = tokens.readRefreshCookie(req);
    if (!presented) {
      return res.status(401).json({ code: "NO_SESSION", detail: "Not signed in" });
    }
    const result = await tokens.rotate(db(), presented, req);
    tokens.setRefreshCookie(req, res, result.refreshToken);
    res.json({ token: result.accessToken });
  } catch (error) {
    if (error instanceof tokens.TokenError) {
      // A wrong clock isn't a reason to sign out: the app retries with the server time
      if (error.code === "DEVICE_CLOCK") return res.status(401).json({ code: error.code, detail: error.message, server_time: Date.now() });
      tokens.clearRefreshCookie(req, res);
      return res.status(401).json({ code: error.code, detail: error.message });
    }
    next(error);
  }
});

// POST /api/auth/logout — ends this device's session only. No access token
// required, so an expired session can still sign out cleanly.
router.post("/logout", async (req, res, next) => {
  try {
    const presented = tokens.readRefreshCookie(req);
    if (presented) await tokens.revokeByToken(db(), presented);
    tokens.clearRefreshCookie(req, res);
    res.json({ message: "Logged out successfully" });
  } catch (error) {
    next(error);
  }
});

// POST /api/auth/logout-all — every device, and invalidates live access tokens
router.post("/logout-all", auth, async (req, res, next) => {
  try {
    await db().collection("users").updateOne({ id: req.user.id }, { $inc: { token_version: 1 } });
    await tokens.revokeAllForUser(db(), req.user.id, "logout_all");
    tokens.clearRefreshCookie(req, res);
    res.json({ message: "Signed out of all devices" });
  } catch (error) {
    next(error);
  }
});

// POST /api/auth/forgot-password — always the same answer
router.post("/forgot-password", async (req, res, next) => {
  try {
    const data = schemas.validate(schemas.emailSchema, req.body, res);
    if (!data) return;
    const user = await db()
      .collection("users")
      .findOne({ email: data.email, verified: { $ne: false } }, { projection: { name: 1 } });
    if (user) {
      try {
        await sendCode(data.email, user.name, "reset", "forgot_password");
      } catch (err) {
        // Cooldowns are surfaced (the UI shows a timer); delivery failures are
        // only logged so the response stays identical for unknown emails.
        if (err instanceof OtpError && err.status === 429) throw err;
        console.warn("[Auth] reset code not sent:", err.message);
      }
    }
    res.json({ message: "If an account exists for this email, we've sent a reset code." });
  } catch (error) {
    sendOtpError(res, error, next);
  }
});

// POST /api/auth/reset-password { email, otp, password }
router.post("/reset-password", async (req, res, next) => {
  try {
    const data = schemas.validate(schemas.resetSchema, req.body, res);
    if (!data) return;
    await verifyOtp(db(), { purpose: "reset", subject: data.email, otp: data.otp });

    const user = await db().collection("users").findOne({ email: data.email });
    if (!user) throw new OtpError("OTP_INVALID", "Invalid or expired code");

    await db()
      .collection("users")
      .updateOne(
        { id: user.id },
        {
          $set: { password_hash: await bcrypt.hash(data.password, BCRYPT_ROUNDS), password_changed_at: new Date().toISOString() },
          $unset: { password: "" },
          $inc: { token_version: 1 },
        }
      );
    await tokens.revokeAllForUser(db(), user.id, "password_reset");
    await attempts.clearFailures(db(), `login:${data.email}`);
    tokens.clearRefreshCookie(req, res);
    res.json({ message: "Password updated. Please sign in with your new password." });
  } catch (error) {
    sendOtpError(res, error, next);
  }
});

// ---------------------------------------------------------------------------
// Admin-issued reset links. The token comes in the body (the page reads it
// from the URL fragment), never in the path or query.

const linkError = (res, err, next) => (err instanceof resetLinks.LinkError ? res.status(err.status).json({ code: err.code, detail: err.message }) : next(err));
const tokenOf = (body) => (typeof body?.token === "string" ? body.token : "");

// POST /api/auth/reset-link/check { token } -> who the link is for
router.post("/reset-link/check", async (req, res, next) => {
  res.set("Cache-Control", "no-store");
  try {
    const { link, user } = await resetLinks.findUsable(db(), tokenOf(req.body));
    await db().collection(resetLinks.COLLECTION).updateOne({ id: link.id, opened_at: null }, { $set: { opened_at: new Date() } });
    res.json({ name: String(user.name || "").split(" ")[0] || null, email: resetLinks.maskEmail(user.email), expires_at: link.expires_at });
  } catch (error) {
    linkError(res, error, next);
  }
});

// POST /api/auth/reset-link/complete { token, password }
router.post("/reset-link/complete", async (req, res, next) => {
  res.set("Cache-Control", "no-store");
  try {
    const token = tokenOf(req.body);
    const parsed = schemas.password.safeParse(req.body?.password);
    if (!parsed.success) return res.status(400).json({ code: "VALIDATION_ERROR", field: "password", detail: parsed.error.issues[0]?.message || "Invalid password" });
    // Checked before claiming, so a bad request doesn't burn the link
    const { user } = await resetLinks.findUsable(db(), token);
    const hash = await bcrypt.hash(parsed.data, BCRYPT_ROUNDS);
    const link = await resetLinks.claim(db(), token, { ip: req.ip, ua: req.get("user-agent") });
    if (!link || link.user_id !== user.id) throw new resetLinks.LinkError();

    const now = new Date();
    await db()
      .collection("users")
      .updateOne({ id: user.id }, { $set: { password_hash: hash, password_changed_at: now.toISOString() }, $unset: { password: "" }, $inc: { token_version: 1 } });
    // Every signed-in device is signed out; other links for this user stop working
    await tokens.revokeAllForUser(db(), user.id, "password_reset_link");
    await db().collection(resetLinks.COLLECTION).updateMany({ user_id: user.id, used_at: null, revoked_at: null }, { $set: { revoked_at: now, revoked_reason: "PASSWORD_CHANGED" } });
    await attempts.clearFailures(db(), `login:${user.email}`);
    tokens.clearRefreshCookie(req, res);
    res.json({ message: "Password updated. Please sign in with your new password.", email: user.email });
  } catch (error) {
    linkError(res, error, next);
  }
});

module.exports = router;
module.exports.publicUser = publicUser;
module.exports.normalizePharmacy = normalizePharmacy;
module.exports.pharmaciesView = pharmaciesView;
