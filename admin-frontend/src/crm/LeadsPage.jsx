import React, { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ListFilter, Search } from "lucide-react";
import { useAdmin } from "../layout/AdminContext";
import { PageError, PageLoader } from "../components/PageState";
import { useCrm } from "./CrmLayout";
import { LeadList } from "./LeadCard";
import { Chips, btnLight, input, istDay } from "./ui";

const time = (d) => (d ? new Date(d).getTime() : 0);
export const SORTS = {
  newest: ["Newest first", (a, b) => time(b.created_at) - time(a.created_at)],
  oldest: ["Oldest first", (a, b) => time(a.created_at) - time(b.created_at)],
  least: ["Least contacted this week", (a, b) => a.week.done - b.week.done || time(a.last_contact?.at) - time(b.last_contact?.at)],
  longest: ["Longest since a contact", (a, b) => time(a.last_contact?.at) - time(b.last_contact?.at)],
  ending: ["Plan ending soonest", (a, b) => (time(a.plan?.ends_at) || Infinity) - (time(b.plan?.ends_at) || Infinity)],
  revenue: ["Paid the most", (a, b) => b.revenue_paise - a.revenue_paise],
};
export const matchText = (l, q) => {
  const t = q.trim().toLowerCase();
  if (!t) return true;
  const digits = t.replace(/\D/g, "");
  return (
    [l.name, l.pharmacy_name, l.email, l.location, ...l.users.map((u) => `${u.name} ${u.email}`), ...l.linked_pharmacies.map((p) => p.name)].join(" ").toLowerCase().includes(t) ||
    (digits.length >= 4 && String(l.mobile).replace(/\D/g, "").includes(digits))
  );
};

export default function LeadsPage() {
  const { data, error, reload, me } = useCrm();
  const { search, setSearch } = useAdmin();
  // Filters live in the address, so a view can be shared or come back to
  const [params, setParams] = useSearchParams();
  const get = (k, d = "ALL") => params.get(k) || d;
  const set = (k, v, d = "ALL") => setParams((p) => { const n = new URLSearchParams(p); if (v === d) n.delete(k); else n.set(k, v); return n; }, { replace: true });
  const [more, setMore] = useState(false);
  const f = { status: get("status"), stage: get("stage"), week: get("contacts"), owner: get("owner"), sort: SORTS[get("sort", "newest")] ? get("sort", "newest") : "newest", checkout: params.get("checkout") === "1" };

  const leads = data?.leads;
  const base = useMemo(() => {
    if (!leads) return [];
    return leads.filter((l) =>
      matchText(l, search) &&
      (f.stage === "ALL" || (!l.converted && l.stage.id === f.stage)) &&
      (f.week === "ALL" || (f.week === "DUE" ? l.next_follow_up_at && istDay(l.next_follow_up_at) <= istDay() : f.week === "NEVER" ? !l.last_contact : f.week === "LEFT" ? l.week.left > 0 : l.week.done >= l.week.target)) &&
      (f.owner === "ALL" || (f.owner === "NONE" ? !l.assigned_to : l.assigned_to?.id === f.owner)) &&
      (!f.checkout || l.abandoned_checkout_at)
    );
  }, [leads, search, f.stage, f.week, f.owner, f.checkout]);
  const rows = useMemo(() => base.filter((l) => f.status === "ALL" || (f.status === "OPEN" ? !l.converted : l.status === f.status)).sort(SORTS[f.sort][1]), [base, f.status, f.sort]);

  if (!data) return error ? <PageError error={error} onRetry={reload} /> : <PageLoader />;
  const n = (s) => base.filter((l) => l.status === s).length;
  const extra = [f.stage !== "ALL", f.week !== "ALL", f.owner !== "ALL", f.checkout].filter(Boolean).length;
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input type="search" className={`${input} pl-9`} placeholder="Name, pharmacy, mobile, email or place" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <button type="button" className={btnLight} aria-expanded={more} onClick={() => setMore((m) => !m)}><ListFilter className="h-4 w-4" /> Filters{extra ? ` (${extra})` : ""}</button>
      </div>
      {more && (
        <div className="grid gap-2 rounded-2xl border border-slate-200 bg-white p-3 sm:grid-cols-2 lg:grid-cols-4">
          <select aria-label="Lead type" className={input} value={f.stage} onChange={(e) => set("stage", e.target.value)}>
            <option value="ALL">Any lead type</option>
            {data.settings.stages.map((s) => <option key={s.id} value={s.id}>{s.label}{s.archived ? " (old)" : ""}</option>)}
          </select>
          <select aria-label="Contacts" className={input} value={f.week} onChange={(e) => set("contacts", e.target.value)}>
            <option value="ALL">Contacted or not</option>
            <option value="LEFT">Calls left this week</option>
            <option value="FULL">Fully contacted this week</option>
            <option value="NEVER">Never contacted</option>
            <option value="DUE">Follow-up due</option>
          </select>
          <select aria-label="Assigned to" className={input} value={f.owner} onChange={(e) => set("owner", e.target.value)}>
            <option value="ALL">Assigned to anyone</option>
            <option value="NONE">Not assigned</option>
            {data.team.map((t) => <option key={t.id} value={t.id}>{t.name}{t.name === me?.name ? " (you)" : ""}</option>)}
          </select>
          <select aria-label="Sort" className={input} value={f.sort} onChange={(e) => set("sort", e.target.value, "newest")}>
            {Object.entries(SORTS).map(([k, [t]]) => <option key={k} value={k}>{t}</option>)}
          </select>
          {(extra > 0 || f.sort !== "newest") && <button type="button" className="min-h-[2.5rem] text-left text-sm font-bold text-orange-700" onClick={() => setParams(f.status === "ALL" ? {} : { status: f.status }, { replace: true })}>Clear filters{f.checkout ? " (showing people who left at checkout)" : ""}</button>}
        </div>
      )}
      <Chips
        label="Where they stand"
        value={f.status}
        onChange={(v) => set("status", v)}
        items={[{ id: "ALL", label: "All", count: base.length }, { id: "OPEN", label: "Not converted", count: base.filter((l) => !l.converted).length }, ...Object.entries(data.statuses).map(([id, s]) => ({ id, label: s.label, count: n(id) })).filter((s) => s.count || s.id === f.status)]}
      />
      <LeadList key={JSON.stringify(f)} leads={rows} empty="No lead matches. Change the search or the filters." />
    </div>
  );
}
