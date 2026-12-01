import { useState, useEffect, useMemo } from "react";
import { switchTheme } from "../lib/themeTransition";
import { ThemeIcon } from "./ui/ThemeToggle";
import { NavLink, useNavigate, useLocation } from "react-router-dom";
import axios from "axios";
import { API, useAuth } from "../App";
import { Button } from "./ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "./ui/avatar";
import { Sheet, SheetContent, SheetTrigger } from "./ui/sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "./ui/tooltip";
import {
  Download,
  Cloud,
  CloudOff,
  LayoutDashboard,
  Package,
  ShoppingCart,
  Receipt,
  Truck,
  Users,
  UserCog,
  Settings,
  BarChart3,
  LogOut,
  Menu,
  ChevronDown,
  Bell,
  Activity,
  Sparkles,
  CalendarX,
  RotateCcw,
  LifeBuoy,
  ClipboardList,
  Compass,
  FileText,
  PackageCheck,
  Clapperboard,
} from "lucide-react";

import RecentActivitySidebar from "./RecentActivitySidebar";
import { formatCombo, isVisible } from "../lib/shortcuts";
import { ShortcutProvider } from "./shortcuts/Shortcuts";
import { toast } from "sonner";
import { DOWNLOADS_ENABLED, IS_DESKTOP, signOutDesktop, useDesktopStatus, useOnlineFeatures } from "../lib/desktop";
import DesktopChoiceDialog from "./DesktopChoiceDialog";
import AssistantLauncher from "./assistant/AssistantLauncher";
import { requireFeature } from "../lib/features";
import PlanBadge from "./PlanBadge";
import NotificationCenter from "./NotificationCenter";
import { BroadcastProvider, BroadcastBannerSlot } from "./broadcast/BroadcastProvider";
import { MobileBottomNav } from "./MobileNav";
import TopNav from "./TopNav";
import { AI_LOGO_SRC } from "./scan/ScanUI";
import { TourProvider, useTour } from "./tour/ProductTour";
import { GuideOutlet, useGuide } from "./guide/GuideProvider";
import { CreditsPill, CreditsSheet, useCredits } from "./assistant/Credits";
import PharmacySwitcher from "./billing/PharmacySwitcher";
import { PLAN_NAMES } from "../lib/checkout";
import { DesktopUpdateNotices } from "./DesktopVersion";

const navItems = [
  { path: "/dashboard", label: "Dashboard", icon: LayoutDashboard, shortcut: "alt+h" },
  {
    path: "/inventory",
    module: "inventory",
    label: "Inventory",
    icon: Package,
    shortcut: "alt+i",
  },
  {
    path: "/purchases",
    module: "purchases",
    label: "Purchases",
    icon: ShoppingCart,
    shortcut: "alt+p",
  },
  { path: "/billing", label: "Billing", icon: Receipt, shortcut: "alt+b", module: "billing" },
  {
    path: "/suppliers",
    module: "suppliers",
    label: "Suppliers",
    icon: Truck,
    shortcut: "alt+s",
  },
  {
    path: "/customers",
    module: "customers",
    label: "Customers",
    icon: Users,
    shortcut: "alt+c",
  },
  {
    path: "/expiry",
    module: "expiry",
    label: "Expiry",
    icon: CalendarX,
    shortcut: "alt+e",
  },
  {
    path: "/returns",
    module: "returns",
    label: "Returns",
    icon: RotateCcw,
    shortcut: "alt+r",
  },
  { path: "/short-book", label: "Short Book", icon: ClipboardList, shortcut: "alt+o", module: "short_book" },
  { path: "/restock", label: "Restock", icon: PackageCheck, shortcut: "alt+t", module: "restock" },
  { path: "/users", label: "Users", icon: UserCog, adminOnly: true },
  { path: "/reports", label: "Reports", icon: BarChart3, shortcut: "alt+y", module: "dashboard" },
  { path: "/settings", label: "Settings", icon: Settings, shortcut: "alt+," },
  // In the user menu and the phone's More sheet, not the top bar
  { path: "/support", label: "Help & Support", icon: LifeBuoy, menuOnly: true },
];

