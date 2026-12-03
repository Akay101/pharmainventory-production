import axios from "axios";

// Storage Keys
export const STORAGE_KEYS = {
  TOKEN: "davadesk_admin_token",
  REFRESH: "davadesk_admin_refresh",
  USER: "davadesk_admin_user",
  SESSION_START: "davadesk_session_start",
  ENV: "davadesk_admin_env",
};

export const SESSION_MAX_DURATION_MS = 24 * 60 * 60 * 1000; // 24 Hours in milliseconds

// Base API instance
export const getBaseUrl = () => {
  const envUrl =
    import.meta.env.ADMIN_BASE_URL ||
    import.meta.env.VITE_ADMIN_BASE_URL ||
    (typeof process !== "undefined" && process.env?.ADMIN_BASE_URL) ||
    import.meta.env.VITE_API_URL;

  if (envUrl) {
    return String(envUrl).trim().replace(/\/+$/, "");
  }

  // Fallback for local development if not configured
  if (
    typeof window !== "undefined" &&
    (window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1")
  ) {
    return "http://localhost:8002/api";
  }

  return "/api";
};

export const api = axios.create({
  baseURL: getBaseUrl(),
  timeout: 15000,
});

// Environment state management
let currentEnv = localStorage.getItem(STORAGE_KEYS.ENV) || "dev";

export const getActiveEnv = () => currentEnv;

export const setActiveEnv = (env) => {
  currentEnv = env === "prod" || env === "production" ? "prod" : "dev";
  localStorage.setItem(STORAGE_KEYS.ENV, currentEnv);
  return currentEnv;
};

// Token helpers
export const getStoredToken = () => localStorage.getItem(STORAGE_KEYS.TOKEN);
export const getStoredRefreshToken = () =>
  localStorage.getItem(STORAGE_KEYS.REFRESH);
export const getStoredUser = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.USER);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
};
export const getSessionStartTime = () => {
  const ts = localStorage.getItem(STORAGE_KEYS.SESSION_START);
  return ts ? parseInt(ts, 10) : null;
};

export const setAuthSession = ({ accessToken, refreshToken, user }) => {
  if (accessToken) localStorage.setItem(STORAGE_KEYS.TOKEN, accessToken);
  if (refreshToken) localStorage.setItem(STORAGE_KEYS.REFRESH, refreshToken);
  if (user) localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(user));
  if (!localStorage.getItem(STORAGE_KEYS.SESSION_START)) {
    localStorage.setItem(STORAGE_KEYS.SESSION_START, Date.now().toString());
  }
};

export const clearAuthSession = () => {
  localStorage.removeItem(STORAGE_KEYS.TOKEN);
  localStorage.removeItem(STORAGE_KEYS.REFRESH);
  localStorage.removeItem(STORAGE_KEYS.USER);
  localStorage.removeItem(STORAGE_KEYS.SESSION_START);
};

export const isSessionExpired = () => {
  const start = getSessionStartTime();
  if (!start) return true;
  return Date.now() - start >= SESSION_MAX_DURATION_MS;
};

export const getRemainingSessionMs = () => {
  const start = getSessionStartTime();
  if (!start) return 0;
  const elapsed = Date.now() - start;
  return Math.max(0, SESSION_MAX_DURATION_MS - elapsed);
};

