import React from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Building2, PhoneCall, Plus } from "lucide-react";
import DataTable from "../components/DataTable";
import { Columns, Legend } from "../crm/charts";
import { BarList, Card, SERIES, Stat, Tag, btnLight, btnPrimary, fmtDate, money } from "../crm/ui";

export default function DashboardOverview({ metrics, trends, activeEnv, onOpenUser, onOpenPharmacy, onOpenLead }) {
  const navigate = useNavigate();
  const m = metrics?.metrics || {};
  const recent = metrics?.recent_registrations || [];
  const plans = (metrics?.plan_breakdown || []).map((p) => ({
    id: p.code,
    label: p.name,
    value: p.paid + p.granted + p.trial,
    text: [p.paid && `${p.paid} paid`, p.granted && `${p.granted} granted`, p.trial && `${p.trial} trial`].filter(Boolean).join(" · "),
    tone: "orange",
  }));

  return (
    <div className="space-y-4">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="flex items-center gap-2.5 text-2xl font-extrabold tracking-tight text-slate-900">
            Dashboard <Tag tone={activeEnv === "prod" ? "amber" : "emerald"}>{activeEnv.toUpperCase()}</Tag>
          </h2>
          <p className="mt-0.5 text-sm text-slate-500">Everything here is counted from the {activeEnv === "prod" ? "production" : "development"} database.</p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <Link to="/crm/calls" className={btnPrimary}><PhoneCall className="h-4 w-4" /> {m.contacts_left || 0} calls left</Link>
          <Link to="/promos/new" className={btnLight}><Plus className="h-4 w-4" /> Promo code</Link>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 xl:grid-cols-6">
        <Stat label="Total revenue" tone="emerald" value={money(m.revenue_paise)} sub="With GST" onClick={() => navigate("/crm")} />
        <Stat label="Paid customers" tone="emerald" value={m.paid_customers ?? "—"} sub={`${m.conversion_rate || 0}% of pharmacies`} onClick={() => navigate("/crm/converted")} />
        <Stat label="Granted free" tone="blue" value={m.granted ?? "—"} sub={`${m.on_trial || 0} more on trial`} onClick={() => navigate("/crm/leads?status=GRANTED")} />
        <Stat label="Leads" tone="rose" value={m.total_leads ?? "—"} sub="Not converted yet" onClick={() => navigate("/crm/leads?status=OPEN")} />
        <Stat label="Pharmacies" tone="violet" value={m.total_pharmacies ?? "—"} sub={`${m.new_this_week || 0} new in 7 days`} onClick={() => navigate("/pharmacies")} />
        <Stat label="Users" value={m.total_users ?? "—"} sub={`${m.active_promo_codes || 0} active promo codes`} onClick={() => navigate("/users")} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.8fr_1fr]">
        <Card title="Sign-ups and first payments" hint="Last 14 days" right={<Legend items={[["Signed up", SERIES.signups], ["First payment", SERIES.converted]]} />}>
          <Columns data={trends?.timeline || []} x="date" series={[["signups", "Signed up", SERIES.signups], ["subscriptions", "First payment", SERIES.converted]]} height={240} />
        </Card>
        <Card title="Running plans" hint="Pharmacies on each plan">
          <BarList rows={plans} empty="No running plans" />
        </Card>
      </div>

      <Card title="Recent sign-ups" pad={false} right={<Link to="/crm/leads" className="inline-flex items-center gap-1 text-sm font-bold text-orange-700 hover:underline">All leads <ArrowRight className="h-4 w-4" /></Link>}>
        <div className="mt-3 overflow-hidden rounded-b-2xl border-t border-slate-100">
          <DataTable className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-500">
              <tr><th className="px-5 py-3">Customer</th><th className="px-4 py-3">Contact</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Signed up</th><th className="px-5 py-3" /></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {recent.length === 0 && <tr><td colSpan={5} className="py-8 text-center text-slate-500">No sign-ups in this database</td></tr>}
              {recent.map((l) => (
                <tr key={l.lead_id}>
                  <td className="px-5 py-3">
                    <button type="button" className="block text-left font-extrabold text-slate-900 hover:text-orange-700" onClick={() => onOpenUser(l.type === "ACCOUNT" ? l.lead_id : `pending:${l.lead_id}`)}>{l.name}</button>
                    <button type="button" disabled={!l.pharmacy_id} onClick={() => onOpenPharmacy(l.pharmacy_id)} className="mt-0.5 inline-flex items-center gap-1 text-left text-xs text-slate-600 enabled:hover:underline"><Building2 className="h-3 w-3 shrink-0 text-slate-400" /> {l.pharmacy_name}</button>
                  </td>
                  <td className="px-4 py-3"><span className="block tabular-nums text-slate-800">{l.mobile || "—"}</span><span className="block text-xs text-slate-500">{l.email}</span></td>
                  <td className="px-4 py-3"><Tag tone={l.status_tone}>{l.status_label}</Tag></td>
                  <td className="px-4 py-3 text-slate-600">{fmtDate(l.created_at)}</td>
                  <td className="px-5 py-3 text-right"><button type="button" onClick={() => onOpenLead(l.lead_id)} className={btnLight}>Open in CRM</button></td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </div>
      </Card>
    </div>
  );
}