// Desktop only: always shows whether work is saved to the cloud; opens the Sync Center
function DesktopSyncChip() {
  const s = useDesktopStatus();
  const navigate = useNavigate();
  if (!s) return null;
  // Changes the cloud held back wait for a person, so they outrank everything else
  const review = (s.reviews?.length || 0) + (s.conflicts?.length || 0);
  const text = review ? `${review} to review` : !s.online ? `Offline${s.pending ? ` · ${s.pending} waiting` : ""}` : s.pending ? `Syncing ${s.pending}` : "Synced";
  return (
    <button
      type="button"
      onClick={() => navigate("/sync")}
      data-testid="sync-chip"
      className={`flex items-center gap-1.5 h-9 px-3 rounded-xl border border-border/60 text-xs font-bold whitespace-nowrap ${review ? "text-rose-600 dark:text-rose-400" : !s.online ? "text-amber-600 dark:text-amber-400" : s.pending ? "text-orange-600 dark:text-orange-400" : "text-emerald-600 dark:text-emerald-400"}`}
    >
      {s.online ? <Cloud className="w-3.5 h-3.5" aria-hidden="true" /> : <CloudOff className="w-3.5 h-3.5" aria-hidden="true" />}
      {text}
    </button>
  );
}

// AI credits left (shared by the pharmacy); opens balance, top-ups and history.
// Refreshes on page change and whenever a scan or chat reply uses credits.
function HeaderCredits() {
  const { data, refresh } = useCredits();
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => {
    refresh();
  }, [pathname]); // eslint-disable-line
  if (!data?.wallet) return null;
  return (
    <span data-tour="credits" className="flex">
      <CreditsPill wallet={data.wallet} onOpen={() => requireFeature("ai.credits") && setOpen(true)} />
      <CreditsSheet open={open} onClose={() => setOpen(false)} data={data} refresh={refresh} />
    </span>
  );
}

// Profile menu entry that replays the welcome tour
function TakeTourItem() {
  const { start } = useTour();
  return (
    <DropdownMenuItem
      onClick={start}
      data-testid="take-tour"
      className="cursor-pointer font-bold py-2 px-3 rounded-xl group hover:bg-orange-500/10 focus:bg-orange-500/10 text-foreground hover:text-orange-600 focus:text-orange-600 dark:hover:text-orange-400 dark:focus:text-orange-400 transition-colors"
    >
      <Compass className="w-4 h-4 mr-2.5 text-orange-500 group-hover:rotate-45 transition-transform duration-200" />
      Take the tour
    </DropdownMenuItem>
  );
}

// Profile menu entry that lists the guided tours of every module
function GuidedToursItem() {
  const { openHub } = useGuide();
  return (
    <DropdownMenuItem
      onClick={openHub}
      data-testid="guided-tours"
      className="cursor-pointer font-bold py-2 px-3 rounded-xl group hover:bg-orange-500/10 focus:bg-orange-500/10 text-foreground hover:text-orange-600 focus:text-orange-600 dark:hover:text-orange-400 dark:focus:text-orange-400 transition-colors"
    >
      <Clapperboard className="w-4 h-4 mr-2.5 text-orange-500 group-hover:-rotate-6 transition-transform duration-200" />
      Guided tours
    </DropdownMenuItem>
  );
}

// "DavaDesk Complete", or "… Trial · 3d left" while on the free trial
const code_plan = (n) => (/^DavaDesk/.test(n) ? n : `${n} Plan`);
const planLabel = (user) => {
  if (IS_DESKTOP) return "Desktop";
  const sub = user?.subscription;
  const name = (code) => (code === "CUSTOM" ? sub?.package_name || PLAN_NAMES.CUSTOM : PLAN_NAMES[code] || code);
  if (sub?.status === "TRIAL") return `${name(sub.plan)} Trial · ${sub.days_left}d left`;
  if (user?.subscription_plan) return code_plan(name(user.subscription_plan));
  return "No active plan";
};