// Request Interceptor
api.interceptors.request.use((config) => {
  config.headers["x-admin-env"] = currentEnv;

  const token = getStoredToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Response Interceptor for auto-refresh and session expiry handling
let isRefreshing = false;
let failedQueue = [];

const processQueue = (error, token = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });
  failedQueue = [];
};

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    // Check if 24-hour hard session has expired
    if (isSessionExpired() && getStoredToken()) {
      clearAuthSession();
      window.dispatchEvent(new CustomEvent("davadesk:session_expired"));
      return Promise.reject(
        new Error("Your 24-hour session has expired. Please sign in again.")
      );
    }

    // Don't intercept auth endpoints
    if (
      originalRequest.url?.includes("/auth/login") ||
      originalRequest.url?.includes("/auth/verify-otp")
    ) {
      return Promise.reject(error);
    }

    if (error.response?.status === 401 && !originalRequest._retry) {
      const refreshToken = getStoredRefreshToken();

      if (!refreshToken || isSessionExpired()) {
        clearAuthSession();
        window.dispatchEvent(new CustomEvent("davadesk:session_expired"));
        return Promise.reject(error);
      }

      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        })
          .then((token) => {
            originalRequest.headers.Authorization = `Bearer ${token}`;
            return api(originalRequest);
          })
          .catch((err) => Promise.reject(err));
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const res = await axios.post(`${getBaseUrl()}/auth/refresh`, {
          refreshToken,
        });
        const { accessToken } = res.data;
        if (accessToken) {
          localStorage.setItem(STORAGE_KEYS.TOKEN, accessToken);
          api.defaults.headers.common.Authorization = `Bearer ${accessToken}`;
          processQueue(null, accessToken);
          originalRequest.headers.Authorization = `Bearer ${accessToken}`;
          return api(originalRequest);
        }
      } catch (refreshErr) {
        processQueue(refreshErr, null);
        clearAuthSession();
        window.dispatchEvent(new CustomEvent("davadesk:session_expired"));
        return Promise.reject(refreshErr);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);

// Broadcast images are public; the env picks the database they live in
export const broadcastAssetUrl = (id) => `${getBaseUrl()}/broadcast-assets/${id}?env=${currentEnv}`;

