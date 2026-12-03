// Every recorded payment and whether it counts as a sale. A payment that was a
// test or access given away is marked "granted" here, and stops counting in
// every number of the panel; it can be put back the same way.
import React, { useState } from "react";
import { Link } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { AdminAPI, apiError } from "../api";
import { useApi } from "../hooks/useApi";
import BottomDrawer from "../components/BottomDrawer";
import { PageError, PageLoader } from "../components/PageState";
import { useCrm } from "./CrmLayout";
import { leadUrl } from "./LeadCard";
import { tellLead } from "./ContactFlow";
import { Chips, Stat, Tag, btnLight, btnPrimary, fmtDate, fmtTime, input, label, money } from "./ui";

function SaleSheet({ p, onClose, onSaved }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const counts = !p.counts;
  const submit = async () => {
    setBusy(true);
    try {
      const { data } = await AdminAPI.crmCountSale(p.order_id, { counts, reason: reason.trim() });
      tellLead(data.lead);
      toast.success(counts ? "Counted as a sale" : "Counted as granted, not a sale");
      onSaved?.();
      onClose();
    } catch (err) {
      toast.error(apiError(err, "Couldn't save"));
      setBusy(false);
    }
  };
  return (
    <BottomDrawer isOpen onClose={onClose} title={counts ? "Count as a sale?" : "Count as granted?"} subtitle={`${money(p.amount_paise)} · ${p.pharmacy_name || p.name || ""}`} maxWidth="max-w-md" footer={<button type="button" className={`${btnPrimary} w-full`} disabled={busy} onClick={submit}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} {counts ? "Count as a sale" : "Count as granted"}</button>}>
      <p className="text-sm text-slate-600">{counts ? "It will be added to the revenue, and the customer shows as converted." : "It comes out of the revenue, and the customer goes back to the leads unless they paid something else. Their plan isn't touched."}</p>
      {!counts && <label className="mt-4 block"><span className={label}>Reason (optional)</span><input className={input} maxLength={300} placeholder="Test payment, given free" value={reason} onChange={(e) => setReason(e.target.value)} /></label>}
    </BottomDrawer>
  );
}

export function PaymentRows({ rows, withLead, onSaved, empty = "No payments" }) {
  const { canManage } = useCrm();
  const [ask, setAsk] = useState(null);
  if (!rows.length) return <p className="py-8 text-center text-sm text-slate-500">{empty}</p>;
  return (
    <>
      <ul className="divide-y divide-slate-100">
        {rows.map((p) => {
          const [tone, text] = p.counts ? (p.kind === "MANUAL" ? ["violet", "Recorded by hand"] : ["emerald", "Sale"]) : p.not_a_sale ? ["blue", "Granted, not a sale"] : p.status === "PAID" ? ["blue", "Free checkout"] : ["zinc", "Not completed"];
          return (
            <li key={p.order_id || `m:${p.lead_id}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3.5">
              <div className="min-w-0 flex-1 basis-56">
                {withLead && (p.lead_id ? <Link to={leadUrl(p.lead_id)} className="block truncate text-sm font-extrabold text-slate-900 hover:text-orange-700">{p.pharmacy_name}</Link> : <span className="block text-sm font-extrabold text-slate-500">Deleted account</span>)}
                <p className="text-sm text-slate-700">{p.what}{p.promo_code ? <span className="text-slate-500"> with code {p.promo_code}</span> : null}</p>
                <p className="text-xs text-slate-500">{fmtDate(p.at)}, {fmtTime(p.at)}</p>
                {p.not_a_sale && <p className="mt-0.5 text-xs text-slate-500">Marked by <b>{p.not_a_sale.by?.name}</b>, {fmtDate(p.not_a_sale.at)}{p.not_a_sale.reason ? `: ${p.not_a_sale.reason}` : ""}</p>}
                {p.manual && <p className="mt-0.5 text-xs text-slate-500">By <b>{p.manual.by?.name}</b>{p.manual.note ? `: ${p.manual.note}` : ""}</p>}
              </div>
              <div className="flex flex-1 items-center justify-between gap-3 sm:flex-none">
                <div className="sm:text-right"><p className={`text-base font-extrabold tabular-nums ${p.counts ? "text-slate-900" : "text-slate-400"}`}>{money(p.amount_paise)}</p><Tag tone={tone}>{text}</Tag></div>
                {canManage && p.recorded && p.order_id && <button type="button" className={btnLight} onClick={() => setAsk(p)}>{p.counts ? "Count as granted" : "Count as a sale"}</button>}
              </div>
            </li>
          );
        })}
      </ul>
      {ask && <SaleSheet p={ask} onClose={() => setAsk(null)} onSaved={onSaved} />}
    </>
  );
}

export default function PaymentsPage() {
  const { data, error, reload } = useApi(() => AdminAPI.crmPayments(), []);
  const [view, setView] = useState("SALES");
  if (!data) return error ? <PageError error={error} onRetry={reload} /> : <PageLoader />;
  const rows = data.payments.filter((p) => view === "ALL" || p.counts === (view === "SALES"));
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
        <Stat label="Counted as sales" tone="emerald" value={money(data.totals.sales_paise)} sub={`${data.totals.sales} payment${data.totals.sales === 1 ? "" : "s"}`} />
        <Stat label="Granted" tone="blue" value={data.totals.not_counted} sub={data.totals.not_counted_paise ? `${money(data.totals.not_counted_paise)} recorded, not counted` : "Free checkouts"} />
      </div>
      <Chips label="Show" value={view} onChange={setView} items={[{ id: "SALES", label: "Sales", count: data.totals.sales }, { id: "GRANTED", label: "Granted", count: data.totals.not_counted }, { id: "ALL", label: "All", count: data.payments.length }]} />
      <div className="rounded-2xl border border-slate-200 bg-white px-4 sm:px-5"><PaymentRows rows={rows} withLead onSaved={reload} empty="No payments here" /></div>
    </div>
  );
}
