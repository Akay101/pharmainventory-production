import React, { useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AdminAPI, apiError } from "../api";
import { useApi } from "../hooks/useApi";
import { PageError, PageLoader } from "../components/PageState";
import { useCrm } from "./CrmLayout";
import { Card, DOT, btnLight, btnPrimary, fmtDate, fillTemplate, input } from "./ui";

function Types({ s, setS, canManage, canWork }) {
  const [name, setName] = useState("");
  const run = async (fn, ok) => {
    try {
      const { data } = await fn();
      setS((p) => ({ ...p, ...data }));
      toast.success(ok);
      return true;
    } catch (err) {
      toast.error(apiError(err, "Couldn't save"));
      return false;
    }
  };
  return (
    <Card title="Lead types" hint="What a lead is after a call. Types that aren't called leave the weekly list.">
      <ul className="-mt-2 divide-y divide-slate-100">
        {s.stages.map((x) => (
          <li key={x.id} className={`flex flex-wrap items-center gap-x-3 gap-y-2 py-3 ${x.archived ? "opacity-50" : ""}`}>
            <span className={`h-2.5 w-2.5 rounded-full ${DOT[x.tone]}`} />
            <div className="min-w-0 flex-1 basis-40">
              <p className="truncate text-sm font-bold text-slate-900">{x.label} <span className="font-medium tabular-nums text-slate-400">{s.used?.[x.id] || ""}</span></p>
              <p className="text-xs text-slate-500">{x.custom ? `Made by ${x.created_by?.name || "the team"}, ${fmtDate(x.created_at)}` : "Built in"}{x.archived ? ", hidden" : ""}</p>
            </div>
            {x.custom && canManage ? (
              <>
                <select aria-label={`Colour of ${x.label}`} className="min-h-[2.5rem] rounded-xl border border-slate-200 bg-white px-2 text-base sm:text-sm" value={x.tone} onChange={(e) => run(() => AdminAPI.crmUpdateStage(x.id, { tone: e.target.value }), "Colour saved")}>{s.tones.map((t) => <option key={t} value={t}>{t[0].toUpperCase() + t.slice(1)}</option>)}</select>
                <label className="flex min-h-[2.5rem] items-center gap-1.5 text-sm text-slate-600"><input type="checkbox" className="h-4 w-4 accent-orange-600" checked={x.follow_up !== false} onChange={(e) => run(() => AdminAPI.crmUpdateStage(x.id, { follow_up: e.target.checked }), "Saved")} /> Call weekly</label>
                <button type="button" className={btnLight} onClick={() => run(() => AdminAPI.crmUpdateStage(x.id, { archived: !x.archived }), x.archived ? "Shown again" : "Hidden. Leads that have it keep it.")}>{x.archived ? "Show" : "Hide"}</button>
              </>
            ) : <span className="text-xs font-semibold text-slate-500">{x.follow_up ? "Called weekly" : "Not called"}</span>}
          </li>
        ))}
      </ul>
      {canWork && (
        <form className="mt-3 flex gap-2" onSubmit={async (e) => { e.preventDefault(); if (await run(() => AdminAPI.crmAddStage({ label: name.trim() }), "Type added")) setName(""); }}>
          <input className={input} maxLength={40} placeholder="New type, e.g. Waiting for partner" value={name} onChange={(e) => setName(e.target.value)} />
          <button type="submit" className={btnPrimary} disabled={name.trim().length < 2}><Plus className="h-4 w-4" /> Add</button>
        </form>
      )}
    </Card>
  );
}

const WHEN = { MISSED: "After a missed call", ANSWERED: "After they answered", ANY: "Any time" };

