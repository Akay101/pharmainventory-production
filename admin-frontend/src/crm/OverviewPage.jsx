import React, { useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlarmClock, ChevronRight, Hourglass, ShoppingCart } from "lucide-react";
import { AdminAPI } from "../api";
import { useApi } from "../hooks/useApi";
import { PageError, PageLoader } from "../components/PageState";
import { Columns, Legend } from "./charts";
import { leadUrl } from "./LeadCard";
import { BarList, Card, KIND_LABEL, SERIES, Stat, StageTag, ago, btnPrimary, dueLabel, fmtDate, money, moneyShort, weekLabel } from "./ui";

const month = (k) => new Date(`${k}-15T00:00:00Z`).toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" });
const monthLong = (k) => new Date(`${k}-15T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
const dayShort = (k) => new Date(`${k}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", timeZone: "UTC" });
const dm = (k) => new Date(`${k}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

function Attention({ icon: Icon, title, count, rows, sub, to, empty }) {
  return (
    <Card title={<span className="flex items-center gap-2"><Icon className="h-4 w-4 text-slate-400" /> {title} <span className="tabular-nums text-slate-400">{count}</span></span>} pad={false} right={count > rows.length ? <Link to={to} className="text-xs font-bold text-orange-700 hover:underline">See all</Link> : null}>
      {rows.length === 0 ? (
        <p className="px-5 pb-6 pt-3 text-sm text-slate-500">{empty}</p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-100">
          {rows.slice(0, 5).map((l) => (
            <li key={l.lead_id}>
              <Link to={leadUrl(l.lead_id)} className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50 sm:px-5">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold text-slate-900">{l.pharmacy_name}</span>
                  <span className="block truncate text-xs text-slate-500">{l.name} · {sub(l)}</span>
                </span>
                <StageTag stage={l.stage} />
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export default function OverviewPage() {
  const navigate = useNavigate();
  const { data: d, error, reload } = useApi(() => AdminAPI.crmOverview(), []);
  useEffect(() => {
    window.addEventListener("crm:lead", reload);
    return () => window.removeEventListener("crm:lead", reload);
  }, [reload]);
  if (!d) return error ? <PageError error={error} onRetry={reload} /> : <PageLoader />;
  const { revenue: r, leads: l, contacts: c, attention: a } = d;
  const pct = c.planned ? Math.round(((c.planned - c.left) / c.planned) * 100) : 0;
  const kinds = ["PLAN", "ADDON", "CREDITS", "MANUAL"].map((k) => [k, KIND_LABEL[k], SERIES[k]]);
  const growth = r.last_month_paise ? Math.round(((r.this_month_paise - r.last_month_paise) / r.last_month_paise) * 100) : null;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
        <section className="rounded-2xl bg-slate-900 p-5 text-white sm:p-6">
          <p className="text-sm font-semibold text-slate-300">Total revenue</p>
          <p className="mt-1 text-4xl font-extrabold tracking-tight sm:text-5xl" data-testid="total-revenue">{money(r.total_paise)}</p>
          <p className="mt-1 text-xs text-slate-400">With GST. {money(r.taxable_paise)} before GST, from {r.sales} payment{r.sales === 1 ? "" : "s"}. Granted access is never counted.</p>
          <dl className="mt-5 grid grid-cols-3 gap-3 border-t border-white/10 pt-4 text-sm">
            <div><dt className="text-xs text-slate-400">This month</dt><dd className="mt-0.5 font-extrabold tabular-nums">{money(r.this_month_paise)}</dd></div>
            <div><dt className="text-xs text-slate-400">Last month</dt><dd className="mt-0.5 font-extrabold tabular-nums">{money(r.last_month_paise)}{growth !== null && <span className="ml-1 text-xs font-semibold text-slate-400">{growth > 0 ? "+" : ""}{growth}%</span>}</dd></div>
            <div><dt className="text-xs text-slate-400">Per customer</dt><dd className="mt-0.5 font-extrabold tabular-nums">{money(r.per_customer_paise)}</dd></div>
          </dl>
        </section>
        <section className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-sm font-semibold text-slate-600">Calls this week</p>
            <p className="text-xs text-slate-500">{weekLabel(d.week)}</p>
          </div>
          <p className="mt-1 text-4xl font-extrabold tracking-tight text-slate-900 sm:text-5xl"><span data-testid="calls-left">{c.left}</span> <span className="text-lg font-bold text-slate-400">left of {c.planned}</span></p>
          <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><div className="h-full rounded-full bg-emerald-600" style={{ width: `${pct}%` }} /></div>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
            {c.progress.map((p) => <span key={p.done}><b className="text-slate-900">{p.leads}</b> {p.done === d.weekly_target ? "fully contacted" : p.done === 0 ? "not contacted" : `contacted ${p.done}×`}</span>)}
          </div>
          <Link to="/crm/calls" className={`${btnPrimary} mt-4 w-full sm:mt-auto sm:w-fit`}>Start calling <ChevronRight className="h-4 w-4" /></Link>
        </section>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 lg:grid-cols-6">
        <Stat label="All leads" value={l.total} sub={`${l.extra_users} extra users, ${l.linked_pharmacies} linked`} onClick={() => navigate("/crm/leads")} />
        <Stat label="Converted" tone="emerald" value={l.converted} sub={`${l.conversion_rate}% of pharmacies`} onClick={() => navigate("/crm/converted")} />
        <Stat label="Granted free" tone="blue" value={l.granted} sub="Running, not paid" onClick={() => navigate("/crm/leads?status=GRANTED")} />
        <Stat label="On trial" tone="amber" value={l.trial} sub={`${a.trials_ending} end within 7 days`} onClick={() => navigate("/crm/leads?status=TRIAL")} />
        <Stat label="Unfinished sign-ups" tone="zinc" value={l.unfinished} sub="No pharmacy yet" onClick={() => navigate("/crm/leads?status=UNFINISHED")} />
        <Stat label="Time to convert" tone="violet" value={l.days_to_convert === null ? "—" : `${l.days_to_convert} d`} sub="Average, from sign-up" />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Attention icon={AlarmClock} title="Follow-ups due" count={a.follow_ups_due} rows={a.follow_ups} sub={(x) => dueLabel(x.next_follow_up_at)} to="/crm/calls?view=DUE" empty="Nobody is waiting for a call back." />
        <Attention icon={Hourglass} title="Trials ending" count={a.trials_ending} rows={a.trials} sub={(x) => `ends ${fmtDate(x.plan.ends_at)}`} to="/crm/leads?status=TRIAL" empty="No trial ends in the next 7 days." />
        <Attention icon={ShoppingCart} title="Left at checkout" count={a.abandoned} rows={a.abandoned_leads} sub={(x) => `tried to pay ${ago(x.abandoned_checkout_at)}`} to="/crm/leads?checkout=1" empty="Nobody left a payment unfinished in 30 days." />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <Card title="Revenue by month" hint="Money received, last 12 months" right={<Legend items={kinds.filter(([k]) => r.by_kind.find((x) => x.kind === k).amount_paise).map(([, n, col]) => [n, col])} />}>
          <Columns data={r.by_month} x="month" stacked series={kinds} fmt={money} axisFmt={moneyShort} tickFmt={month} titleOf={monthLong} />
        </Card>
        <Card title="What they paid for">
          <BarList rows={r.by_kind.map((k) => ({ id: k.kind, label: KIND_LABEL[k.kind], value: k.amount_paise, text: `${money(k.amount_paise)} · ${k.sales}`, tone: { PLAN: "orange", ADDON: "blue", CREDITS: "cyan", MANUAL: "violet" }[k.kind] }))} empty="No payments yet" />
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Sign-ups and conversions" hint="Per week, last 12 weeks" right={<Legend items={[["Signed up", SERIES.signups], ["First payment", SERIES.converted]]} />}>
          <Columns data={l.growth} x="week" series={[["signups", "Signed up", SERIES.signups], ["converted", "First payment", SERIES.converted]]} tickFmt={dm} titleOf={weekLabel} />
        </Card>
        <Card title="Contacts per day" hint="This week" right={<Legend items={[["Answered", SERIES.answered, c.answered], ["Not answered", SERIES.missed, c.missed]]} />}>
          <Columns data={c.by_day} x="day" stacked series={[["answered", "Answered", SERIES.answered], ["missed", "Not answered", SERIES.missed]]} tickFmt={dayShort} titleOf={dm} />
        </Card>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <Card title="Where leads stand">
          <BarList rows={l.by_status.map((s) => ({ ...s, value: s.count }))} onPick={(s) => navigate(`/crm/leads?status=${s.id}`)} />
        </Card>
        <Card title="Lead types" hint="Leads not converted yet">
          <BarList rows={l.by_stage.map((s) => ({ ...s, value: s.count }))} onPick={(s) => navigate(`/crm/leads?stage=${s.id}`)} />
        </Card>
        <Card title="Team this week" hint="Contacts made by each person">
          {c.by_admin.length === 0 ? <p className="py-6 text-center text-sm text-slate-500">No contacts yet this week</p> : (
            <BarList rows={c.by_admin.map((x) => ({ id: x.id || x.name, label: x.name, value: x.contacts, text: `${x.contacts} · ${x.answered} answered`, tone: "cyan" }))} />
          )}
        </Card>
      </div>

      <Card title="Past weeks" hint="What was done, week by week">
        <ul className="divide-y divide-slate-100">
          {[...c.history].reverse().map((w) => (
            <li key={w.week}>
              <Link to={`/crm/calls?week=${w.week}`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 text-sm hover:text-orange-700">
                <span className="font-bold text-slate-900">{w.week === d.week ? "This week" : weekLabel(w.week)}</span>
                <span className="text-xs text-slate-600"><b>{w.contacts}</b> contacts · <b>{w.answered}</b> answered · <b>{w.leads}</b> leads · <b>{w.full}</b> fully contacted</span>
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
