import React from "react";
import { Link } from "react-router-dom";
import DataTable from "../components/DataTable";
import { PageError, PageLoader } from "../components/PageState";
import { useCrm } from "./CrmLayout";
import { leadUrl } from "./LeadCard";
import { Stat, Tag, btnLight, fmtDate, money } from "./ui";

export default function ConvertedPage() {
  const { data, error, reload } = useCrm();
  if (!data) return error ? <PageError error={error} onRetry={reload} /> : <PageLoader />;
  const rows = data.leads.filter((l) => l.converted).sort((a, b) => b.revenue_paise - a.revenue_paise);
  const sum = (k) => rows.reduce((s, l) => s + l[k], 0);
  const unknown = rows.filter((l) => !l.revenue_paise).length;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
        <Stat label="Total revenue" tone="emerald" value={money(sum("revenue_paise"))} sub="With GST" />
        <Stat label="Converted" tone="emerald" value={rows.length} sub={`${rows.filter((l) => l.status === "PAID").length} with a running plan`} />
        <Stat label="Paid online" tone="orange" value={money(sum("online_paise"))} />
        <Stat label="Recorded by hand" tone="violet" value={money(sum("manual_paise"))} />
      </div>
      {unknown > 0 && <p className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900"><b>{unknown} customer{unknown > 1 ? "s have" : " has"} no amount yet.</b> Open them and press Edit conversion to enter what they paid.</p>}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {rows.length === 0 ? <p className="px-5 py-14 text-center text-sm text-slate-500">Nobody has paid yet. A lead moves here by itself when a payment comes in.</p> : (
          <DataTable className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-500">
              <tr><th className="px-5 py-3">Customer</th><th className="px-4 py-3">Paid</th><th className="px-4 py-3">First payment</th><th className="px-4 py-3">Plan</th><th className="px-4 py-3">Users and pharmacies</th><th className="px-5 py-3" /></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((l) => (
                <tr key={l.lead_id}>
                  <td className="px-5 py-3.5"><Link to={leadUrl(l.lead_id)} className="block font-extrabold text-slate-900 hover:text-orange-700">{l.pharmacy_name}</Link><span className="text-xs text-slate-500">{l.name} · {l.mobile || l.email}</span></td>
                  <td className="px-4 py-3.5"><b className="tabular-nums text-slate-900">{l.revenue_paise ? money(l.revenue_paise) : "Not entered"}</b><span className="block text-xs text-slate-500">{l.conversion === "MANUAL" ? "Recorded by hand" : `${l.payments} payment${l.payments === 1 ? "" : "s"}`}</span></td>
                  <td className="px-4 py-3.5 text-slate-700">{fmtDate(l.converted_at)}</td>
                  <td className="px-4 py-3.5"><Tag tone={l.status_tone}>{l.status === "PAID" ? "Running" : "Ended"}</Tag>{l.plan?.ends_at && <span className="mt-1 block text-xs text-slate-500">{l.status === "PAID" ? "Until" : "On"} {fmtDate(l.plan.ends_at)}</span>}</td>
                  <td className="px-4 py-3.5 text-slate-700">{1 + l.users.length} user{l.users.length ? "s" : ""}, {1 + l.linked_pharmacies.length} pharmac{l.linked_pharmacies.length ? "ies" : "y"}</td>
                  <td className="px-5 py-3.5 text-right"><Link to={leadUrl(l.lead_id)} className={btnLight}>Open</Link></td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        )}
      </div>
    </div>
  );
}
