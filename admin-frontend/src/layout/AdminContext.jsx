// What every page of the panel shares: the database being watched, opening a
// user or pharmacy over the current page, and the numbers on the menu.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { AdminAPI, getActiveEnv, setActiveEnv } from "../api";

const Ctx = createContext(null);
export const useAdmin = () => useContext(Ctx);

export function AdminProvider({ children }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [env, setEnv] = useState(getActiveEnv());
  const [envStatus, setEnvStatus] = useState(null);
  const [version, setVersion] = useState(0); // Refresh button: pages load again
  const [search, setSearch] = useState("");
  const [badges, setBadges] = useState({ calls: 0, promos: 0, support: 0, offer: 0 });
  const setBadge = useCallback((key, n) => setBadges((b) => (b[key] === n ? b : { ...b, [key]: n })), []);

  const switchEnv = (next) => {
    if (next === env) return;
    setActiveEnv(next);
    setEnv(next);
    toast.info(`Now showing the ${next.toUpperCase()} database`);
  };
  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  // Menu numbers and the connection light
  useEffect(() => {
    let live = true;
    const set = (key, p, pick) => p.then((r) => live && setBadge(key, pick(r.data) || 0)).catch(() => {});
    const support = () => set("support", AdminAPI.getSupportTickets({ unread: 1, limit: 1 }), (d) => d.counts?.unread);
    support();
    set("offer", AdminAPI.getOfferLeads({ limit: 1 }), (d) => d.summary?.not_sent);
    set("promos", AdminAPI.getPromos(), (d) => d.summary?.active);
    set("calls", AdminAPI.getMetrics(), (d) => d.metrics?.contacts_left);
    AdminAPI.getEnvStatus()
      .then((r) => live && setEnvStatus(r.data.status))
      .catch(() => {});
    const t = setInterval(support, 2 * 60 * 1000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [env, version, setBadge]);

  // A user or pharmacy opens at its own address, over the page you are on
  const openOver = useCallback(
    (path) => navigate(path, { state: { background: location.state?.background || location } }),
    [navigate, location]
  );
  const openUser = useCallback((id) => id && openOver(`/users/${encodeURIComponent(id)}`), [openOver]);
  const openPharmacy = useCallback((id) => id && openOver(`/pharmacies/${encodeURIComponent(id)}`), [openOver]);
  const openLead = useCallback((id) => id && navigate(`/crm/leads/${encodeURIComponent(String(id).replace(/^pending:/, ""))}`), [navigate]);

  const value = useMemo(
    () => ({ env, envStatus, switchEnv, version, refresh, search, setSearch, badges, setBadge, openOver, openUser, openPharmacy, openLead }),
    [env, envStatus, version, refresh, search, badges, setBadge, openOver, openUser, openPharmacy, openLead] // eslint-disable-line react-hooks/exhaustive-deps
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