function Messages({ s, setS, canManage, admin }) {
  const [list, setList] = useState(s.templates);
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(list) !== JSON.stringify(s.templates);
  const set = (i, patch) => setList(list.map((t, j) => (j === i ? { ...t, ...patch } : t)));
  const save = async () => {
    setBusy(true);
    try {
      const { data } = await AdminAPI.crmSaveSettings({ templates: list });
      setS((p) => ({ ...p, ...data }));
      setList(data.templates);
      toast.success("Messages saved");
    } catch (err) {
      toast.error(apiError(err, "Couldn't save the messages"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="WhatsApp messages" hint="{name}, {pharmacy} and {admin} are filled in when you send. You can still edit each message before sending.">
      <div className="space-y-4">
        {list.map((t, i) => (
          <div key={t.id} className="rounded-xl border border-slate-200 p-3.5">
            <div className="flex flex-wrap gap-2">
              <input aria-label="Name" className={`${input} flex-1 basis-40`} disabled={!canManage} maxLength={60} value={t.label} onChange={(e) => set(i, { label: e.target.value })} />
              <select aria-label="When" className={`${input} flex-1 basis-40`} disabled={!canManage} value={t.when} onChange={(e) => set(i, { when: e.target.value })}>{Object.entries(WHEN).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              {canManage && list.length > 1 && <button type="button" aria-label={`Remove ${t.label}`} className={`${btnLight} px-3 hover:text-rose-600`} onClick={() => setList(list.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></button>}
            </div>
            <textarea aria-label="Message" rows={5} className={`${input} mt-2 py-2.5 leading-relaxed`} disabled={!canManage} maxLength={1500} value={t.text} onChange={(e) => set(i, { text: e.target.value })} />
            <p className="mt-2 whitespace-pre-line rounded-xl rounded-tl-sm bg-emerald-50 px-3.5 py-2.5 text-sm text-slate-800">{fillTemplate(t.text, { lead: { name: "Ramesh Gupta", pharmacy_name: "Gupta Medicos" }, admin })}</p>
          </div>
        ))}
        {canManage && (
          <div className="flex flex-wrap justify-between gap-2">
            <button type="button" className={btnLight} disabled={list.length >= 12} onClick={() => setList([...list, { id: `t${Date.now().toString(36)}`, label: "New message", when: "ANY", text: "Hello {name}, this is {admin} from DavaDesk." }])}><Plus className="h-4 w-4" /> Add message</button>
            <button type="button" className={btnPrimary} disabled={!dirty || busy || list.some((t) => !t.label.trim() || !t.text.trim())} onClick={save}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Save messages</button>
          </div>
        )}
      </div>
    </Card>
  );
}

export default function SettingsPage() {
  const { canManage, canWork, me, reload: reloadLeads } = useCrm();
  const { data: s, error, reload, setData } = useApi(() => AdminAPI.crmSettings(), []);
  if (!s) return error ? <PageError error={error} onRetry={reload} /> : <PageLoader />;
  const changed = (fn) => { setData(fn); reloadLeads(); };
  const target = async (n) => {
    try {
      const { data } = await AdminAPI.crmSaveSettings({ weekly_target: n });
      changed((p) => ({ ...p, ...data }));
      toast.success(`Every lead is now contacted ${n}× a week`);
    } catch (err) {
      toast.error(apiError(err, "Couldn't save"));
    }
  };
  return (
    <div className="space-y-4">
      {!canManage && <p className="rounded-xl bg-slate-100 px-4 py-3 text-sm text-slate-600">Admins and superadmins change these settings.</p>}
      <Card title="Contacts per lead, every week" hint="Counted Monday to Sunday, India time. The count starts again each Monday.">
        <div className="flex flex-wrap gap-2">
          {[1, 2, 3, 4, 5, 6, 7].map((n) => <button key={n} type="button" disabled={!canManage} aria-pressed={s.weekly_target === n} onClick={() => target(n)} className={`h-11 w-11 rounded-xl border text-sm font-extrabold disabled:cursor-default ${s.weekly_target === n ? "border-orange-600 bg-orange-600 text-white" : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"}`}>{n}</button>)}
        </div>
      </Card>
      <Types s={s} setS={changed} canManage={canManage} canWork={canWork} />
      <Messages s={s} setS={changed} canManage={canManage} admin={me?.name} />
    </div>
  );
}