// Admin API Methods
export const AdminAPI = {
  // Authentication & Session
  loginInit: (data) => api.post("/auth/login-init", data),
  verifyOtp: (data) => api.post("/auth/verify-otp", data),
  resendOtp: (data) => api.post("/auth/resend-otp", data),
  setPassword: (data) => api.post("/auth/set-password", data),
  forgotPassword: (data) => api.post("/auth/forgot-password", data),
  getMe: () => api.get("/auth/me"),
  logout: () => api.post("/auth/logout"),

  // Team Management (Superadmin)
  getTeam: () => api.get("/auth/team"),
  createTeamMember: (data) => api.post("/auth/team/create", data),
  deleteTeamMember: (id) => api.delete(`/auth/team/${id}`),

  // Environment
  getEnvStatus: () => api.get("/env/status"),
  pingEnv: (env) => api.post("/env/ping", { env }),

  // Dashboard
  getMetrics: () => api.get("/dashboard/metrics"),
  getTrends: () => api.get("/dashboard/trends"),

  // Pharmacies
  getPharmacies: (params) => api.get("/pharmacies", { params }),
  getPharmacy: (id) => api.get(`/pharmacies/${id}`),

  // Users
  getUsers: (params) => api.get("/users", { params }),
  getUser: (id) => api.get(`/users/${id}`),
  grantUserCredits: (id, data) => api.post(`/users/${encodeURIComponent(id)}/credits`, data),
  createResetLink: (id, data) => api.post(`/users/${encodeURIComponent(id)}/reset-link`, data, { timeout: 30000 }),
  getResetLinks: (id) => api.get(`/users/${encodeURIComponent(id)}/reset-links`),
  revokeResetLink: (id, linkId) => api.post(`/users/${encodeURIComponent(id)}/reset-links/${linkId}/revoke`),
  markResetLinkWhatsapp: (id, linkId) => api.post(`/users/${encodeURIComponent(id)}/reset-links/${linkId}/whatsapp`),
  offboardPreview: (id) => api.get(`/users/${encodeURIComponent(id)}/offboard/preview`, { timeout: 60000 }),
  offboardSendCode: (id) => api.post(`/users/${encodeURIComponent(id)}/offboard/otp`),
  offboardUser: (id, data) => api.post(`/users/${encodeURIComponent(id)}/offboard`, data, { timeout: 120000 }),

  // Global Data Manager (shared catalogues + review queue)
  // Data imports for one pharmacy (forwarded to the main backend's import engine)
  importsMeta: (pid) => api.get("/imports/meta", { headers: { "x-pharmacy-id": pid } }),
  listImports: (pid) => api.get("/imports", { headers: { "x-pharmacy-id": pid } }),
  createImport: (pid, form, onUploadProgress) =>
    api.post("/imports", form, { headers: { "x-pharmacy-id": pid }, timeout: 180000, onUploadProgress }),
  getImport: (pid, id) => api.get(`/imports/${id}`, { headers: { "x-pharmacy-id": pid } }),
  mapImport: (pid, id, data) => api.put(`/imports/${id}/mapping`, data, { headers: { "x-pharmacy-id": pid } }),
  importRows: (pid, id, params) => api.get(`/imports/${id}/rows`, { params, headers: { "x-pharmacy-id": pid } }),
  importProducts: (pid, id, params) => api.get(`/imports/${id}/products`, { params, headers: { "x-pharmacy-id": pid } }),
  decideImportProduct: (pid, id, data) => api.put(`/imports/${id}/products/decide`, data, { headers: { "x-pharmacy-id": pid } }),
  decideAllImportProducts: (pid, id, data) => api.put(`/imports/${id}/products/decide-all`, data, { headers: { "x-pharmacy-id": pid } }),
  editImportRow: (pid, id, rowNo, values) => api.put(`/imports/${id}/rows/${rowNo}`, { values }, { headers: { "x-pharmacy-id": pid } }),
  fillImport: (pid, id, field, value) => api.post(`/imports/${id}/fill`, { field, value }, { headers: { "x-pharmacy-id": pid } }),
  leaveImportFieldEmpty: (pid, id, field, leave) => api.post(`/imports/${id}/leave-empty`, { field, leave }, { headers: { "x-pharmacy-id": pid } }),
  setImportIncomplete: (pid, id, include) => api.post(`/imports/${id}/incomplete`, { include }, { headers: { "x-pharmacy-id": pid } }),
  importReportPdf: (pid, id, audience = "internal") => api.get(`/imports/${id}/report.pdf`, { params: { audience }, headers: { "x-pharmacy-id": pid }, responseType: "blob", timeout: 180000 }),
  importUndoPreview: (pid, id) => api.get(`/imports/${id}/undo-preview`, { headers: { "x-pharmacy-id": pid }, timeout: 60000 }),
  importHistory: (params) => api.get("/imports/history", { params }),
  commitImport: (pid, id) => api.post(`/imports/${id}/commit`, {}, { headers: { "x-pharmacy-id": pid } }),
  undoImport: (pid, id) => api.post(`/imports/${id}/undo`, {}, { headers: { "x-pharmacy-id": pid }, timeout: 120000 }),
  resumeImport: (pid, id) => api.post(`/imports/${id}/resume`, {}, { headers: { "x-pharmacy-id": pid } }),
  discardImport: (pid, id) => api.delete(`/imports/${id}`, { headers: { "x-pharmacy-id": pid } }),
  importProblemsCsv: (pid, id) => api.get(`/imports/${id}/problems.csv`, { headers: { "x-pharmacy-id": pid }, responseType: "blob", timeout: 120000 }),

  searchGlobal: (kind, params) => api.get(`/global-data/${kind}/search`, { params }),
  createGlobal: (kind, data) => api.post(`/global-data/${kind}`, data),
  updateGlobal: (kind, id, data) => api.put(`/global-data/${kind}/${id}`, data),
  getReviewQueue: (params) => api.get("/global-data/queue", { params }),
  dismissReview: (id, data) => api.post(`/global-data/queue/${id}/dismiss`, data),
  addReview: (id, data) => api.post(`/global-data/queue/${id}/add`, data),

  // Broadcasts (notifications, offers, coming soon)
  getBroadcasts: (params) => api.get("/broadcasts", { params }),
  getBroadcast: (id) => api.get(`/broadcasts/${id}`),
  createBroadcast: (data) => api.post("/broadcasts", data),
  updateBroadcast: (id, data) => api.put(`/broadcasts/${id}`, data),
  publishBroadcast: (id) => api.post(`/broadcasts/${id}/publish`),
  archiveBroadcast: (id) => api.post(`/broadcasts/${id}/archive`),
  duplicateBroadcast: (id) => api.post(`/broadcasts/${id}/duplicate`),
  deleteBroadcast: (id) => api.delete(`/broadcasts/${id}`),
  uploadBroadcastAsset: (data) => api.post("/broadcasts/assets", data, { timeout: 60000 }),
  searchBroadcastAudience: (q) => api.get("/broadcasts/audience/search", { params: { q } }),
  resolveBroadcastAudience: (data) => api.post("/broadcasts/audience/resolve", data),
  countBroadcastAudience: (audience) => api.post("/broadcasts/audience/count", { audience }),

  // CRM (routes/crm.js)
  crmOverview: () => api.get("/crm/overview", { timeout: 30000 }),
  crmLeads: (week) => api.get("/crm/leads", { params: { week }, timeout: 30000 }),
  crmLead: (id) => api.get(`/crm/leads/${encodeURIComponent(id)}`, { timeout: 30000 }),
  crmOpenContacts: () => api.get("/crm/contacts/open"),
  crmStartContact: (id, data) => api.post(`/crm/leads/${encodeURIComponent(id)}/contacts`, data),
  crmFinishContact: (cid, data) => api.post(`/crm/contacts/${cid}/finish`, data),
  crmRemoveContact: (cid) => api.delete(`/crm/contacts/${cid}`),
  crmSetStage: (id, data) => api.put(`/crm/leads/${encodeURIComponent(id)}/stage`, data),
  crmAssign: (id, admin_id) => api.put(`/crm/leads/${encodeURIComponent(id)}/assign`, { admin_id }),
  crmFollowUp: (id, at) => api.put(`/crm/leads/${encodeURIComponent(id)}/follow-up`, { at }),
  crmAddNote: (id, text) => api.post(`/crm/leads/${encodeURIComponent(id)}/notes`, { text }),
  crmRemoveNote: (id, nid) => api.delete(`/crm/leads/${encodeURIComponent(id)}/notes/${nid}`),
  crmWhatsApp: (id, data) => api.post(`/crm/leads/${encodeURIComponent(id)}/whatsapp`, data),
  crmConvert: (id, data) => api.post(`/crm/leads/${encodeURIComponent(id)}/convert`, data),
  crmUndoConvert: (id) => api.delete(`/crm/leads/${encodeURIComponent(id)}/convert`),
  crmPayments: () => api.get("/crm/payments", { timeout: 30000 }),
  crmCountSale: (orderId, data) => api.put(`/crm/payments/${encodeURIComponent(orderId)}/sale`, data),
  crmActivity: (params) => api.get("/crm/activity", { params }),
  crmSettings: () => api.get("/crm/settings"),
  crmSaveSettings: (data) => api.put("/crm/settings", data),
  crmAddStage: (data) => api.post("/crm/settings/stages", data),
  crmUpdateStage: (id, data) => api.put(`/crm/settings/stages/${id}`, data),

  // 50-50 registrations: contact state and notes
  markConnected: (leadId) => api.patch(`/leads/${leadId}/connect`),
  updateLeadStatus: (leadId, data) =>
    api.patch(`/leads/${leadId}/status`, data),
  addLeadNote: (leadId, noteData) =>
    api.post(`/leads/${leadId}/note`, noteData),

  // Promo Codes
  getPromos: (params) => api.get("/promos", { params }),
  generatePromo: (data) => api.post("/promos/generate", data),
  togglePromo: (code) => api.patch(`/promos/${code}/toggle`),
  deletePromo: (code) => api.delete(`/promos/${code}`),
  getPromoRedemptions: (code) => api.get(`/promos/${code}/redemptions`),

  // Pricing (plans, global offer, free trial)
  getPricing: () => api.get("/pricing"),
  updatePlan: (code, data) => api.put(`/pricing/plans/${code}`, data),
  updateOffer: (data) => api.put("/pricing/offer", data),
  updateTrial: (data) => api.put("/pricing/trial", data),
  updatePriceDisplay: (data) => api.put("/pricing/display", data),
  updateGst: (data) => api.put("/pricing/gst", data),
  updateAddonPricing: (data) => api.put("/pricing/addons", data),
  updateInvoiceConfig: (data) => api.put("/pricing/invoice", data),

  // Add-ons (extra users, linked pharmacies) of an account
  extendAddon: (pharmacyId, addonId, data) => api.post(`/subscriptions/${pharmacyId}/addons/${addonId}/extend`, data),
  endAddon: (pharmacyId, addonId, data) => api.post(`/subscriptions/${pharmacyId}/addons/${addonId}/end`, data),
  grantSeats: (pharmacyId, data) => api.post(`/subscriptions/${pharmacyId}/addons/grant-seats`, data),

  // DavaDesk's own GST invoices
  getInvoices: (params) => api.get("/invoices", { params }),
  getInvoicePdf: (id) => api.get(`/invoices/${id}/pdf`, { responseType: "blob" }),
  resendInvoice: (id, data) => api.post(`/invoices/${id}/resend`, data),

  // Feature access (plan contents, per-pharmacy grants and revokes)
  getFeatureTree: () => api.get("/access/tree"),
  getPharmacyAccess: (pharmacyId) => api.get(`/access/pharmacies/${pharmacyId}`),
  savePharmacyAccess: (pharmacyId, data) => api.put(`/access/pharmacies/${pharmacyId}`, data),
  setSubscriptionEndDate: (pharmacyId, data) => api.post(`/subscriptions/${pharmacyId}/set-end-date`, data),

  // Subscriptions
  getSubscriptions: (params) => api.get("/subscriptions", { params }),
  getSubscription: (pharmacyId) => api.get(`/subscriptions/${pharmacyId}`),
  extendSubscription: (pharmacyId, data) =>
    api.post(`/subscriptions/${pharmacyId}/extend`, data),
  endSubscription: (pharmacyId, data) =>
    api.post(`/subscriptions/${pharmacyId}/end`, data),
  grantSubscription: (pharmacyId, data) =>
    api.post(`/subscriptions/${pharmacyId}/grant`, data),
  changePlan: (pharmacyId, data) =>
    api.post(`/subscriptions/${pharmacyId}/change-plan`, data),

  // AI credits
  getCreditConfig: () => api.get("/credits/config"),
  updateCreditConfig: (data) => api.put("/credits/config", data),
  getCreditSummary: (params) => api.get("/credits/summary", { params }),
  getCreditWallets: (params) => api.get("/credits/wallets", { params }),
  getCreditWallet: (pharmacyId) => api.get(`/credits/wallets/${pharmacyId}`),
  grantCredits: (pharmacyId, data) => api.post(`/credits/wallets/${pharmacyId}/grant`, data),
  removeCredits: (pharmacyId, data) => api.post(`/credits/wallets/${pharmacyId}/remove`, data),
  setDailyCredits: (pharmacyId, data) => api.put(`/credits/wallets/${pharmacyId}/daily`, data),

  // Analytics & Traffic
  getFunnel: () => api.get("/analytics/funnel"),

  // 50-50 launch offer registrations (follow-ups use the lead endpoints above)
  getOfferLeads: (params) => api.get("/offer-leads", { params }),
  getOfferLead: (id) => api.get(`/offer-leads/${encodeURIComponent(id)}`),
  offerLeadCode: (id, data) => api.post(`/offer-leads/${encodeURIComponent(id)}/code`, data),
  offerLeadSend: (id, data) => api.post(`/offer-leads/${encodeURIComponent(id)}/send`, data),

  // Support queries from pharmacies
  getSupportTickets: (params) => api.get("/support", { params }),
  getSupportTicket: (id) => api.get(`/support/${id}`),
  replySupport: (id, data) => api.post(`/support/${id}/reply`, data),
  updateSupport: (id, data) => api.patch(`/support/${id}`, data),
  getActivityFeed: () => api.get("/analytics/activity-feed"),
};

// Error text from either API style ({ error } or { detail })
export const apiError = (err, fallback = "Something went wrong") =>
  err?.response?.data?.error || err?.response?.data?.detail || fallback;
