import React, { Suspense, lazy, useEffect } from "react";
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation, useMatch, useNavigate } from "react-router-dom";
import { Loader2, ShieldCheck } from "lucide-react";
import { Toaster, toast } from "sonner";
import { AdminAPI, apiError } from "./api";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { AdminProvider, useAdmin } from "./layout/AdminContext";
import { useApi } from "./hooks/useApi";
import Header from "./components/Header";
import Sidebar from "./components/Sidebar";
import MobileBottomNav from "./components/MobileBottomNav";
import PharmacyDetailDrawer from "./components/PharmacyDetailDrawer";
import PromoGeneratorModal from "./components/PromoGeneratorModal";
import UserDetailDrawer from "./components/UserDetailDrawer";
import { PageBoundary, PageError, PageLoader } from "./components/PageState";
import { ContactProvider } from "./crm/ContactFlow";
import LoginPage from "./pages/LoginPage";

// Each page is its own file to download, so opening one doesn't load them all
const DashboardOverview = lazy(() => import("./pages/DashboardOverview"));
const PharmaciesPage = lazy(() => import("./pages/PharmaciesPage"));
const UsersPage = lazy(() => import("./pages/UsersPage"));
const PromoCodesPage = lazy(() => import("./pages/PromoCodesPage"));
const AnalyticsFunnelPage = lazy(() => import("./pages/AnalyticsFunnelPage"));
const TeamManagementPage = lazy(() => import("./pages/TeamManagementPage"));
const PricingPage = lazy(() => import("./pages/PricingPage"));
const SubscriptionsPage = lazy(() => import("./pages/SubscriptionsPage"));
const InvoicesPage = lazy(() => import("./pages/InvoicesPage"));
const CreditsPage = lazy(() => import("./pages/CreditsPage"));
const SupportPage = lazy(() => import("./pages/SupportPage"));
const OfferLeadsPage = lazy(() => import("./pages/OfferLeadsPage"));
const GlobalDataPage = lazy(() => import("./pages/GlobalDataPage"));
const DataImportPage = lazy(() => import("./pages/DataImportPage"));
const BroadcastsPage = lazy(() => import("./pages/BroadcastsPage"));
const CrmLayout = lazy(() => import("./crm/CrmLayout"));
const CrmOverview = lazy(() => import("./crm/OverviewPage"));
const CrmLeads = lazy(() => import("./crm/LeadsPage"));
const CrmCalls = lazy(() => import("./crm/CallsPage"));
const CrmLead = lazy(() => import("./crm/LeadPage"));
const CrmConverted = lazy(() => import("./crm/ConvertedPage"));
const CrmPayments = lazy(() => import("./crm/PaymentsPage"));
const CrmActivity = lazy(() => import("./crm/ActivityPage"));
const CrmSettings = lazy(() => import("./crm/SettingsPage"));

// ---- Pages that share one shape: load, show, refresh -------------------------------
function DashboardRoute() {
  const { env, openUser, openPharmacy, openLead } = useAdmin();
  const metrics = useApi(() => AdminAPI.getMetrics(), []);
  const trends = useApi(() => AdminAPI.getTrends(), []);
  if (!metrics.data) return metrics.error ? <PageError error={metrics.error} onRetry={metrics.reload} /> : <PageLoader />;
  return <DashboardOverview metrics={metrics.data} trends={trends.data} activeEnv={env} onOpenUser={openUser} onOpenPharmacy={openPharmacy} onOpenLead={openLead} />;
}

function PharmaciesRoute() {
  const { search, setSearch, openPharmacy } = useAdmin();
  const { data, error, reload } = useApi(() => AdminAPI.getPharmacies({ limit: 2000 }), []);
  if (!data) return error ? <PageError error={error} onRetry={reload} /> : <PageLoader />;
  return <PharmaciesPage pharmacies={data.pharmacies || []} searchQuery={search} onSearchChange={setSearch} onOpenPharmacyModal={openPharmacy} onRefresh={reload} />;
}

function UsersRoute() {
  const { search, setSearch, openPharmacy, openUser, openLead } = useAdmin();
  // Filtered in the browser, so all of them
  const { data, error, reload } = useApi(() => AdminAPI.getUsers({ limit: 5000 }), []);
  useEffect(() => {
    window.addEventListener("admin:user-changed", reload);
    return () => window.removeEventListener("admin:user-changed", reload);
  }, [reload]);
  if (!data) return error ? <PageError error={error} onRetry={reload} /> : <PageLoader />;
  return <UsersPage users={data.users || []} searchQuery={search} onSearchChange={setSearch} onOpenLead={openLead} onOpenPharmacyModal={openPharmacy} onOpenUser={openUser} />;
}

