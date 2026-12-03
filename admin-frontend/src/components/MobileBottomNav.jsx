import React from "react";
import { NavLink } from "react-router-dom";
import { Building2, CalendarClock, Flame, LayoutDashboard, Menu } from "lucide-react";
import { useAdmin } from "../layout/AdminContext";

// The four pages used most on a phone; everything else is under More
const TABS = [
  { to: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { to: "/crm", label: "CRM", icon: Flame, badge: "calls" },
  { to: "/pharmacies", label: "Stores", icon: Building2 },
  { to: "/subscriptions", label: "Plans", icon: CalendarClock },
];
const item = "relative flex flex-1 flex-col items-center justify-center gap-1 text-[11px] font-semibold";

export default function MobileBottomNav({ onMore }) {
  const { badges } = useAdmin();
  return (
    <nav className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-lg border-t border-slate-200/90 lg:hidden bottom-nav-safe" aria-label="Main">
      <div className="flex h-16 items-stretch px-1">
        {TABS.map(({ to, label, icon: Icon, badge }) => (
          <NavLink key={to} to={to} className={({ isActive }) => `${item} ${isActive ? "text-orange-600" : "text-slate-500"}`}>
            <span className="relative">
              <Icon className="h-5 w-5" />
              {badge && badges[badge] > 0 && (
                <span className="absolute -right-3.5 -top-1.5 min-w-4 rounded-full border border-white bg-rose-500 px-1 text-center text-[9px] font-extrabold leading-[14px] text-white">
                  {badges[badge] > 99 ? "99+" : badges[badge]}
                </span>
              )}
            </span>
            {label}
          </NavLink>
        ))}
        <button type="button" onClick={onMore} className={`${item} text-slate-500`}>
          <Menu className="h-5 w-5" />
          More
        </button>
      </div>
    </nav>
  );
}
