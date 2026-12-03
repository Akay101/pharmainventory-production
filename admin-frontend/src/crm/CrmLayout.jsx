// The CRM: its own menu over its own pages, sharing one copy of the leads so a
// contact made on one screen shows on the next without loading again.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef } from "react";
import { NavLink, Outlet, useLocation, useMatch } from "react-router-dom";
import { Activity, BadgeIndianRupee, LayoutGrid, PhoneCall, Settings, Trophy, Users } from "lucide-react";
import { AdminAPI } from "../api";
import { useApi } from "../hooks/useApi";
import { useAuth } from "../context/AuthContext";
import { useAdmin } from "../layout/AdminContext";
import { canManageCrm, canWorkLeads } from "./ContactFlow";

const Ctx = createContext(null);
export const useCrm = () => useContext(Ctx);

const TABS = [
  { to: "/crm", end: true, label: "Overview", icon: LayoutGrid },
  { to: "/crm/calls", label: "This week", icon: PhoneCall, count: "left" },
  { to: "/crm/leads", label: "Leads", icon: Users, count: "leads" },
  { to: "/crm/converted", label: "Converted", icon: Trophy, count: "converted" },
  { to: "/crm/payments", label: "Payments", icon: BadgeIndianRupee },
  { to: "/crm/activity", label: "Activity", icon: Activity },
  { to: "/crm/settings", label: "Settings", icon: Settings },
];

export default function CrmLayout() {
  const { user } = useAuth();
  const { setBadge } = useAdmin();
  const { data, error, loading, reload, setData } = useApi(() => AdminAPI.crmLeads(), []);
  const onLead = useMatch("/crm/leads/:leadId");

  const patch = useCallback((lead) => setData((d) => d && { ...d, leads: d.leads.some((l) => l.lead_id === lead.lead_id) ? d.leads.map((l) => (l.lead_id === lead.lead_id ? { ...lead, offer_5050: lead.offer_5050 || l.offer_5050 } : l)) : [lead, ...d.leads] }), [setData]);
  useEffect(() => {
    const on = (e) => patch(e.detail);
    window.addEventListener("crm:lead", on);
    return () => window.removeEventListener("crm:lead", on);
  }, [patch]);

  const counts = useMemo(() => {
    const leads = data?.leads || [];
    return { leads: leads.length, converted: leads.filter((l) => l.converted).length, left: leads.filter((l) => l.week.left > 0).length };
  }, [data]);
  const callsLeft = useMemo(() => (data?.leads || []).reduce((s, l) => s + l.week.left, 0), [data]);
  useEffect(() => {
    if (data) setBadge("calls", callsLeft);
  }, [data, callsLeft, setBadge]);

  const value = useMemo(
    () => ({ data, error, loading, reload, patch, canWork: canWorkLeads(user), canManage: canManageCrm(user), me: user }),
    [data, error, loading, reload, patch, user]
  );
  // On a phone the menu scrolls sideways: keep the open page's tab in sight
  const tabs = useRef(null);
  const { pathname } = useLocation();
  useEffect(() => {
    const nav = tabs.current;
    const on = nav?.querySelector('[aria-current="page"]');
    if (on) nav.scrollLeft = on.offsetLeft - nav.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2;
  }, [pathname, data]);

  return (
    <Ctx.Provider value={value}>
      <div className={onLead ? "hidden sm:block" : ""}>
        <nav ref={tabs} aria-label="CRM" className="no-scrollbar -mx-3.5 mb-4 flex gap-1 overflow-x-auto border-b border-slate-200 px-3.5 sm:mx-0 sm:mb-5 sm:px-0">
          {TABS.map(({ to, end, label, icon: Icon, count }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => `-mb-px flex min-h-[2.75rem] shrink-0 items-center gap-1.5 border-b-2 px-3 text-sm font-bold ${isActive ? "border-orange-600 text-orange-700" : "border-transparent text-slate-500 hover:text-slate-800"}`}
            >
              <Icon className="h-4 w-4" /> {label}
              {count && data && <span className="rounded-full bg-slate-100 px-1.5 text-[11px] tabular-nums text-slate-600">{counts[count]}</span>}
            </NavLink>
          ))}
        </nav>
      </div>
      <Outlet />
    </Ctx.Provider>
  );
}
