// One lead: who they are, what they paid, and everything the team did.
import React, { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AlarmClock, ArrowLeft, Building2, ExternalLink, Loader2, Mail, MessageCircle, Phone, PhoneCall, Trash2, Trophy, UserRound } from "lucide-react";
import { toast } from "sonner";
import { AdminAPI, apiError } from "../api";
import { useApi } from "../hooks/useApi";
import { useAdmin } from "../layout/AdminContext";
import BottomDrawer from "../components/BottomDrawer";
import { PageError, PageLoader } from "../components/PageState";
import { useCrm } from "./CrmLayout";
import { LeadTags, WhatsAppSheet, planLine } from "./LeadCard";
import { StagePicker, tellLead, useContactFlow } from "./ContactFlow";
import { EventRow } from "./events";
import { PaymentRows } from "./PaymentsPage";
import { CHANNEL, Card, Chips, OUTCOME, Tag, WeekDots, ago, btn, btnLight, btnPrimary, dueLabel, fmtDate, fmtDateTime, fmtTime, input, istDay, label, money, phoneDigits, weekLabel } from "./ui";

/** Runs a change and gives back true when it worked */
export async function save(fn, ok, fail) {
  try {
    const r = await fn();
    tellLead(r.data?.lead);
    if (ok) toast.success(ok);
    return true;
  } catch (err) {
    toast.error(apiError(err, fail));
    return false;
  }
}

function StageSheet({ lead, settings, onClose }) {
  const [stage, setStage] = useState(lead.stage.id);
  const [custom, setCustom] = useState(null);
  const [busy, setBusy] = useState(false);
  const ready = stage || custom?.label?.trim().length >= 2;
  const submit = async () => {
    setBusy(true);
    const ok = await save(() => AdminAPI.crmSetStage(lead.lead_id, custom ? { new_stage: { label: custom.label.trim(), follow_up: custom.follow_up !== false } } : { stage }), "Lead type saved", "Couldn't save the type");
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <BottomDrawer isOpen onClose={onClose} title="Lead type" subtitle={lead.name} maxWidth="max-w-lg" footer={<button type="button" className={`${btnPrimary} w-full`} disabled={!ready || busy} onClick={submit}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Save type</button>}>
      <StagePicker stages={settings.stages} value={stage} custom={custom} onPick={setStage} onCustom={setCustom} />
    </BottomDrawer>
  );
}

function ConvertSheet({ lead, current, onClose }) {
  const [f, setF] = useState({ type: current?.type || "PLAN", amount: current?.amount_paise ? String(current.amount_paise / 100) : "", paid_on: istDay(current?.paid_on || new Date()), note: current?.amount_paise ? current.note : "" });
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    const ok = await save(() => AdminAPI.crmConvert(lead.lead_id, { ...f, amount: Number(f.amount), note: f.note.trim() }), "Marked as converted", "Couldn't save the conversion");
    setBusy(false);
    if (ok) onClose();
  };
  const undo = async () => {
    setBusy(true);
    const ok = await save(() => AdminAPI.crmUndoConvert(lead.lead_id), "Conversion removed", "Couldn't remove it");
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <BottomDrawer
      isOpen onClose={onClose} title={current ? "Converted by hand" : "Convert this lead"} subtitle={lead.pharmacy_name} maxWidth="max-w-md"
      footer={
        <div className="flex gap-2">
          {current && <button type="button" className={`${btn} text-rose-600 hover:bg-rose-50`} disabled={busy} onClick={undo}>Undo</button>}
          <button type="button" className={`${btnPrimary} flex-1`} disabled={busy || !(Number(f.amount) > 0) || !f.paid_on} onClick={submit}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} {current ? "Save" : "Mark as converted"}</button>
        </div>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-slate-600">For money received outside the app, such as cash or a bank transfer. Online payments convert a lead by themselves. This doesn't start a plan: grant it from the customer's record.</p>
        <label className="block"><span className={label}>What they paid for</span>
          <select className={input} value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}><option value="PLAN">Subscription</option><option value="ADDON">Add-on</option><option value="CREDITS">AI credits</option><option value="OTHER">Something else</option></select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block"><span className={label}>Amount received (₹)</span><input type="number" inputMode="decimal" min="0" className={input} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></label>
          <label className="block"><span className={label}>Paid on</span><input type="date" max={istDay()} className={input} value={f.paid_on} onChange={(e) => setF({ ...f, paid_on: e.target.value })} /></label>
        </div>
        <label className="block"><span className={label}>Note</span><input className={input} maxLength={500} placeholder="UPI reference, who took it" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
      </div>
    </BottomDrawer>
  );
}