function PromosRoute() {
  const { search, setSearch, openOver, setBadge } = useAdmin();
  const { data, error, reload } = useApi(() => AdminAPI.getPromos(), []);
  useEffect(() => {
    if (data?.summary) setBadge("promos", data.summary.active || 0);
  }, [data, setBadge]);
  useEffect(() => {
    window.addEventListener("admin:promos-changed", reload);
    return () => window.removeEventListener("admin:promos-changed", reload);
  }, [reload]);
  const act = async (fn, fallback) => {
    try {
      const res = await fn();
      toast.success(res.data?.message || "Saved");
      reload();
    } catch (err) {
      toast.error(apiError(err, fallback));
    }
  };
  if (!data) return error ? <PageError error={error} onRetry={reload} /> : <PageLoader />;
  return (
    <PromoCodesPage
      promos={data.promo_codes || []}
      summary={data.summary || {}}
      searchQuery={search}
      onSearchChange={setSearch}
      onOpenGenerateModal={() => openOver("/promos/new")}
      onTogglePromo={(code) => act(() => AdminAPI.togglePromo(code), "Failed to toggle promo code")}
      onDeletePromo={(code) => window.confirm(`Are you sure you want to delete promo code ${code}?`) && act(() => AdminAPI.deletePromo(code), "Failed to delete promo code")}
    />
  );
}

function AnalyticsRoute() {
  const funnel = useApi(() => AdminAPI.getFunnel(), []);
  const metrics = useApi(() => AdminAPI.getMetrics(), []);
  if (!funnel.data) return funnel.error ? <PageError error={funnel.error} onRetry={funnel.reload} /> : <PageLoader />;
  return <AnalyticsFunnelPage funnelData={funnel.data} metrics={metrics.data} />;
}

function SupportRoute() {
  const { env, setBadge } = useAdmin();
  const onUnread = React.useCallback((n) => setBadge("support", n), [setBadge]);
  return <SupportPage activeEnv={env} onUnreadChange={onUnread} />;
}

function OfferRoute() {
  const { env, openUser, setBadge } = useAdmin();
  const onSummary = React.useCallback((s) => setBadge("offer", s?.not_sent || 0), [setBadge]);
  return <OfferLeadsPage activeEnv={env} onOpenUser={openUser} onSummary={onSummary} />;
}

const WithEnv = ({ page: Page }) => {
  const { env } = useAdmin();
  return <Page activeEnv={env} />;
};

// ---- Records that open over a page, at their own address -----------------------------
function Overlays() {
  const { env } = useAdmin();
  const navigate = useNavigate();
  const location = useLocation();
  const user = useMatch("/users/:id");
  const pharmacy = useMatch("/pharmacies/:id");
  const newPromo = useMatch("/promos/new");
  // Back to the page underneath; a link opened directly falls back to its list
  const close = (list) => () => (location.state?.background ? navigate(-1) : navigate(list, { replace: true }));
  const changed = () => window.dispatchEvent(new Event("admin:user-changed"));
  return (
    <>
      {user && (
        <UserDetailDrawer
          key={`${env}:${user.params.id}`}
          userId={user.params.id}
          onClose={close("/users")}
          onChanged={changed}
          onDeleted={() => {
            changed();
            close("/users")();
          }}
        />
      )}
      {pharmacy && <PharmacyDetailDrawer key={`${env}:${pharmacy.params.id}`} isOpen onClose={close("/pharmacies")} pharmacyId={pharmacy.params.id} />}
      {newPromo && (
        <PromoGeneratorModal
          isOpen
          onClose={close("/promos")}
          onGenerate={async (payload) => {
            const res = await AdminAPI.generatePromo(payload);
            window.dispatchEvent(new Event("admin:promos-changed"));
            return res;
          }}
        />
      )}
    </>
  );
}

function Shell() {
  const { env, version } = useAdmin();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = React.useState(false);
  useEffect(() => setMenuOpen(false), [location.pathname]);
  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-800 flex flex-col antialiased">
      <Sidebar isOpen={menuOpen} onCloseMobile={() => setMenuOpen(false)} />
      <div className="lg:pl-64 flex flex-col flex-1 min-w-0 pb-safe lg:pb-6">
        <Header onToggleMobileMenu={() => setMenuOpen((o) => !o)} />
        <main className="flex-1 min-w-0 p-3.5 sm:p-6 max-w-7xl w-full mx-auto">
          {/* Another database, or Refresh: the page starts again */}
          <PageBoundary page={`${env}:${version}:${location.pathname}`}>
            <Suspense key={`${env}:${version}`} fallback={<PageLoader />}>
              <Outlet />
            </Suspense>
          </PageBoundary>
        </main>
      </div>
      <MobileBottomNav onMore={() => setMenuOpen(true)} />
    </div>
  );
}

