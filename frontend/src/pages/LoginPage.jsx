import { useEffect, useRef, useState } from "react";
import RxBuddy from "../components/mascot/RxBuddy";
import { caretPoint } from "../components/motion/useLookAt";
import { holdIntro } from "../components/motion/IntroFilm";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../components/ui/dialog";
import { Monitor, Smartphone, Tablet, MapPin, Clock } from "lucide-react";
import { SIGNED_OUT_REASON_KEY } from "../App";
import { useNavigate, useLocation, Link, Navigate } from "react-router-dom";
import axios from "axios";
import { API, useAuth } from "../App";
import { Button } from "../components/ui/button";
import WaveInput from "../components/ui/WaveInput";
import { toast } from "sonner";
import { Eye, EyeOff, Loader2, Lock, Mail, Info } from "lucide-react";

const ago = (d) => {
  const m = Math.round((Date.now() - new Date(d).getTime()) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  return new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
};
const DeviceIcon = ({ type, className }) => (type === "mobile" ? <Smartphone className={className} /> : type === "tablet" ? <Tablet className={className} /> : <Monitor className={className} />);
import ThemeToggle from "../components/ui/ThemeToggle";
import FluidLinePattern from "../components/ui/FluidLinePattern";
import AuthLeftPanel from "../components/ui/AuthLeftPanel";
import { ArrowChip } from "../components/ui/arrow-chip";
import { warmIntro } from "../components/motion/IntroFilm";

export default function LoginPage() {
  useEffect(() => warmIntro(), []);
  const navigate = useNavigate();
  const location = useLocation();
  const { login, continueLogin, user } = useAuth();
  // Another device holds the session: { session, ticket }
  const [conflict, setConflict] = useState(null);
  const [takingOver, setTakingOver] = useState(false);
  const [signedOutReason] = useState(() => {
    try {
      const r = sessionStorage.getItem(SIGNED_OUT_REASON_KEY);
      sessionStorage.removeItem(SIGNED_OUT_REASON_KEY);
      return r;
    } catch {
      return null;
    }
  });
  // Only same-app paths are allowed as a post-login destination
  const fromLocation = location.state?.from;
  const fromPath = fromLocation?.pathname ? `${fromLocation.pathname}${fromLocation.search || ""}` : undefined;
  const redirectTo = fromPath && fromPath.startsWith("/") && !fromPath.startsWith("//") ? fromPath : "/dashboard";
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [formData, setFormData] = useState({
    email: "",
    password: "",
  });
  const [errors, setErrors] = useState({
    email: "",
    password: "",
  });
  // The Rx bottle beside the form: which field has focus, and what just happened
  const [focus, setFocus] = useState(null);
  const [outcome, setOutcome] = useState(null); // { kind: error|locked|success, text }
  const emailRef = useRef(null);
  // While the bottle celebrates, signing in doesn't jump straight to the app
  const celebrating = useRef(false);

  // Redirect if already logged in
  if (user && !celebrating.current) {
    return <Navigate to={redirectTo} replace />;
  }

  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email.trim());
  const buddy = (() => {
    if (outcome?.kind === "success") return { mood: "success", text: outcome.text };
    if (loading) return { mood: "loading", text: "Checking your details…" };
    if (outcome?.kind === "locked") return { mood: "locked", text: outcome.text };
    if (outcome?.kind === "error") return { mood: "error", text: outcome.text };
    if (focus === "password") return showPassword ? { mood: "peek", text: "Okay, just a tiny peek…" } : { mood: "password", text: "I'm not looking. Promise!" };
    if (focus === "email") return { mood: "email", text: formData.email ? (emailOk ? "That email looks right." : "Reading along…") : "Your work email, please." };
    if (formData.email && !emailOk) return { mood: "doubt", text: "Hmm, that email looks incomplete." };
    if (emailOk && formData.password) return { mood: "happy", text: "All set. Hit Sign In!" };
    return { mood: "idle", text: "Namaste! Let's open your pharmacy." };
  })();

  const validateForm = () => {
    let valid = true;
    const newErrors = { email: "", password: "" };

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!formData.email.trim()) {
      newErrors.email = "Email is required";
      valid = false;
    } else if (!emailRegex.test(formData.email.trim())) {
      newErrors.email = "Please enter a valid email address";
      valid = false;
    }

    if (!formData.password) {
      newErrors.password = "Password is required";
      valid = false;
    }

    setErrors(newErrors);
    return valid;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validateForm()) {
      toast.error("Please resolve form errors before continuing");
      return;
    }

    setLoading(true);
    setOutcome(null);
    // The brand intro waits for the cap to pop and the confetti to fly
    celebrating.current = true;
    const release = holdIntro(900);
    try {
      await login(formData.email.trim(), formData.password);
      setOutcome({ kind: "success", text: "Welcome back! Opening your pharmacy…" });
      toast.success("Welcome back! Login successful.");
      setTimeout(() => {
        celebrating.current = false;
        navigate(redirectTo, { replace: true });
      }, 900);
    } catch (error) {
      celebrating.current = false;
      release();
      const data = error.response?.data || {};
      if (error.response?.status === 429) {
        setOutcome({ kind: "locked", text: data.detail || "Too many tries. Take a short break, then try again." });
      } else if (error.response && data.code !== "SESSION_ACTIVE_ELSEWHERE" && data.code !== "EMAIL_NOT_VERIFIED") {
        setOutcome({ kind: "error", text: "That didn't match. Check the email and password, then try again." });
      } else if (!error.response) {
        setOutcome({ kind: "error", text: "I can't reach the server. Check your internet." });
      }
      if (data.code === "SESSION_ACTIVE_ELSEWHERE") {
        setConflict({ session: data.session, ticket: data.ticket, slot: data.slot });
        return;
      }
      if (data.code === "EMAIL_NOT_VERIFIED") {
        // Send a fresh code and continue on the verification step
        await axios.post(`${API}/auth/resend-otp`, { email: formData.email.trim() }).catch(() => {});
        toast.info("Please verify your email to continue. We've sent you a code.");
        navigate("/register", { state: { verifyEmail: formData.email.trim() } });
        return;
      }
      const errMsg = error.response
        ? data.detail || "Invalid email or password"
        : "Can't reach the server. Check your connection and try again.";
      toast.error(errMsg);
      setErrors((prev) => ({ ...prev, password: errMsg }));
    } finally {
      setLoading(false);
    }
  };

  const takeOver = async () => {
    setTakingOver(true);
    try {
      await continueLogin(conflict.ticket);
      setOutcome({ kind: "success", text: "Welcome back! Opening your pharmacy…" });
      toast.success("The other device was signed out. Welcome back!");
      navigate(redirectTo, { replace: true });
    } catch (error) {
      toast.error(error.response?.data?.detail || "That sign-in has expired. Please sign in again.");
      setConflict(null);
    } finally {
      setTakingOver(false);
    }
  };

  return (
    <div
      className="min-h-screen w-full grid grid-cols-1 md:grid-cols-12 bg-background select-none overflow-hidden relative"
      data-testid="login-page"
    >
      <Dialog open={!!conflict} onOpenChange={(o) => !o && !takingOver && setConflict(null)}>
        <DialogContent className="sm:max-w-md rounded-3xl" data-testid="session-conflict">
          <DialogHeader>
            <DialogTitle className="text-xl font-extrabold">You're signed in on another {conflict?.slot === "mobile" ? "phone" : "computer"}</DialogTitle>
            <DialogDescription>
              Each login works on one computer and one phone at a time. Sign that {conflict?.slot === "mobile" ? "phone" : "computer"} out to continue here
              {conflict?.slot === "mobile" ? "; your computer stays signed in." : "; your phone stays signed in."}
            </DialogDescription>
          </DialogHeader>
          {conflict?.session && (
            <div className="flex items-start gap-3 rounded-2xl border border-border bg-muted/40 p-4">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-orange-500/10 text-orange-600">
                <DeviceIcon type={conflict.session.type} className="w-5 h-5" />
              </span>
              <div className="min-w-0 space-y-1 text-sm">
                <p className="font-extrabold">{conflict.session.device}</p>
                {conflict.session.location && (
                  <p className="flex items-center gap-1.5 text-muted-foreground font-semibold">
                    <MapPin className="w-3.5 h-3.5" /> {conflict.session.location}
                    {conflict.session.ip ? ` · ${conflict.session.ip}` : ""}
                  </p>
                )}
                <p className="flex items-center gap-1.5 text-muted-foreground font-semibold">
                  <Clock className="w-3.5 h-3.5" /> Last active {ago(conflict.session.last_active_at)}
                </p>
              </div>
            </div>
          )}
          <p className="text-xs font-semibold text-muted-foreground">Anything not saved on that device will be lost. The desktop app is not affected.</p>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="outline" className="rounded-xl" disabled={takingOver} onClick={() => setConflict(null)}>
              Cancel
            </Button>
            <Button className="rounded-xl font-bold text-primary-foreground bg-primary" disabled={takingOver} onClick={takeOver} data-testid="session-takeover-btn">
              {takingOver ? <Loader2 className="w-4 h-4 animate-spin" /> : "Log out that device and continue"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* Left Panel: Full Background Image Slideshow with Simple Copy */}
      <div className="hidden md:block md:col-span-6 lg:col-span-7 relative overflow-hidden">
        <AuthLeftPanel autoPlayInterval={4500} />
      </div>

      {/* Right Panel: Clean Light Subtle Pattern & Modern Borderless Form */}
      <div className="col-span-12 md:col-span-6 lg:col-span-5 flex items-center justify-center p-6 sm:p-12 bg-background relative overflow-y-auto">
        {/* Soft, Subtle Fluid Pattern Background */}
        <FluidLinePattern />

        {/* Top-Right Theme Toggle Switch */}
        <div className="absolute top-6 right-6 z-20">
          <ThemeToggle />
        </div>

        <div className="w-full max-w-md space-y-8 relative z-10 my-auto">
          {signedOutReason && (
            <div className="flex items-start gap-2.5 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm font-semibold text-amber-800 dark:text-amber-300" data-testid="signed-out-reason">
              <Info className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{signedOutReason}</span>
            </div>
          )}
          {/* Brand Logo & Header */}
          <div className="flex items-center gap-3 animate-stagger-1">
            <img
              src="/assets/svgs/logoBrand/logoOnlyWithoutBackground.svg"
              alt="DavaDesk"
              className="w-12 h-12 object-contain shrink-0 drop-shadow-sm hover:scale-105 transition-transform duration-300"
            />
            <div className="flex flex-col">
              <span className="font-extrabold text-2xl tracking-tight text-foreground leading-tight">
                DavaDesk
              </span>
              <span className="text-xs font-semibold text-muted-foreground">
                Pharmacy Management Simplified
              </span>
            </div>
          </div>

          {/* Form Header, with the Rx bottle keeping you company */}
          <div className="flex items-end justify-between gap-3 pt-3 animate-stagger-2">
            <div className="space-y-1.5 min-w-0">
              <h2 className="text-3xl font-extrabold tracking-tight text-foreground">
                Sign In
              </h2>
              <p className="text-muted-foreground text-sm font-semibold">
                Enter your credentials to access your pharmacy store workspace.
              </p>
            </div>
            <RxBuddy
              mood={buddy.mood}
              message={buddy.text}
              lookTarget={() => caretPoint(emailRef.current)}
              size={72}
              className="-mb-2 shrink-0"
            />
          </div>

          {/* Form Container */}
          <form onSubmit={handleSubmit} className="space-y-6 animate-stagger-3" noValidate>
            {/* Wave Animated Floating Email Input */}
            <WaveInput
              ref={emailRef}
              id="email"
              type="email"
              label="Email Address"
              value={formData.email}
              onFocus={() => setFocus("email")}
              onBlur={() => setFocus((f) => (f === "email" ? null : f))}
              onChange={(e) => {
                setFormData({ ...formData, email: e.target.value });
                if (errors.email) setErrors({ ...errors, email: "" });
                if (outcome && outcome.kind !== "success") setOutcome(null);
              }}
              leftIcon={Mail}
              required
              error={errors.email}
              data-testid="login-email-input"
              autoComplete="email"
            />

            {/* Wave Animated Floating Password Input */}
            <WaveInput
              id="password"
              type={showPassword ? "text" : "password"}
              label="Password"
              value={formData.password}
              onFocus={() => setFocus("password")}
              onBlur={() => setFocus((f) => (f === "password" ? null : f))}
              onChange={(e) => {
                setFormData({ ...formData, password: e.target.value });
                if (errors.password) setErrors({ ...errors, password: "" });
                if (outcome && outcome.kind === "error") setOutcome(null);
              }}
              leftIcon={Lock}
              required
              error={errors.password}
              data-testid="login-password-input"
              autoComplete="current-password"
              rightElement={
                <button
                  type="button"
                  tabIndex={-1}
                  className="p-1 text-muted-foreground hover:text-foreground transition-colors rounded-lg focus:outline-none"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setShowPassword(!showPassword)}
                  data-testid="toggle-password-btn"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              }
            />

            <div className="flex justify-end -mt-3">
              <Link
                to="/forgot-password"
                state={{ email: formData.email.trim() }}
                className="text-xs font-bold text-orange-500 hover:text-orange-600 underline-offset-4 hover:underline"
                data-testid="forgot-password-link"
              >
                Forgot password?
              </Link>
            </div>

            <Button
              type="submit"
              className="ink-pill w-full h-12 font-semibold text-sm text-primary-foreground shadow-sm transition-all duration-200 rounded-full border-none mt-4 group bg-primary hover:bg-primary/90"
              disabled={loading}
              data-testid="login-submit-btn"
            >
              {loading ? (
                <div className="flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Signing in...</span>
                </div>
              ) : (
                <span className="flex items-center justify-center gap-2">
                  Sign In
                  <ArrowChip className="h-7 w-7 -mr-2" />
                </span>
              )}
            </Button>
          </form>

          <div className="text-center text-sm font-semibold text-muted-foreground pt-2">
            Don't have an account?{" "}
            <Link
              to="/register"
              className="text-orange-500 hover:text-orange-600 font-extrabold transition-all underline-offset-4 hover:underline"
              data-testid="register-link"
            >
              Register your pharmacy
            </Link>
            <span className="block pt-1 text-xs font-medium">7-day free trial, then ₹3,999 a year plus GST.</span>
          </div>
        </div>
      </div>
    </div>
  );
}