function Notes({ d, canWork, canManage, me }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const add = async () => {
    setBusy(true);
    if (await save(() => AdminAPI.crmAddNote(d.lead.lead_id, text.trim()), "Note added", "Couldn't save the note")) setText("");
    setBusy(false);
  };
  return (
    <div>
      {canWork && (
        <div className="mb-4">
          <textarea aria-label="New note" rows={3} className={`${input} py-2.5 leading-relaxed`} maxLength={5000} placeholder="What they said, what they need, what you promised" value={text} onChange={(e) => setText(e.target.value)} />
          <button type="button" className={`${btnPrimary} mt-2 w-full sm:w-auto`} disabled={busy || !text.trim()} onClick={add}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Add note</button>
        </div>
      )}
      {d.notes.length === 0 ? <p className="py-6 text-center text-sm text-slate-500">No notes yet</p> : (
        <ul className="space-y-3">
          {d.notes.map((n) => (
            <li key={n.id} className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
              <p className="whitespace-pre-line break-words text-sm leading-relaxed text-slate-800">{n.text}</p>
              <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                <span>Note by <b className="text-slate-700">{n.author || "Admin"}</b></span> · {fmtDateTime(n.created_at)}
                {n.outcome && <Tag>{n.outcome}</Tag>}
                {canWork && (canManage || (n.author_id && n.author_id === me?.id)) && (
                  <button type="button" aria-label="Remove note" className="ml-auto rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600" onClick={() => window.confirm("Remove this note?") && save(() => AdminAPI.crmRemoveNote(d.lead.lead_id, n.id), "Note removed", "Couldn't remove it")}><Trash2 className="h-4 w-4" /></button>
                )}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Contacts({ d, canWork, canManage, me }) {
  const target = d.settings.weekly_target;
  if (!d.weeks.length) return <p className="py-6 text-center text-sm text-slate-500">Never contacted. Press Contact to make the first call.</p>;
  return (
    <div className="space-y-5">
      {d.weeks.map((w) => (
        <section key={w.week}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-extrabold text-slate-900">{w.week === d.this_week ? "This week" : weekLabel(w.week)}</h4>
            <WeekDots week={{ ...w, target }} />
          </div>
          <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200">
            {w.contacts.map((c) => (
              <li key={c.id} className="p-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Tag tone={OUTCOME[c.outcome].tone}>{OUTCOME[c.outcome].label}</Tag>
                  {c.stage && <Tag title="Type set on this call">{c.stage.label}</Tag>}
                  {c.whatsapp_sent_at && <Tag tone="emerald"><MessageCircle className="h-3 w-3" /> WhatsApp sent</Tag>}
                  {canWork && (canManage || c.by?.id === me?.id) && (
                    <button type="button" aria-label="Remove contact" title="Recorded by mistake" className="ml-auto rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600" onClick={() => window.confirm("Remove this contact? It will no longer count.") && save(() => AdminAPI.crmRemoveContact(c.id), "Contact removed", "Couldn't remove it")}><Trash2 className="h-4 w-4" /></button>
                  )}
                </div>
                {c.note && <p className="mt-2 whitespace-pre-line break-words text-sm text-slate-800">{c.note}</p>}
                <p className="mt-1.5 text-xs text-slate-500">{CHANNEL[c.channel]} by <b className="text-slate-700">{c.by?.name}</b> · {fmtDateTime(c.started_at)}{c.rang_at ? ` · rang at ${fmtTime(c.rang_at)}` : ""}</p>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

const Row = ({ name, children }) => (
  <div className="flex items-start justify-between gap-4 py-2 text-sm"><dt className="shrink-0 text-slate-500">{name}</dt><dd className="min-w-0 break-words text-right font-semibold text-slate-800">{children}</dd></div>
);

export default function LeadPage() {
  const { leadId } = useParams();
  const navigate = useNavigate();
  const { openUser, openPharmacy } = useAdmin();
  const { canWork, canManage, me } = useCrm();
  const flow = useContactFlow();
  const { data: d, error, reload } = useApi(() => AdminAPI.crmLead(leadId), [leadId]);
  const [tab, setTab] = useState("contacts");
  const [sheet, setSheet] = useState(null);
  const [next, setNext] = useState("");

  useEffect(() => {
    const on = (e) => (e.detail.lead_id === leadId || e.detail.lead_id === d?.lead.lead_id) && reload();
    window.addEventListener("crm:lead", on);
    return () => window.removeEventListener("crm:lead", on);
  }, [leadId, d?.lead.lead_id, reload]);

  if (!d) return error ? <PageError error={error} onRetry={reload} /> : <PageLoader />;
  const l = d.lead;
  const busy = d.open_contacts.find((c) => c.by?.id !== me?.id && Date.now() - new Date(c.started_at) < 18e5);
  const due = l.next_follow_up_at && istDay(l.next_follow_up_at) <= istDay();
  const followUp = (at) => save(() => AdminAPI.crmFollowUp(l.lead_id, at), at ? "Follow-up planned" : "Follow-up cleared", "Couldn't save the follow-up");

  return (
    <div className="space-y-4">
      <button type="button" onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate("/crm/leads"))} className="inline-flex min-h-[2.5rem] items-center gap-1.5 text-sm font-bold text-slate-600 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /> Back</button>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <h2 className="break-words text-2xl font-extrabold tracking-tight text-slate-900">{l.name}</h2>
            <p className="mt-0.5 flex items-center gap-1.5 text-sm text-slate-600"><Building2 className="h-4 w-4 shrink-0 text-slate-400" /> {l.pharmacy_name}{l.location ? `, ${l.location}` : ""}</p>
            <div className="mt-3 flex flex-wrap gap-1.5"><LeadTags lead={l} />{l.assigned_to && <Tag><UserRound className="h-3 w-3" /> {l.assigned_to.name}</Tag>}</div>
            <p className="mt-2 text-xs text-slate-500">
              {planLine(l)}
              {l.stage.by && !l.converted && <> · type set by <b className="text-slate-700">{l.stage.by.name}</b>, {ago(l.stage.at)}</>}
              {(() => { const s = d.settings.stages.find((x) => x.id === l.stage.id); return s?.created_by && !l.converted ? <> · "{s.label}" was made by <b className="text-slate-700">{s.created_by.name}</b></> : null; })()}
            </p>
          </div>
          <div className="lg:text-right">
            <p className="mb-1.5 text-xs font-semibold text-slate-500">{l.converted ? "Contacts this week" : l.week.in_list ? (l.week.left ? `${l.week.left} call${l.week.left === 1 ? "" : "s"} left this week` : "Fully contacted this week") : "Not on the call list"}</p>
            <WeekDots week={l.week} size="lg" />
          </div>
        </div>
        {busy && <p className="mt-4 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm font-semibold text-amber-900">{busy.by.name} is contacting them now (started {ago(busy.started_at)}).</p>}
        <div className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          {canWork && <button type="button" onClick={() => flow.start(l)} className={`${btnPrimary} col-span-2`}><PhoneCall className="h-4 w-4" /> Contact</button>}
          {canWork && phoneDigits(l.mobile) && <button type="button" onClick={() => setSheet("wa")} className={`${btnLight} text-emerald-700`}><MessageCircle className="h-4 w-4" /> WhatsApp</button>}
          {canWork && !l.converted && <button type="button" onClick={() => setSheet("stage")} className={btnLight}>Change type</button>}
          {canManage && l.type === "ACCOUNT" && (!l.converted || d.manual_conversion) && <button type="button" onClick={() => setSheet("convert")} className={btnLight}><Trophy className="h-4 w-4 text-amber-500" /> {d.manual_conversion ? "Edit conversion" : "Convert"}</button>}
          <button type="button" onClick={() => openUser(l.type === "ACCOUNT" ? l.lead_id : `pending:${l.lead_id}`)} className={btnLight}><ExternalLink className="h-4 w-4" /> {l.type === "ACCOUNT" ? "Plan & access" : "Sign-up"}</button>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-[1.7fr_1fr] lg:items-start">
        <Card>
          <div className="mb-4">
            <Chips label="Show" value={tab} onChange={setTab} items={[{ id: "contacts", label: "Contacts", count: d.weeks.reduce((s, w) => s + w.done, 0) }, { id: "notes", label: "Notes", count: d.notes.length }, { id: "payments", label: "Payments", count: d.payments.filter((p) => p.counts).length + (d.manual_conversion ? 1 : 0) }, { id: "history", label: "Full history", count: d.events.length }]} />
          </div>
          {tab === "contacts" && <Contacts d={d} canWork={canWork} canManage={canManage} me={me} />}
          {tab === "notes" && <Notes d={d} canWork={canWork} canManage={canManage} me={me} />}
          {tab === "payments" && (
            <div>
              {d.manual_conversion && (
                <div className={`mb-3 rounded-xl border p-3.5 text-sm ${d.manual_conversion.amount_paise ? "border-emerald-200 bg-emerald-50" : "border-amber-300 bg-amber-50"}`}>
                  <p className="font-extrabold text-slate-900">{d.manual_conversion.amount_paise ? money(d.manual_conversion.amount_paise) : "Amount not entered"} <span className="font-semibold text-slate-600">received outside the app, {fmtDate(d.manual_conversion.paid_on)}</span></p>
                  {d.manual_conversion.note && <p className="mt-1 text-slate-700">{d.manual_conversion.note}</p>}
                  <p className="mt-1 text-xs text-slate-500">Converted by <b>{d.manual_conversion.by?.name}</b>, {fmtDateTime(d.manual_conversion.at)}</p>
                </div>
              )}
              <PaymentRows rows={d.payments} empty={d.manual_conversion ? "No online payments" : "They haven't paid anything"} />
            </div>
          )}
          {tab === "history" && (d.events.length ? <ul className="divide-y divide-slate-100">{d.events.map((e) => <EventRow key={e.id} e={e} />)}</ul> : <p className="py-6 text-center text-sm text-slate-500">Nothing has been done yet</p>)}
        </Card>

        <div className="space-y-4">
          <Card title="Next call">
            <p className={`flex items-center gap-2 text-sm font-bold ${due ? "text-rose-600" : "text-slate-800"}`}><AlarmClock className="h-4 w-4" /> {l.next_follow_up_at ? dueLabel(l.next_follow_up_at) : "Not planned"}</p>
            {canWork && (
              <div className="mt-3 flex flex-wrap gap-2">
                <input aria-label="Plan the next call" type="datetime-local" className={`${input} flex-1 basis-44`} value={next} onChange={(e) => setNext(e.target.value)} />
                {next ? (
                  <button type="button" className={btnPrimary} onClick={async () => (await followUp(new Date(next).toISOString())) && setNext("")}>Plan</button>
                ) : (
                  l.next_follow_up_at && <button type="button" className={btnLight} onClick={() => followUp(null)}>Clear</button>
                )}
              </div>
            )}
            <div className="mt-4">
              <span className={label}>Assigned to</span>
              <select aria-label="Assigned to" className={input} disabled={!canWork} value={l.assigned_to?.id || ""} onChange={(e) => save(() => AdminAPI.crmAssign(l.lead_id, e.target.value || null), "Assignment saved", "Couldn't assign")}>
                <option value="">Nobody</option>
                {d.team.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                {l.assigned_to && !d.team.some((t) => t.id === l.assigned_to.id) && <option value={l.assigned_to.id}>{l.assigned_to.name}</option>}
              </select>
            </div>
          </Card>

          <Card title="Details">
            <dl className="-my-2 divide-y divide-slate-100">
              <Row name="Mobile">{l.mobile ? <a className="inline-flex items-center gap-1 text-orange-700" href={`tel:${l.mobile}`}><Phone className="h-3.5 w-3.5" /> {l.mobile}</a> : "—"}</Row>
              <Row name="Email">{l.email ? <a className="inline-flex items-center gap-1 break-all text-orange-700" href={`mailto:${l.email}`}><Mail className="h-3.5 w-3.5 shrink-0" /> {l.email}</a> : "—"}</Row>
              <Row name="Signed up">{fmtDate(l.created_at)}</Row>
              {l.type === "ACCOUNT" && <Row name="Last sign-in">{ago(l.last_login_at)}</Row>}
              {l.converted && <Row name="First paid">{fmtDate(l.converted_at)}</Row>}
              {l.converted && <Row name="Total paid">{money(l.revenue_paise)}</Row>}
              {l.plan && <Row name="Plan">{l.plan.name || l.plan.code}, {l.plan.status === "EXPIRED" ? "ended" : "until"} {fmtDate(l.plan.ends_at)}</Row>}
            </dl>
          </Card>

          {d.usage && (
            <Card title="How much they use it" hint={d.usage.last_active_at ? `Last active ${ago(d.usage.last_active_at)}` : "Nothing done in the app yet"}>
              <dl className="grid grid-cols-3 gap-2 text-center">
                {[["Bills", "bills"], ["Purchases", "purchases"], ["Stock items", "inventory"], ["Products", "products"], ["Customers", "customers"], ["Suppliers", "suppliers"]].map(([t, k]) => (
                  <div key={k} className="rounded-xl bg-slate-50 px-1 py-2.5"><dd className="text-lg font-extrabold tabular-nums text-slate-900">{d.usage.counts[k] || 0}</dd><dt className="text-[11px] text-slate-500">{t}</dt></div>
                ))}
              </dl>
            </Card>
          )}

          {l.type === "ACCOUNT" && (
            <Card title={`Extra users (${l.users.length})`} hint="Logins they created. They aren't leads themselves.">
              {l.users.length === 0 ? <p className="text-sm text-slate-500">Only the owner</p> : (
                <ul className="-my-2 divide-y divide-slate-100">
                  {l.users.map((u) => <li key={u.id}><button type="button" onClick={() => openUser(u.id)} className="w-full py-2.5 text-left"><span className="block truncate text-sm font-bold text-slate-900">{u.name} <span className="font-medium text-slate-400">{u.role}{u.disabled ? ", disabled" : ""}</span></span><span className="block truncate text-xs text-slate-500">{u.email}{u.mobile ? ` · ${u.mobile}` : ""}</span></button></li>)}
                </ul>
              )}
            </Card>
          )}
          {l.linked_pharmacies.length > 0 && (
            <Card title={`Linked pharmacies (${l.linked_pharmacies.length})`}>
              <ul className="-my-2 divide-y divide-slate-100">
                {l.linked_pharmacies.map((p) => <li key={p.id}><button type="button" onClick={() => openPharmacy(p.id)} className="w-full py-2.5 text-left"><span className="block truncate text-sm font-bold text-slate-900">{p.name}</span><span className="block truncate text-xs text-slate-500">{p.location || "No address"}</span></button></li>)}
              </ul>
            </Card>
          )}
        </div>
      </div>

      {sheet === "wa" && <WhatsAppSheet lead={l} onClose={() => { setSheet(null); reload(); }} />}
      {sheet === "stage" && <StageSheet lead={l} settings={d.settings} onClose={() => setSheet(null)} />}
      {sheet === "convert" && <ConvertSheet lead={l} current={d.manual_conversion} onClose={() => setSheet(null)} />}
    </div>
  );
}