function ScrollToTop() {
  const { pathname, state } = useLocation();
  const base = state?.background?.pathname || pathname;
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [base]);
  return null;
}

function AppRoutes() {
  const location = useLocation();
  return (
    <>
      <ScrollToTop />
      <Routes location={location.state?.background || location}>
        <Route element={<Shell />}>
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route path="dashboard" element={<DashboardRoute />} />
          <Route path="pharmacies" element={<PharmaciesRoute />}>
            <Route path=":id" element={null} />
          </Route>
          <Route path="users" element={<UsersRoute />}>
            <Route path=":id" element={null} />
          </Route>
          <Route path="global-data" element={<Navigate to="/global-data/queue" replace />} />
          <Route path="global-data/:tab" element={<WithEnv page={GlobalDataPage} />} />
          <Route path="imports" element={<WithEnv page={DataImportPage} />}>
            <Route path=":pharmacyId" element={null} />
            <Route path=":pharmacyId/:jobId" element={null} />
          </Route>
          <Route path="support" element={<SupportRoute />}>
            <Route path=":ticketId" element={null} />
          </Route>

          <Route path="crm" element={<CrmLayout />}>
            <Route index element={<CrmOverview />} />
            <Route path="leads" element={<CrmLeads />} />
            <Route path="leads/:leadId" element={<CrmLead />} />
            <Route path="calls" element={<CrmCalls />} />
            <Route path="converted" element={<CrmConverted />} />
            <Route path="payments" element={<CrmPayments />} />
            <Route path="activity" element={<CrmActivity />} />
            <Route path="settings" element={<CrmSettings />} />
          </Route>
          <Route path="offer-5050" element={<OfferRoute />} />
          <Route path="promos" element={<PromosRoute />}>
            <Route path="new" element={null} />
          </Route>
          <Route path="subscriptions" element={<WithEnv page={SubscriptionsPage} />}>
            <Route path=":pharmacyId" element={null} />
            <Route path=":pharmacyId/:panel" element={null} />
          </Route>
          <Route path="invoices" element={<WithEnv page={InvoicesPage} />} />
          <Route path="broadcasts" element={<WithEnv page={BroadcastsPage} />}>
            <Route path=":broadcastId" element={null} />
          </Route>
          <Route path="pricing" element={<WithEnv page={PricingPage} />} />
          <Route path="credits" element={<WithEnv page={CreditsPage} />}>
            <Route path=":pharmacyId" element={null} />
          </Route>
          <Route path="analytics" element={<AnalyticsRoute />} />
          <Route path="team" element={<TeamManagementPage />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
      {/* Outside Routes: these read the real address, not the page underneath */}
      <Overlays />
    </>
  );
}

function NotFound() {
  const navigate = useNavigate();
  return (
    <div className="rounded-2xl border border-slate-200 bg-white px-6 py-16 text-center">
      <p className="text-base font-extrabold text-slate-900">This page doesn't exist</p>
      <p className="mt-1 text-sm text-slate-500">The link may be old or mistyped.</p>
      <button type="button" onClick={() => navigate("/dashboard")} className="mt-4 rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-orange-700">
        Go to the dashboard
      </button>
    </div>
  );
}

// Signing in keeps the address, so a shared link opens after the login
function Gate() {
  const { isAuthenticated, isLoading } = useAuth();
  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-4">
        <div className="w-12 h-12 rounded-2xl bg-orange-500/20 border border-orange-500/40 flex items-center justify-center text-orange-400 mb-4 animate-pulse">
          <ShieldCheck className="w-7 h-7" />
        </div>
        <div className="text-white font-bold text-sm tracking-wide flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Checking your session
        </div>
      </div>
    );
  }
  if (!isAuthenticated) return <LoginPage />;
  return (
    <AdminProvider>
      <ContactProvider>
        <AppRoutes />
      </ContactProvider>
    </AdminProvider>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Toaster position="top-right" richColors />
      <BrowserRouter>
        <Gate />
      </BrowserRouter>
    </AuthProvider>
  );
}
