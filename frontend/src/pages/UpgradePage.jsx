import { useCallback, useEffect, useMemo, useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import axios from "axios";
import { API, useAuth } from "../App";
import { Button } from "../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";
import { Skeleton } from "../components/ui/skeleton";
import Loader from "../components/Loader";
import ThemeToggle from "../components/ui/ThemeToggle";
import { toast } from "sonner";
import BillingDetailsFields, { billingError, billingPayload, initialBilling } from "../components/billing/BillingDetailsFields";
import {
  ArrowLeft,
  BadgePercent,
  CalendarClock,
  Check,
  Clock,
  Gift,
  Loader2,
  Lock,
  LogOut,
  ShieldCheck,
  Sparkles,
  Tag,
  X,
  Zap,
  Shield,
  Package,
} from "lucide-react";
import AiAvatar from "../components/mascot/AiAvatar";

const PLAN_ICONS = { BASIC: Shield, ESSENTIAL: Shield, ADVANCED: Zap, AGENTIC: Sparkles, COMPLETE: Sparkles };

const formatINR = (paise) => {
  const rupees = (paise || 0) / 100;
  return `₹${rupees.toLocaleString("en-IN", {
    minimumFractionDigits: paise % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
};

const formatDate = (d) =>
  d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "";

// "2d 4h 10m" until `to`, ticking every 30s
function useCountdown(to) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!to) return undefined;
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, [to]);
  if (!to) return null;
  const ms = new Date(to) - now;
  if (ms <= 0) return null;
  const d = Math.floor(ms / 86400000);
  const h = Math.floor((ms % 86400000) / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  return d > 0 ? `${d}d ${h}h` : `${h}h ${m}m`;
}

const loadCashfree = () =>
  new Promise((resolve, reject) => {
    if (window.Cashfree) return resolve(window.Cashfree);
    const s = document.createElement("script");
    s.src = "https://sdk.cashfree.com/js/v3/cashfree.js";
    s.onload = () => resolve(window.Cashfree);
    s.onerror = () => reject(new Error("Couldn't load the payment page"));
    document.body.appendChild(s);
  });

function StatusCard({ subscription, plansByCode }) {
  if (!subscription || subscription.status === "NONE") return null;
  const plan = subscription.plan === "CUSTOM" ? { name: subscription.package_name || "Custom package" } : plansByCode[subscription.plan];
  const tone = {
    TRIAL: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
    ACTIVE: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    EXPIRED: "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
  }[subscription.status];
  const text = {
    TRIAL: `Free trial of ${plan?.name || subscription.plan} · ${subscription.days_left} day${subscription.days_left === 1 ? "" : "s"} left (ends ${formatDate(subscription.ends_at)})`,
    ACTIVE: `${plan?.name || subscription.plan} plan · active until ${formatDate(subscription.ends_at)}`,
    EXPIRED:
      subscription.kind === "TRIAL"
        ? "Your free trial has ended. Choose a plan to keep using DavaDesk."
        : `Your ${plan?.name || subscription.plan} plan ended on ${formatDate(subscription.ends_at)}. Renew to continue.`,
  }[subscription.status];
  return (
    <div className={`mx-auto max-w-3xl rounded-2xl border px-5 py-3 flex items-center gap-3 text-sm font-semibold ${tone}`} data-testid="subscription-status">
      <CalendarClock className="w-5 h-5 shrink-0" />
      <span>{text}</span>
    </div>
  );
}

export default function UpgradePage() {
  const { user, pharmacy, loading: authLoading, logout, fetchUser } = useAuth();
  const [showBillingErrors, setShowBillingErrors] = useState(false);
  const [billing, setBilling] = useState(null);
  const navigate = useNavigate();
  const location = useLocation();

  const [catalogue, setCatalogue] = useState(null);
  const [status, setStatus] = useState(null);
  const [loadError, setLoadError] = useState(false);

  const [codeInput, setCodeInput] = useState("");
  const [appliedCode, setAppliedCode] = useState(null);
  const [codeQuotes, setCodeQuotes] = useState({}); // plan -> quote | {error}
  const [applyingCode, setApplyingCode] = useState(false);

  const [pkg, setPkg] = useState(null); // custom package from a PACKAGE code: its quote
  const [upgradeQuotes, setUpgradeQuotes] = useState({}); // plan -> pro-rated quote for an upgrade
  const [summary, setSummary] = useState(null); // quote shown in the checkout dialog
  const [quoting, setQuoting] = useState(null);
  const [paying, setPaying] = useState(false);
  const [startingTrial, setStartingTrial] = useState(false);

  const load = useCallback(async () => {
    try {
      setLoadError(false);
      const [plansRes, statusRes] = await Promise.all([
        axios.get(`${API}/plans`),
        axios.get(`${API}/billing/status`),
      ]);
      setCatalogue(plansRes.data);
      setStatus(statusRes.data);
      setBilling((b) => b || initialBilling(statusRes.data.billing_profile, { ...pharmacy, gst_no: statusRes.data.pharmacy_gstin || pharmacy?.gst_no }, user));
    } catch (err) {
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    if (user) load();
  }, [user, load]);

  const offerCountdown = useCountdown(catalogue?.offer?.ends_at);
  const plansByCode = useMemo(
    () => Object.fromEntries((catalogue?.plans || []).map((p) => [p.code, p])),
    [catalogue]
  );

  // On a paid plan: what moving to each other plan costs today, with the unused
  // part of the current plan taken off (the server works it out)
  const paidPlan = status?.subscription?.status === "ACTIVE" && status?.subscription?.kind === "PAID" ? status.subscription.plan : null;
  useEffect(() => {
    if (!catalogue || catalogue.prices_hidden || !paidPlan || !status?.can_manage) return;
    let cancelled = false;
    (async () => {
      const out = {};
      for (const p of catalogue.plans) {
        if (p.code === paidPlan) continue;
        try {
          const r = await axios.post(`${API}/billing/quote`, { plan: p.code });
          if (r.data.upgrade_credit) out[p.code] = r.data;
        } catch {
          /* not available (e.g. a lower plan) */
        }
      }
      if (!cancelled) setUpgradeQuotes(out);
    })();
    return () => {
      cancelled = true;
    };
  }, [catalogue, paidPlan, status?.can_manage]);

  // Arriving from an upgrade offer (?plan=COMPLETE): open that plan's order
  const wanted = new URLSearchParams(location.search).get("plan");
  const [autoOpened, setAutoOpened] = useState(false);
  useEffect(() => {
    if (autoOpened || !wanted || !catalogue || catalogue.prices_hidden || !status?.can_manage) return;
    const plan = catalogue.plans.find((p) => p.code === wanted);
    if (!plan || status?.subscription?.plan === wanted) return;
    setAutoOpened(true);
    openSummary(plan);
  }, [wanted, catalogue, status]); // eslint-disable-line

  if (authLoading) return <Loader fullScreen text="Loading plans..." />;
  if (!user) return <Navigate to="/login" state={{ from: location }} replace />;

  const sub = status?.subscription;
  // Early access: plans show without prices and can't be bought; codes still work
  const hidden = !!catalogue?.prices_hidden;
  const launchLabel = catalogue?.launch_label || "Launching soon";
  const canManage = !!status?.can_manage;
  const isLive = sub && (sub.status === "ACTIVE" || sub.status === "TRIAL");
  const currentPaid = sub?.status === "ACTIVE" && sub?.kind === "PAID" ? plansByCode[sub.plan] : null;

  const buttonState = (plan) => {
    if (!canManage) return { label: "Admin only", disabled: true };
    if (currentPaid && plan.code === currentPaid.code) return { label: "Renew plan", disabled: false };
    if (currentPaid && plan.rank < currentPaid.rank) return { label: "Available after current plan", disabled: true };
    if (currentPaid && plan.rank > currentPaid.rank) return { label: `Upgrade to ${plan.name}`, disabled: false };
    if (isLive && sub.plan === plan.code && sub.status === "TRIAL") return { label: `Buy ${plan.name}`, disabled: false };
    return { label: isLive || sub?.status === "EXPIRED" ? `Choose ${plan.name}` : `Get ${plan.name}`, disabled: false };
  };

  const startTrial = async () => {
    setStartingTrial(true);
    try {
      const res = await axios.post(`${API}/billing/free-trial`);
      await fetchUser();
      toast.success(`Your ${res.data.days}-day free trial is active. We've emailed you the details.`);
      navigate("/dashboard", { replace: true });
    } catch (err) {
      toast.error(err.response?.data?.detail || "Couldn't start the trial");
      load();
    } finally {
      setStartingTrial(false);
    }
  };

  // Access codes activate immediately; discount codes re-price every plan.
  const applyCode = async () => {
    const code = codeInput.trim().toUpperCase();
    if (code.length < 4) {
      toast.error("Enter a valid code");
      return;
    }
    setApplyingCode(true);
    // A custom package code shows the package and its price
    try {
      const kind = await axios.post(`${API}/billing/code`, { code });
      if (kind.data.type === "PACKAGE") {
        const q = await axios.post(`${API}/billing/quote`, { package_code: code });
        setPkg({ ...q.data, code });
        toast.success(`Package "${q.data.plan.name}" found`);
        setApplyingCode(false);
        return;
      }
    } catch (err) {
      toast.error(err.response?.data?.detail || "This code is invalid or has expired");
      setApplyingCode(false);
      return;
    }
    try {
      const res = await axios.post(`${API}/billing/redeem`, { code });
      await fetchUser();
      toast.success(`${plansByCode[res.data.plan]?.name || res.data.plan} activated for ${res.data.days} days`);
      // Early access terms come first (the dashboard asks for them anyway)
      navigate("/early-access/terms", { replace: true });
      return;
    } catch (err) {
      const errCode = err.response?.data?.code;
      if (errCode !== "NOT_AN_ACCESS_CODE") {
        toast.error(err.response?.data?.detail || "This code is invalid or has expired");
        setApplyingCode(false);
        return;
      }
      if (hidden) {
        toast.error("That's a discount code. You can use it once plans launch; for now, activate with an early access code.");
        setApplyingCode(false);
        return;
      }
    }
    // Discount code: quote each plan with it
    const entries = await Promise.all(
      catalogue.plans.map(async (p) => {
        try {
          const r = await axios.post(`${API}/billing/quote`, { plan: p.code, code });
          return [p.code, r.data];
        } catch (e) {
          return [p.code, { error: e.response?.data?.detail || "Not valid for this plan" }];
        }
      })
    );
    const quotes = Object.fromEntries(entries);
    if (Object.values(quotes).every((q) => q.error)) {
      toast.error(Object.values(quotes)[0].error);
      setApplyingCode(false);
      return;
    }
    setCodeQuotes(quotes);
    setAppliedCode(code);
    toast.success(`Code ${code} applied`);
    setApplyingCode(false);
  };

  const clearCode = () => {
    setAppliedCode(null);
    setCodeQuotes({});
    setCodeInput("");
    setPkg(null);
  };

  const openPackageSummary = async () => {
    setQuoting("CUSTOM");
    try {
      const res = await axios.post(`${API}/billing/quote`, { package_code: pkg.code });
      setSummary({ ...res.data, package_code: pkg.code, code: null });
    } catch (err) {
      toast.error(err.response?.data?.detail || "Couldn't price this package");
    } finally {
      setQuoting(null);
    }
  };

  const openSummary = async (plan) => {
    setQuoting(plan.code);
    try {
      const useCode = appliedCode && !codeQuotes[plan.code]?.error ? appliedCode : undefined;
      const res = await axios.post(`${API}/billing/quote`, { plan: plan.code, code: useCode });
      setSummary({ ...res.data, code: useCode || null });
    } catch (err) {
      toast.error(err.response?.data?.detail || "Couldn't price this plan");
    } finally {
      setQuoting(null);
    }
  };

  const pay = async () => {
    const problem = summary.amount_paise > 0 && billing ? billingError(billing) : null;
    if (problem) {
      setShowBillingErrors(true);
      toast.error(problem);
      return;
    }
    setPaying(true);
    try {
      const res = await axios.post(`${API}/billing/checkout`, {
        ...(summary.package_code ? { package_code: summary.package_code } : { plan: summary.plan.code, code: summary.code || undefined }),
        ...(summary.amount_paise > 0 && billing ? { billing: billingPayload(billing) } : {}),
      });
      if (res.data.free) {
        await fetchUser();
        toast.success("Plan activated");
        navigate("/dashboard", { replace: true });
        return;
      }
      const Cashfree = await loadCashfree();
      const cashfree = Cashfree({ mode: res.data.mode });
      // Redirects to Cashfree, then back to /payment-success?order_id=...
      await cashfree.checkout({ paymentSessionId: res.data.payment_session_id, redirectTarget: "_self" });
    } catch (err) {
      toast.error(err.response?.data?.detail || err.message || "Couldn't start the payment");
      setPaying(false);
    }
  };

  const displayPrice = (plan) => {
    const q = appliedCode ? codeQuotes[plan.code] : upgradeQuotes[plan.code] || null;
    // The headline is the price before GST; the total with GST shows below it
    if (q && !q.error) return { amount: q.taxable_paise ?? q.amount_paise, total: q.amount_paise, gst: q.gst_paise, base: q.base_paise, promo: q.promo, offer: q.offer, upgrade: q.upgrade_credit || null };
    return { amount: plan.taxable_paise ?? plan.amount_paise, total: plan.amount_paise, gst: plan.gst_paise, base: plan.base_paise, offer: plan.offer, promo: null };
  };

  const codeBox = canManage && catalogue ? (
          <div className={`mx-auto max-w-xl ${hidden ? "mb-10" : "mt-10"}`}>
            {hidden && !appliedCode && (
              <p className="mb-2.5 flex items-center justify-center gap-1.5 text-sm font-extrabold">
                <Gift className="w-4 h-4 text-orange-500" /> Have an early access code? Activate DavaDesk here
              </p>
            )}
            {appliedCode ? (
              <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm font-bold text-emerald-700 dark:text-emerald-300">
                <span className="flex items-center gap-2">
                  <Tag className="w-4 h-4" /> Code {appliedCode} applied to eligible plans
                </span>
                <button onClick={clearCode} className="p-1 rounded-lg hover:bg-emerald-500/10" aria-label="Remove code">
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <form
                className="flex items-center gap-2 rounded-2xl border border-border bg-card p-2 shadow-sm"
                onSubmit={(e) => {
                  e.preventDefault();
                  applyCode();
                }}
              >
                <Tag className="w-4 h-4 ml-3 text-muted-foreground shrink-0" />
                <input
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 32))}
                  placeholder={hidden ? "Enter your early access or package code" : "Have a promo, discount or package code?"}
                  className="flex-1 bg-transparent px-2 py-2.5 text-sm font-bold tracking-wider focus:outline-none placeholder:font-medium placeholder:tracking-normal placeholder:text-muted-foreground"
                  aria-label="Promo code"
                  data-testid="promo-input"
                />
                <Button type="submit" disabled={applyingCode || !codeInput} className="rounded-xl font-bold" data-testid="apply-code-btn">
                  {applyingCode ? <Loader2 className="w-4 h-4 animate-spin" /> : "Apply"}
                </Button>
              </form>
            )}
            {hidden && !pkg && (
              <p className="mt-2 text-center text-[11px] font-semibold text-muted-foreground">
                After activating, you'll be asked to accept the Early Access Terms. Have a custom package code? Enter it here too.
              </p>
            )}
            {pkg && (
              <div className="mt-4 rounded-3xl border border-orange-500/40 bg-card p-6 shadow-lg" data-testid="package-card">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 rounded-xl bg-orange-500/10 text-orange-500">
                      <Package className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="text-[11px] font-extrabold uppercase tracking-wider text-orange-600 dark:text-orange-400">Custom package · code {pkg.code}</p>
                      <h3 className="text-xl font-extrabold">{pkg.plan.name}</h3>
                    </div>
                  </div>
                  <button onClick={clearCode} className="p-1 rounded-lg hover:bg-muted" aria-label="Remove package code">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                {pkg.package?.description && <p className="mt-3 text-sm text-muted-foreground font-medium">{pkg.package.description}</p>}
                <div className="mt-4 flex items-end gap-2 flex-wrap">
                  <span className="text-3xl font-black tracking-tight">{formatINR(pkg.taxable_paise)}</span>
                  <span className="text-sm font-semibold text-muted-foreground mb-1">
                    for {pkg.plan.duration_days} days{pkg.gst_paise ? " + GST" : ""}
                  </span>
                </div>
                {pkg.gst_paise > 0 && (
                  <p className="text-xs font-semibold text-muted-foreground">{formatINR(pkg.amount_paise)} including {pkg.gst_percent}% GST</p>
                )}
                {pkg.upgrade_credit?.applied_paise > 0 && (
                  <p className="mt-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    Includes {formatINR(pkg.upgrade_credit.applied_paise)} credit for {pkg.upgrade_credit.days_left} unused days of {pkg.upgrade_credit.from_name}
                  </p>
                )}
                <p className="mt-4 mb-2 text-xs font-extrabold uppercase tracking-wide text-muted-foreground">What's included</p>
                <ul className="grid sm:grid-cols-2 gap-x-4 gap-y-2" data-testid="package-includes">
                  {(pkg.package?.includes || []).map((f) => (
                    <li key={f} className="flex items-start gap-2 text-sm font-medium">
                      <Check className="w-4 h-4 mt-0.5 text-emerald-500 shrink-0" strokeWidth={3} />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
                {!pkg.package?.includes_ai && <p className="mt-3 text-xs font-semibold text-muted-foreground">AI features aren't part of this package.</p>}
                <Button onClick={openPackageSummary} disabled={quoting === "CUSTOM"} className="mt-5 w-full h-12 rounded-xl font-bold text-primary-foreground bg-primary hover:bg-primary/90" data-testid="choose-package">
                  {quoting === "CUSTOM" ? <Loader2 className="w-4 h-4 animate-spin" /> : `Get ${pkg.plan.name}`}
                </Button>
                <p className="mt-2 text-center text-[11px] font-semibold text-muted-foreground">Your pharmacy's access becomes exactly this package once paid.</p>
              </div>
            )}
          </div>
  ) : null;

  return (
    <div className="min-h-screen bg-background text-foreground relative overflow-x-hidden" data-testid="upgrade-page">
      {/* Soft brand glow */}
      
      {/* Top bar */}
      <header className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 pt-6 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <img src="/assets/svgs/logoBrand/logoOnlyWithoutBackground.svg" alt="DavaDesk" className="w-10 h-10 shrink-0" />
          <div className="min-w-0">
            <p className="font-extrabold leading-tight">DavaDesk</p>
            <p className="text-xs text-muted-foreground font-semibold truncate">{user.email}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {isLive && (
            <Button variant="outline" className="rounded-full max-md:px-3" onClick={() => navigate("/dashboard")} aria-label="Dashboard">
              <ArrowLeft className="w-4 h-4 mr-1.5 max-md:mr-0" />
              <span className="max-md:hidden">Dashboard</span>
            </Button>
          )}
          <ThemeToggle />
          <Button
            variant="ghost"
            className="rounded-full max-md:px-3"
            aria-label="Logout"
            onClick={async () => {
              await logout();
              navigate("/login");
            }}
          >
            <LogOut className="w-4 h-4 mr-1.5 max-md:mr-0" />
            <span className="max-md:hidden">Logout</span>
          </Button>
        </div>
      </header>

      <main className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 pb-20">
        <section className="text-center max-w-2xl mx-auto pt-12 pb-8 space-y-4">
          <h1 className="text-4xl sm:text-5xl font-black tracking-tight">
            Plans that grow with your{" "}
            <span className="text-foreground">pharmacy</span>
          </h1>
          <p className="text-muted-foreground text-base sm:text-lg font-medium">
            {hidden
              ? "DavaDesk is in early access. Plans and prices launch soon; activate now with your early access code."
              : "Billing, inventory, purchases and expiry tracking in one place. Simple yearly pricing, no hidden fees."}
          </p>
        </section>

        <div className="space-y-4 mb-10">
          <StatusCard subscription={sub} plansByCode={plansByCode} />

          {catalogue?.offer && (
            <div
              className="mx-auto max-w-3xl rounded-2xl text-primary-foreground px-5 py-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm font-bold shadow-lg bg-primary"
              data-testid="offer-banner"
            >
              <BadgePercent className="w-5 h-5" />
              <span>
                {catalogue.offer.label || "Limited-time offer"}:{" "}
                {catalogue.offer.type === "PERCENT" ? `${catalogue.offer.value}% off` : `${formatINR(catalogue.offer.value)} off`}
                {catalogue.offer.plans?.length ? ` on ${catalogue.offer.plans.map((c) => plansByCode[c]?.name || c).join(", ")}` : " on every plan"}
              </span>
              {offerCountdown && (
                <span className="inline-flex items-center gap-1 rounded-full bg-white/20 px-2.5 py-0.5 text-xs">
                  <Clock className="w-3.5 h-3.5" /> ends in {offerCountdown}
                </span>
              )}
            </div>
          )}

          {status?.trial?.eligible && canManage && (
            <div
              className="mx-auto max-w-3xl rounded-3xl border border-orange-500/30 bg-card shadow-xl p-6 sm:p-8 flex flex-col sm:flex-row items-center gap-6"
              data-testid="trial-card"
            >
              <div className="p-4 rounded-2xl bg-orange-500/10 text-orange-500 shrink-0">
                <Gift className="w-8 h-8" />
              </div>
              <div className="flex-1 text-center sm:text-left space-y-1">
                <h2 className="text-xl font-extrabold">Try every feature free for {status.trial.days} days</h2>
                <p className="text-sm text-muted-foreground font-medium">
                  Full access to our top plan. No card needed. We'll remind you a day before it ends.
                </p>
              </div>
              <Button
                onClick={startTrial}
                disabled={startingTrial}
                className="h-12 px-6 rounded-xl font-bold text-primary-foreground shadow-lg shrink-0 bg-primary hover:bg-primary/90"
                data-testid="start-trial-btn"
              >
                {startingTrial ? <Loader2 className="w-4 h-4 animate-spin" /> : `Start ${status.trial.days}-day free trial`}
              </Button>
            </div>
          )}

          {status && !canManage && (
            <p className="text-center text-sm font-semibold text-muted-foreground">
              Only your pharmacy admin can change the plan. Ask them to upgrade from this page.
            </p>
          )}
        </div>

        {loadError && (
          <div className="text-center space-y-3 py-10">
            <p className="font-semibold text-muted-foreground">We couldn't load plans right now.</p>
            <Button variant="outline" onClick={load}>
              Try again
            </Button>
          </div>
        )}

        {hidden && codeBox}

        {/* Plans */}
        <div className={`grid gap-6 items-stretch ${catalogue?.plans?.length === 1 ? "max-w-xl mx-auto" : catalogue?.plans?.length === 2 ? "md:grid-cols-2 max-w-4xl mx-auto" : "md:grid-cols-3"}`}>
          {!catalogue && !loadError
            ? [0].map((i) => <Skeleton key={i} className="h-[520px] rounded-3xl max-w-xl mx-auto w-full" />)
            : catalogue?.plans.map((plan) => {
                const Icon = PLAN_ICONS[plan.code] || Shield;
                const price = displayPrice(plan);
                const discounted = price.amount < price.base;
                const btn = buttonState(plan);
                const codeError = appliedCode && codeQuotes[plan.code]?.error;
                const isCurrent = isLive && sub.plan === plan.code;
                return (
                  <div
                    key={plan.code}
                    className={`relative flex flex-col rounded-3xl border bg-card p-7 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-xl ${
                      plan.highlight ? "border-orange-500/60 ring-1 ring-orange-500/40" : "border-border"
                    }`}
                    data-testid={`plan-card-${plan.code}`}
                  >
                    {plan.highlight && (
                      <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-primary-foreground shadow bg-primary">
                        Most popular
                      </span>
                    )}
                    <div className="flex items-center justify-between mb-5">
                      <div className="flex items-center gap-3">
                        <div className="p-2.5 rounded-xl bg-orange-500/10 text-orange-500">
                          <Icon className="w-5 h-5" />
                        </div>
                        <h3 className="text-xl font-extrabold">{plan.name}</h3>
                      </div>
                      {isCurrent && (
                        <span className="rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[11px] font-extrabold px-2.5 py-1">
                          {sub.status === "TRIAL" ? "On trial" : "Current"}
                        </span>
                      )}
                    </div>

                    <div className="mb-1 flex items-end gap-2 flex-wrap">
                      {hidden ? (
                        <span className="text-4xl font-black tracking-tight text-muted-foreground/70 select-none" aria-label="Price not announced yet">
                          ₹XXX
                        </span>
                      ) : (
                        <span className="text-4xl font-black tracking-tight">{formatINR(price.amount)}</span>
                      )}
                      <span className="text-sm font-semibold text-muted-foreground mb-1">/year{!hidden && price.gst ? " + GST" : ""}</span>
                    </div>
                    {!hidden && price.gst > 0 && (
                      <p className="-mt-0.5 mb-1 text-xs font-semibold text-muted-foreground" data-testid="price-incl-gst">
                        {formatINR(price.total)} including {catalogue.gst_percent ?? 18}% GST
                      </p>
                    )}
                    <div className="min-h-[22px] mb-4 text-sm font-semibold">
                      {!hidden && price.upgrade?.applied_paise > 0 ? (
                        <span className="text-emerald-600 dark:text-emerald-400" data-testid={`upgrade-credit-${plan.code}`}>
                          Upgrade today: {formatINR(price.upgrade.applied_paise)} off for {price.upgrade.days_left} unused days of {price.upgrade.from_name}
                        </span>
                      ) : hidden ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-500/30 bg-orange-500/10 px-2.5 py-0.5 text-xs font-extrabold text-orange-600 dark:text-orange-400" data-testid="launch-badge">
                          <Sparkles className="w-3.5 h-3.5" /> {launchLabel}
                        </span>
                      ) : discounted ? (
                        <span className="text-muted-foreground">
                          <span className="line-through mr-2">{formatINR(price.base)}</span>
                          <span className="text-emerald-600 dark:text-emerald-400">
                            Save {formatINR(price.base - price.amount)}
                          </span>
                        </span>
                      ) : (
                        <span className="text-muted-foreground">≈ {formatINR(Math.round(price.amount / 12))} per month</span>
                      )}
                    </div>

                    <p className="text-sm text-muted-foreground font-medium mb-6 min-h-[40px]">{plan.description}</p>
                    {plan.includes_ai === false && (
                      <p className="-mt-4 mb-4 inline-flex items-center gap-1.5 self-start rounded-full border border-border px-2.5 py-0.5 text-[11px] font-extrabold text-muted-foreground" data-testid={`no-ai-${plan.code}`}>
                        <AiAvatar className="w-4 h-4 grayscale opacity-70" tile={false} title="" /> No AI features
                      </p>
                    )}

                    <Button
                      onClick={() => openSummary(plan)}
                      disabled={hidden || btn.disabled || quoting === plan.code}
                      className={`h-12 rounded-xl font-bold mb-2 ${
                        plan.highlight
                          ? "text-primary-foreground shadow-lg bg-primary hover:bg-primary/90"
                          : ""
                      }`}
                      variant={plan.highlight ? "default" : "outline"}
                      data-testid={`choose-${plan.code}`}
                    >
                      {quoting === plan.code ? <Loader2 className="w-4 h-4 animate-spin" /> : hidden ? launchLabel : btn.label}
                    </Button>
                    <p className="min-h-[18px] mb-4 text-xs font-semibold text-center text-muted-foreground">
                      {codeError ? `Code ${appliedCode}: ${codeError}` : ""}
                    </p>

                    <ul className="space-y-3 mt-auto">
                      {plan.features.map((f) => (
                        <li key={f} className="flex items-start gap-2.5 text-sm font-medium">
                          <Check className="w-4 h-4 mt-0.5 text-emerald-500 shrink-0" strokeWidth={3} />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
        </div>

        {!hidden && catalogue?.addons && (catalogue.addons.user_seat || catalogue.addons.pharmacy) && (
          <div className="mx-auto mt-8 max-w-xl rounded-3xl border border-border bg-card/70 p-5 text-sm" data-testid="addon-prices">
            <p className="mb-3 font-extrabold">Grow when you need to</p>
            <ul className="space-y-2.5 font-medium">
              {catalogue.addons.user_seat && (
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 mt-0.5 text-emerald-500 shrink-0" strokeWidth={3} />
                  <span>
                    Extra pharmacist user: {formatINR(catalogue.addons.user_seat.monthly_paise)}/month, or {formatINR(catalogue.addons.user_seat.yearly_paise)}/year
                    {catalogue.addons.user_seat.monthly_paise * 12 > catalogue.addons.user_seat.yearly_paise ? ` (save ${formatINR(catalogue.addons.user_seat.monthly_paise * 12 - catalogue.addons.user_seat.yearly_paise)})` : ""} + GST
                  </span>
                </li>
              )}
              {catalogue.addons.pharmacy && (
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 mt-0.5 text-emerald-500 shrink-0" strokeWidth={3} />
                  <span>Link another pharmacy, with separate records: {formatINR(catalogue.addons.pharmacy.yearly_paise)}/year + GST</span>
                </li>
              )}
            </ul>
            <p className="mt-3 text-xs font-semibold text-muted-foreground">Add these any time after your plan is active, from Settings, Billing &amp; plan.</p>
          </div>
        )}

        {/* Codes (below the plans; above them during early access) */}
        {!hidden && codeBox}

        <div className={`mt-10 flex-wrap items-center justify-center gap-x-8 gap-y-3 text-xs font-semibold text-muted-foreground ${hidden ? "hidden" : "flex"}`}>
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-500" /> Payments secured by Cashfree
          </span>
          <span className="flex items-center gap-1.5">
            <Lock className="w-4 h-4" /> UPI, cards and netbanking
          </span>
          <span className="flex items-center gap-1.5">
            <Zap className="w-4 h-4 text-amber-500" /> Plan activates as soon as payment succeeds
          </span>
        </div>
      </main>

      {/* Order summary */}
      <Dialog open={!!summary} onOpenChange={(open) => !open && !paying && setSummary(null)}>
        <DialogContent className="sm:max-w-md rounded-3xl max-h-[92dvh] overflow-y-auto" data-testid="order-summary">
          {summary && (
            <>
              <DialogHeader>
                <DialogTitle className="text-xl font-extrabold">
                  {summary.plan.name}
                  {summary.package ? " · custom package" : /plan/i.test(summary.plan.name) || /^DavaDesk/.test(summary.plan.name) ? "" : " plan"}
                  {summary.plan.duration_days === 365 ? " · 1 year" : ` · ${summary.plan.duration_days} days`}
                </DialogTitle>
                <DialogDescription>Review your order before paying.</DialogDescription>
              </DialogHeader>
              <div className="space-y-2.5 text-sm font-semibold">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Plan price</span>
                  <span>{formatINR(summary.base_paise)}</span>
                </div>
                {summary.offer && (
                  <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                    <span>{summary.offer.label || "Offer"}</span>
                    <span>− {formatINR(summary.offer.discount_paise)}</span>
                  </div>
                )}
                {summary.promo && (
                  <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                    <span>Code {summary.promo.code}</span>
                    <span>− {formatINR(summary.promo.discount_paise)}</span>
                  </div>
                )}
                {summary.upgrade_credit?.applied_paise > 0 && (
                  <div className="flex justify-between gap-3 text-emerald-600 dark:text-emerald-400" data-testid="summary-upgrade-credit">
                    <span>
                      Unused {summary.upgrade_credit.from_name} ({summary.upgrade_credit.days_left} of {summary.upgrade_credit.term_days} days)
                    </span>
                    <span className="shrink-0">− {formatINR(summary.upgrade_credit.applied_paise)}</span>
                  </div>
                )}
                {summary.gst_paise > 0 && (
                  <>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Taxable value</span>
                      <span>{formatINR(summary.taxable_paise)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">GST ({summary.gst_percent}%)</span>
                      <span>{formatINR(summary.gst_paise)}</span>
                    </div>
                  </>
                )}
                <div className="border-t border-border pt-3 flex justify-between text-base font-extrabold">
                  <span>Total</span>
                  <span data-testid="summary-total">{formatINR(summary.amount_paise)}</span>
                </div>
                {summary.amount_paise > 0 && billing && <BillingDetailsFields value={billing} onChange={setBilling} showErrors={showBillingErrors} />}
                <div className="rounded-xl bg-muted/60 px-3 py-2.5 text-xs text-muted-foreground space-y-1">
                  {summary.upgrade_credit ? (
                    <p data-testid="summary-upgrade-note">
                      Access for <strong className="text-foreground">{summary.total_days} days</strong>, from today until{" "}
                      {formatDate(Date.now() + summary.total_days * 86400000)}. Your current plan ends today; its unused part is taken off the price above.
                    </p>
                  ) : (
                    <p>
                      Access for <strong className="text-foreground">{summary.total_days} days</strong>
                      {summary.credit_days > 0 && (
                        <>
                          {" "}
                          (includes <strong className="text-foreground">{summary.credit_days} bonus days</strong> for the unused part of
                          your current plan)
                        </>
                      )}
                      , until {formatDate(Date.now() + summary.total_days * 86400000)}.
                    </p>
                  )}
                  <p>You'll complete the payment on Cashfree's secure page.</p>
                </div>
              </div>
              <DialogFooter>
                <Button
                  onClick={pay}
                  disabled={paying}
                  className="w-full h-12 rounded-xl font-bold text-primary-foreground bg-primary hover:bg-primary/90"
                  data-testid="pay-btn"
                >
                  {paying ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : summary.amount_paise === 0 ? (
                    "Activate plan"
                  ) : (
                    <>
                      <Lock className="w-4 h-4 mr-2" /> Pay {formatINR(summary.amount_paise)} securely
                    </>
                  )}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