export default function DashboardLayout() {
  const onlineFeatures = useOnlineFeatures();
  const { user, pharmacy, logout, updateSetting, isAdmin, can } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(() => {
    return localStorage.getItem("activityOpen") === "true";
  });

  const [isDark, setIsDark] = useState(() => {
    return !document.documentElement.classList.contains("light");
  });

  const filteredItems = navItems.filter((item) => (!item.adminOnly || isAdmin) && (!item.module || can(item.module, "read")) && (onlineFeatures || item.path !== "/support"));
  const accessKey = JSON.stringify(user?.access?.modules || null);
  const topNavItems = useMemo(() => filteredItems.filter((item) => !item.menuOnly), [isAdmin, onlineFeatures, accessKey]); // eslint-disable-line

  // Support replies not seen yet (badge in the user menu)
  const [supportUnread, setSupportUnread] = useState(0);
  useEffect(() => {
    // Support needs the cloud: an offline desktop would only get "needs internet"
    if (!onlineFeatures) return undefined;
    let live = true;
    const check = () =>
      axios
        .get(`${API}/support/unread`)
        .then((r) => live && setSupportUnread(r.data?.count || 0))
        .catch(() => {});
    check();
    const t = setInterval(check, 3 * 60 * 1000);
    window.addEventListener("support-read", check);
    return () => {
      live = false;
      clearInterval(t);
      window.removeEventListener("support-read", check);
    };
  }, [location.pathname, onlineFeatures]);

  // Global keyboard shortcuts (pages add their own with useShortcuts; theirs win)
  const visible = (selector) => [...document.querySelectorAll(selector)].find((el) => isVisible(el) && !el.disabled);
  const globalShortcuts = [
    ...filteredItems
      .filter((item) => item.shortcut)
      .map((item) => ({ combo: item.shortcut, label: item.label, group: "Go to", run: () => navigate(item.path) })),
    ...(can("assistant", "read") ? [{ combo: "alt+j", label: "DavaDesk AI", group: "Go to", run: () => requireFeature("ai.assistant") && navigate("/assistant") }] : []),
    {
      combo: "alt+n",
      label: "New (bill, purchase, note… on this page; else a new bill)",
      run: () => {
        const btn = visible('[data-shortcut="new"]');
        if (btn) return btn.click();
        if (can("billing", "create")) navigate("/billing", { state: { newBill: true } });
      },
    },
    {
      combo: "alt+k",
      label: "Search this page",
      run: () => {
        const el = visible('[data-shortcut="search"]') || visible('main input[type="search"], main input[placeholder^="Search"]');
        if (!el) return false;
        el.focus();
        el.select?.();
      },
    },
    { combo: "/", label: "Search this page", run: () => globalShortcuts.find((b) => b.combo === "alt+k").run() },
    {
      combo: "mod+enter",
      hidden: true,
      when: () => !!visible('[data-shortcut="save"]'),
      run: () => {
        const btn = visible('[data-shortcut="save"]');
        if (!btn) return false;
        btn.click();
      },
    },
    ...(can("activities", "read") ? [{ combo: "alt+l", label: "Recent activity panel", run: () => toggleActivity() }] : []),
  ];

  // Listen to dark/light theme mutations
  useEffect(() => {
    const handleClassChange = () => {
      setIsDark(!document.documentElement.classList.contains("light"));
    };

    const observer = new MutationObserver(handleClassChange);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });

    return () => observer.disconnect();
  }, []);

  // Highlight scroll handler
  useEffect(() => {
    if (location.state?.highlightId) {
      const id = location.state.highlightId;
      let attempts = 0;
      const interval = setInterval(() => {
        const el = document.getElementById(`record-${id}`);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
          el.classList.add(
            "bg-primary/20",
            "transition-colors",
            "duration-1000"
          );
          setTimeout(() => {
            el.classList.remove("bg-primary/20");
          }, 2000);
          clearInterval(interval);
        } else if (attempts > 10) {
          clearInterval(interval);
        }
        attempts++;
      }, 500);

      return () => clearInterval(interval);
    }
  }, [location.state?.highlightId]);

  const checkIsActive = (itemPath) => {
    const currentPath = location.pathname.toLowerCase().replace(/\/$/, "") || "/";
    const targetPath = itemPath.toLowerCase().replace(/\/$/, "") || "/";

    if (targetPath === "/dashboard") {
      return currentPath === "/dashboard" || currentPath === "/";
    }

    return currentPath === targetPath || currentPath.startsWith(`${targetPath}/`);
  };

  // The new theme opens as a circle from the button pressed (lib/themeTransition.js)
  const toggleTheme = (e) => {
    const nextDark = !isDark;
    setIsDark(nextDark);
    switchTheme(nextDark ? "dark" : "light", e?.currentTarget);
    updateSetting("theme", nextDark ? "dark" : "light");
  };

  // The activity log can be off for this user or the pharmacy (an open panel remembered from before stays shut)
  const canActivity = can("activities", "read");
  const toggleActivity = () => {
    const nextOpen = !activityOpen;
    setActivityOpen(nextOpen);
    updateSetting("activity_sidebar_open", nextOpen);
    localStorage.setItem("activityOpen", String(nextOpen));
  };

  const closeActivity = () => {
    setActivityOpen(false);
    updateSetting("activity_sidebar_open", false);
    localStorage.setItem("activityOpen", "false");
  };

  const handleLogout = async () => {
    if (IS_DESKTOP) {
      if (!window.confirm("Sign in with a different account? This account's copy on this computer will be removed. Everything already synced stays safe in the account.")) return;
      try {
        await signOutDesktop(false);
      } catch (err) {
        toast.error(String(err.message || err).replace(/^Error invoking remote method '[^']*': (Error: )?/, ""));
      }
      return;
    }
    logout();
    navigate("/login");
  };

  return (
    <ShortcutProvider globals={globalShortcuts}>
    <TourProvider user={user}>
    <TooltipProvider delayDuration={0}>
    <BroadcastProvider>
      <div
        className="h-screen w-screen max-h-screen max-md:h-[100dvh] max-md:max-h-[100dvh] bg-background flex flex-col select-none overflow-hidden"
        data-testid="dashboard-layout"
      >
        {/* Fixed Glassy Top Header Navigation Bar */}
        <header className="h-16 max-md:h-14 max-md:pt-[env(safe-area-inset-top)] max-md:box-content shrink-0 w-full z-50 border-b border-border/80 dark:border-border/50 bg-background/90 dark:bg-zinc-950/90 transition-colors duration-200">
          <div className="w-full h-full px-4 sm:px-6 max-md:px-3 flex items-center justify-between gap-4 max-md:gap-2">
            {/* Left Brand Identifier */}
            <div className="flex items-center gap-3 min-w-0 shrink">
              {/* Mobile Drawer Sheet Trigger */}
              <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
                <SheetTrigger asChild className="hidden md:inline-flex lg:hidden">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="hover:bg-muted/80 rounded-xl"
                    data-testid="mobile-menu-btn"
                    data-tour="menu-button"
                  >
                    <Menu className="w-5 h-5" />
                  </Button>
                </SheetTrigger>
                <SheetContent
                  side="left"
                  className="w-72 p-6 bg-background/95 border-r border-border/80 flex flex-col justify-between"
                >
                  <div className="space-y-6">
                    {/* Sheet Brand Logo */}
                    <div className="flex items-center gap-3 border-b border-border/50 pb-4">
                      {pharmacy?.logo_url ? (
                        <img
                          src={pharmacy.logo_url}
                          alt={pharmacy.name}
                          className="w-10 h-10 rounded-xl object-cover border border-border/50 shadow-sm"
                        />
                      ) : (
                        <img
                          src="/assets/svgs/logoBrand/logoOnlyWithoutBackground.svg"
                          alt="DavaDesk"
                          className="w-10 h-10 object-contain"
                        />
                      )}
                      <div>
                        <h2 className="font-black text-sm text-foreground leading-tight">
                          {pharmacy?.name || "DavaDesk"}
                        </h2>
                        <span className="text-[10px] text-orange-600 dark:text-orange-400 font-extrabold flex items-center gap-1 mt-0.5">
                          <Sparkles className="w-2.5 h-2.5 text-orange-500" />
                          {planLabel(user)}
                        </span>
                      </div>
                    </div>

                    {/* Sheet Navigation Items */}
                    <nav className="space-y-1.5">
                      {filteredItems.map((item) => {
                        const isItemActive = checkIsActive(item.path);
                        return (
                          <NavLink
                            key={item.path}
                            to={item.path}
                            onClick={() => setMobileOpen(false)}
                            className={`group flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-bold transition-all ${
                              isItemActive
                                ? "text-primary-foreground shadow-md bg-primary"
                                : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
                            }`}
                          >
                            <item.icon className={`w-5 h-5 shrink-0 transition-transform duration-300 ease-out ${isItemActive ? "" : "group-hover:-rotate-12 group-hover:scale-110"}`} />
                            <span>{item.label}</span>
                          </NavLink>
                        );
                      })}
                    </nav>
                  </div>

                  {/* Sheet Footer Logout */}
                  <div className={`border-t border-border/50 pt-4 ${IS_DESKTOP ? "hidden" : ""}`}>
                    <Button
                      variant="outline"
                      onClick={() => {
                        setMobileOpen(false);
                        handleLogout();
                      }}
                      className="w-full justify-start text-destructive hover:text-destructive hover:bg-destructive/10 border-destructive/20 font-bold rounded-xl h-10"
                    >
                      <LogOut className="w-4 h-4 mr-2" />
                      Logout
                    </Button>
                  </div>
                </SheetContent>
              </Sheet>

              {/* Desktop Logo & Name */}
              <div
                onClick={() => navigate("/dashboard")}
                className="flex items-center gap-3 cursor-pointer group min-w-0"
                title={pharmacy?.name || "DavaDesk"}
              >
                {pharmacy?.logo_url ? (
                  <img
                    data-brand-logo
                    src={pharmacy.logo_url}
                    alt={pharmacy.name}
                    className="w-9 h-9 rounded-xl object-cover border border-border/60 shadow-sm group-hover:scale-105 transition-transform"
                  />
                ) : (
                  <img
                    data-brand-logo
                    src="/assets/svgs/logoBrand/logoOnlyWithoutBackground.svg"
                    alt="DavaDesk"
                    className="w-9 h-9 object-contain group-hover:scale-105 transition-transform"
                  />
                )}
                <div onClick={(e) => e.stopPropagation()} className="min-w-0">
                <PharmacySwitcher>
                <div className="flex flex-col min-w-0 max-w-[160px] max-md:max-w-[140px] 2xl:max-w-[220px]">
                  <span data-brand-name className="font-black text-sm tracking-tight text-foreground group-hover:text-orange-500 transition-colors leading-tight truncate">
                    {pharmacy?.name || "DavaDesk"}
                  </span>
                  <span className="text-[10px] text-orange-600 dark:text-orange-400 font-extrabold flex items-center gap-1 truncate">
                    <Sparkles className="w-2.5 h-2.5 text-orange-500" />
                    {planLabel(user)}
                  </span>
                </div>
                </PharmacySwitcher>
                </div>
              </div>
            </div>

            {/* Top menu (desktop): fits on one line, overflow goes under "More" */}
            <TopNav items={topNavItems} isActive={checkIsActive} />

            {/* Right Controls Panel */}
            <div className="flex items-center gap-2.5 max-md:gap-1.5 shrink-0">
              {/* Phone: DavaDesk AI lives in the header instead of a floating bubble */}
              {onlineFeatures && can("assistant", "read") && <button
                type="button"
                onClick={() => requireFeature("ai.assistant") && navigate("/assistant")}
                aria-label="Open DavaDesk AI"
                data-tour="assistant-mobile"
                className="md:hidden flex h-9 w-9 items-center justify-center rounded-xl border border-border/60 active:scale-95"
              >
                <img src={AI_LOGO_SRC} alt="" className="h-7 w-7 rounded-full" />
              </button>}

              {onlineFeatures && <HeaderCredits />}
              {IS_DESKTOP && <DesktopSyncChip />}
              {IS_DESKTOP && <DesktopUpdateNotices />}

              {/* Theme Toggle Button */}
              <Button
                variant="ghost"
                size="icon"
                onClick={toggleTheme}
                data-testid="theme-toggle-btn"
                className="group relative hover:bg-muted/80 rounded-xl transition-all duration-200 hover:scale-105 active:scale-90 border border-border/60 dark:border-border/40 h-9 w-9 cursor-pointer max-md:hidden"
                title={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
              >
                <ThemeIcon dark={isDark} className="w-4.5 h-4.5" />
              </Button>

              {/* Alerts + activity (one spot in the welcome tour) */}
              <div className="flex items-center gap-2.5 max-md:gap-1.5" data-tour="alerts">
              {/* Notification Center */}
              <NotificationCenter />

              {/* Recent Activity Panel Toggle (only with the activity log) */}
              {can("activities", "read") && <Button
                variant="ghost"
                size="icon"
                onClick={toggleActivity}
                className={`group relative max-md:hidden rounded-xl border border-border/60 dark:border-border/40 h-9 w-9 transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer ${
                  activityOpen
                    ? "bg-orange-500/15 text-orange-500 border-orange-500/40 shadow-xs"
                    : "hover:bg-muted/80 text-foreground"
                }`}
                title={`Recent Activity (${formatCombo("alt+l")})`}
                data-kbd={formatCombo("alt+l")}
              >
                <Activity className="w-4.5 h-4.5 text-foreground dark:text-foreground transition-transform duration-200 group-hover:scale-110" />
              </Button>}
              </div>

              {/* User Avatar & Dropdown Menu */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    className="flex items-center gap-2 hover:bg-muted/80 text-foreground px-2.5 max-md:px-1 py-1.5 rounded-xl border border-border/60 dark:border-border/40 transition-all duration-200 hover:scale-[1.02] active:scale-[0.98] h-9 cursor-pointer"
                    data-testid="user-menu-btn"
                    data-tour="user-menu"
                  >
                    <Avatar className="w-7 h-7 ring-1 ring-border/60 shadow-xs shrink-0 transition-transform duration-200 group-hover:scale-105">
                      <AvatarImage src={user?.image_url} />
                      <AvatarFallback className="bg-orange-500/20 text-orange-600 dark:text-orange-400 text-xs font-black">
                        {user?.name?.charAt(0)?.toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <span className="hidden xl:inline text-xs font-extrabold text-foreground max-w-[120px] truncate" title={user?.name}>
                      {user?.name}
                    </span>
                    <ChevronDown className="w-3.5 h-3.5 text-muted-foreground max-md:hidden" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  className="w-56 mt-1 border border-border/80 dark:border-border/50 shadow-xl rounded-2xl p-1.5 bg-background/95 animate-in fade-in-0 zoom-in-95 duration-200"
                >
                  <div className="px-3 py-2 min-w-0">
                    <p className="text-xs font-extrabold text-foreground truncate">{user?.name}</p>
                    <p className="text-[11px] font-semibold text-muted-foreground truncate">{user?.email}</p>
                  </div>
                  <DropdownMenuSeparator className="bg-border/50 my-1" />
                  <DropdownMenuItem
                    onClick={() => navigate("/settings")}
                    data-testid="settings-dropdown"
                    className="cursor-pointer font-bold py-2 px-3 rounded-xl group hover:bg-orange-500/10 focus:bg-orange-500/10 text-foreground hover:text-orange-600 focus:text-orange-600 dark:hover:text-orange-400 dark:focus:text-orange-400 transition-colors"
                  >
                    <Settings className="w-4 h-4 mr-2.5 text-orange-500 group-hover:rotate-45 transition-transform duration-200" />
                    Settings
                  </DropdownMenuItem>
                  {onlineFeatures && <DropdownMenuItem
                    onClick={() => navigate("/support", { state: { from: location.pathname } })}
                    data-testid="support-dropdown"
                    className="cursor-pointer font-bold py-2 px-3 rounded-xl group hover:bg-orange-500/10 focus:bg-orange-500/10 text-foreground hover:text-orange-600 focus:text-orange-600 dark:hover:text-orange-400 dark:focus:text-orange-400 transition-colors"
                  >
                    <LifeBuoy className="w-4 h-4 mr-2.5 text-orange-500" />
                    Help & Support
                    {supportUnread > 0 && (
                      <span className="ml-auto rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-black text-primary-foreground" aria-label={`${supportUnread} new replies`}>
                        {supportUnread}
                      </span>
                    )}
                  </DropdownMenuItem>}
                  {!IS_DESKTOP && <TakeTourItem />}
                  <GuidedToursItem />
                  {DOWNLOADS_ENABLED && (
                    <DropdownMenuItem onClick={() => navigate("/download")} data-testid="download-desktop" className="cursor-pointer font-bold py-2 px-3 rounded-xl group hover:bg-orange-500/10 focus:bg-orange-500/10 text-foreground hover:text-orange-600 focus:text-orange-600 dark:hover:text-orange-400 dark:focus:text-orange-400 transition-colors">
                      <Download className="w-4 h-4 mr-2.5 text-orange-500" />
                      Download desktop app
                    </DropdownMenuItem>
                  )}
                  {user?.subscription?.kind === "PROMO" && (
                    <DropdownMenuItem
                      onClick={() => navigate("/early-access/terms")}
                      className="cursor-pointer font-bold py-2 px-3 rounded-xl group hover:bg-orange-500/10 focus:bg-orange-500/10 text-foreground hover:text-orange-600 focus:text-orange-600 dark:hover:text-orange-400 dark:focus:text-orange-400 transition-colors"
                    >
                      <FileText className="w-4 h-4 mr-2.5 text-orange-500" />
                      Early access terms
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator className="bg-border/50 my-1" />
                  <DropdownMenuItem
                    onClick={handleLogout}
                    data-testid="logout-btn"
                    className="text-destructive hover:bg-destructive/10 focus:bg-destructive/10 focus:text-destructive hover:text-destructive cursor-pointer font-bold py-2 px-3 rounded-xl group transition-colors"
                  >
                    <LogOut className="w-4 h-4 mr-2.5 text-destructive transition-transform group-hover:translate-x-0.5" />
                    {IS_DESKTOP ? "Switch account" : "Logout"}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </header>

        {/* Full-Width Seamless Page Content Area */}
        <div className="flex-1 min-h-0 relative flex overflow-hidden w-full">
          <main
            className={`flex-1 h-full overflow-y-auto w-full flex flex-col ${
              location.pathname.startsWith("/purchases") || location.pathname.startsWith("/billing")
                ? "p-2.5 sm:p-3.5 lg:px-4 lg:py-3"
                : "p-4 max-md:px-3 sm:p-6 lg:p-7"
            }`}
          >
            <div
              key={location.pathname}
              className={`dd-page flex-1 w-full flex flex-col ${
                location.pathname.startsWith("/purchases") || location.pathname.startsWith("/billing")
                  ? "max-w-none"
                  : "max-w-[1650px] mx-auto"
              }`}
            >
              <GuideOutlet />
            </div>
          </main>

          {/* Activity Sidebar overlay backdrop */}
          {activityOpen && canActivity && (
            <div
              className="fixed inset-0 z-45 bg-black/40 transition-opacity duration-300 md:hidden"
              onClick={closeActivity}
            />
          )}

          {/* Activity Sidebar drawer panel overlay */}
          <div
            className={`fixed right-0 top-0 bottom-0 z-50 shadow-2xl transition-transform duration-300 ease-in-out transform activity-sidebar ${
              activityOpen && canActivity ? "translate-x-0" : "translate-x-full"
            }`}
          >
            <RecentActivitySidebar
              open={activityOpen && canActivity}
              onClose={closeActivity}
            />
          </div>
        </div>

        {/* Admin broadcasts: floating notification card */}
        <BroadcastBannerSlot />

        {/* Phone: bottom tab bar */}
        <MobileBottomNav
          items={filteredItems}
          isActive={checkIsActive}
          onLogout={handleLogout}
          onOpenActivity={canActivity ? () => !activityOpen && toggleActivity() : null}
          pharmacy={pharmacy}
          planLabel={planLabel(user)}
          isDark={isDark}
          onToggleTheme={toggleTheme}
        />

        {/* DavaDesk AI launcher (phones use the header button) */}
        {onlineFeatures && can("assistant", "read") && <div className="max-md:hidden">
          <AssistantLauncher />
        </div>}
        <DesktopChoiceDialog />
      </div>
    </BroadcastProvider>
    </TooltipProvider>
    </TourProvider>
    </ShortcutProvider>
  );
}
