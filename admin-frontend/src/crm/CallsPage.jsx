// The weekly call list: everyone is contacted three times a week (Settings). The
// count starts again on Monday by itself; earlier weeks stay here to look back at.
import React, { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { CheckCircle2, ChevronLeft, ChevronRight } from "lucide-react";
import { AdminAPI } from "../api";
import { useApi } from "../hooks/useApi";
import { PageError, PageLoader } from "../components/PageState";
import { useCrm } from "./CrmLayout";
import { LeadList } from "./LeadCard";
import { Chips, btnLight, istDay, shiftWeek, weekLabel } from "./ui";

const time = (d) => (d ? new Date(d).getTime() : 0);
const isDue = (l) => !!l.next_follow_up_at && istDay(l.next_follow_up_at) <= istDay();
const later = (l) => !!l.next_follow_up_at && istDay(l.next_follow_up_at) > istDay();
// Promised calls first, then hot leads and trials about to end, then whoever waited longest
const urgency = (l) => (isDue(l) ? 0 : l.stage.id === "HOT" ? 1 : l.status === "TRIAL" && l.plan.days_left <= 3 ? 2 : later(l) ? 5 : 3);

function Week({ leads, target, current }) {
  const { me, data } = useCrm();
  const [params, setParams] = useSearchParams();
  const get = (k) => params.get(k) || "ALL";
  const set = (k, v) => setParams((p) => { const n = new URLSearchParams(p); if (v === "ALL") n.delete(k); else n.set(k, v); return n; }, { replace: true });
  const view = get("view");
  const stage = get("stage");
  const mine = params.get("mine") === "1";

  const scope = useMemo(() => leads.filter((l) => (current ? l.week.in_list : l.week.done > 0) && (!mine || l.assigned_to?.id === (me?.id || me?._id))), [leads, current, mine, me]);
  const typed = scope.filter((l) => stage === "ALL" || l.stage.id === stage);
  const inView = (l, v) => (v === "ALL" ? (current ? l.week.left > 0 : true) : v === "DUE" ? isDue(l) : v === "DONE" ? l.week.done >= target : l.week.done === Number(v));
  const rows = typed.filter((l) => inView(l, view)).sort((a, b) => urgency(a) - urgency(b) || a.week.done - b.week.done || time(a.last_contact?.at) - time(b.last_contact?.at));
  const count = (v) => typed.filter((l) => inView(l, v)).length;
  const made = scope.reduce((s, l) => s + l.week.done, 0);
  const left = scope.reduce((s, l) => s + l.week.left, 0);

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">
        {current ? <><b className="text-slate-900">{left}</b> calls left, <b className="text-slate-900">{made}</b> made. Each lead is contacted {target} times, answered or not.</> : <><b className="text-slate-900">{made}</b> contacts with <b className="text-slate-900">{scope.length}</b> leads in that week.</>}
      </p>
      <Chips
        label="Contacts made"
        value={view}
        onChange={(v) => set("view", v)}
        items={[
          { id: "ALL", label: current ? "Left to contact" : "All", count: count("ALL") },
          ...(current ? [{ id: "DUE", label: "Follow-up due", count: count("DUE") }, { id: "0", label: "Not contacted", count: count("0") }] : []),
          ...Array.from({ length: target - 1 }, (_, i) => ({ id: String(i + 1), label: `${i + 1} of ${target} done`, count: count(String(i + 1)) })),
          { id: "DONE", label: "Fully contacted", count: count("DONE") },
        ]}
      />
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Lead type" className="min-h-[2.5rem] rounded-xl border border-slate-200 bg-white px-3 text-base font-semibold text-slate-700 sm:text-sm" value={stage} onChange={(e) => set("stage", e.target.value)}>
          <option value="ALL">Every lead type</option>
          {data.settings.stages.filter((s) => scope.some((l) => l.stage.id === s.id)).map((s) => <option key={s.id} value={s.id}>{s.label} ({scope.filter((l) => l.stage.id === s.id).length})</option>)}
        </select>
        <label className="flex min-h-[2.5rem] items-center gap-2 text-sm font-semibold text-slate-700">
          <input type="checkbox" className="h-4 w-4 accent-orange-600" checked={mine} onChange={(e) => set("mine", e.target.checked ? "1" : "ALL")} /> Assigned to me
        </label>
      </div>
      {current && view === "ALL" && !rows.length && typed.length > 0 ? (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-12 text-center">
          <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-600" />
          <p className="mt-2 font-extrabold text-emerald-900">Everyone here is fully contacted</p>
          <p className="text-sm text-emerald-800">The count starts again on Monday.</p>
        </div>
      ) : (
        <LeadList key={`${view}:${stage}:${mine}`} leads={rows} empty={current ? "Nobody here." : "No contacts were recorded."} />
      )}
    </div>
  );
}

function PastWeek({ week }) {
  const { data, error, reload } = useApi(() => AdminAPI.crmLeads(week), [week]);
  if (!data) return error ? <PageError error={error} onRetry={reload} /> : <PageLoader />;
  return <Week leads={data.leads} target={data.settings.weekly_target} current={false} />;
}

export default function CallsPage() {
  const { data, error, reload } = useCrm();
  const [params, setParams] = useSearchParams();
  if (!data) return error ? <PageError error={error} onRetry={reload} /> : <PageLoader />;
  const now = data.this_week;
  const asked = params.get("week");
  const week = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked < now ? asked : now;
  const go = (w) => setParams(w === now ? {} : { week: w });
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-2">
        <button type="button" className={`${btnLight} px-3`} onClick={() => go(shiftWeek(week, -1))} aria-label="Week before"><ChevronLeft className="h-4 w-4" /></button>
        <div className="text-center">
          <p className="text-sm font-extrabold text-slate-900">{week === now ? "This week" : week === shiftWeek(now, -1) ? "Last week" : "Past week"}</p>
          <p className="text-xs text-slate-500">{weekLabel(week)}</p>
        </div>
        <button type="button" className={`${btnLight} px-3`} disabled={week === now} onClick={() => go(shiftWeek(week, 1))} aria-label="Week after"><ChevronRight className="h-4 w-4" /></button>
      </div>
      {week === now ? <Week leads={data.leads} target={data.settings.weekly_target} current /> : <PastWeek key={week} week={week} />}
    </div>
  );
}
