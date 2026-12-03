// Contacting a lead, from any page: Contact opens a checkpoint on the server and
// this sheet. The admin calls, comes back, and says how it went. If they close
// the sheet, reload or the phone switches apps, a bar at the bottom keeps the
// contact waiting until it is finished or cancelled.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronUp, Loader2, MessageCircle, Phone, PhoneMissed, PhoneOff, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AdminAPI, apiError } from "../api";
import { useAuth } from "../context/AuthContext";
import { useAdmin } from "../layout/AdminContext";
import BottomDrawer from "../components/BottomDrawer";
import { TONES, DOT, ago, btn, btnGreen, btnLight, btnPrimary, fillTemplate, fmtDateTime, input, label, phoneDigits, waLink } from "./ui";

const Ctx = createContext(null);
export const useContactFlow = () => useContext(Ctx);

// Screens showing this lead update themselves
export const tellLead = (lead) => lead && window.dispatchEvent(new CustomEvent("crm:lead", { detail: lead }));
export const canWorkLeads = (user) => ["SUPERADMIN", "ADMIN", "OPERATOR"].includes(user?.role);
export const canManageCrm = (user) => ["SUPERADMIN", "ADMIN"].includes(user?.role);

// datetime-local works in the device's own time
const toLocal = (d) => {
  const x = new Date(d);
  return new Date(x.getTime() - x.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
};
const inDays = (n, hour = 11) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  d.setHours(hour, 0, 0, 0);
  return toLocal(d);
};

/** Lead type buttons, with one to add a new type on the spot */
export function StagePicker({ stages, value, custom, onPick, onCustom }) {
  const [naming, setNaming] = useState(!!custom);
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {stages.filter((s) => !s.archived && s.id !== "NEW").map((s) => {
          const on = value === s.id && !naming;
          return (
            <button
              key={s.id}
              type="button"
              aria-pressed={on}
              onClick={() => {
                setNaming(false);
                onCustom(null);
                onPick(s.id);
              }}
              title={s.created_by ? `Made by ${s.created_by.name}` : undefined}
              className={`inline-flex min-h-[2.75rem] items-center gap-2 rounded-xl border px-3.5 text-sm font-bold ${on ? `${TONES[s.tone]} ring-2 ring-slate-900 ring-offset-1` : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"}`}
            >
              <span className={`h-2 w-2 rounded-full ${DOT[s.tone]}`} /> {s.label}
            </button>
          );
        })}
        <button
          type="button"
          aria-pressed={naming}
          onClick={() => {
            setNaming(true);
            onPick(null);
          }}
          className={`inline-flex min-h-[2.75rem] items-center gap-1.5 rounded-xl border border-dashed px-3.5 text-sm font-bold ${naming ? "border-slate-900 text-slate-900" : "border-slate-300 text-slate-500 hover:border-slate-400"}`}
        >
          <Plus className="h-4 w-4" /> Custom
        </button>
      </div>
      {naming && (
        <div className="mt-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <input autoFocus className={input} maxLength={40} placeholder="Name this type, e.g. Wants a discount" value={custom?.label || ""} onChange={(e) => onCustom({ follow_up: true, ...custom, label: e.target.value })} />
          <label className="mt-2.5 flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" className="h-4 w-4 accent-orange-600" checked={custom?.follow_up !== false} onChange={(e) => onCustom({ label: "", ...custom, follow_up: e.target.checked })} />
            Keep calling leads of this type every week
          </label>
        </div>
      )}
    </div>
  );
}

/** Pick or edit a WhatsApp message and open it in one tap */
export function WhatsAppBox({ lead, templates, when = "ANY", contactId = null, onSent }) {
  const { user } = useAuth();
  const list = useMemo(() => [...templates].sort((a, b) => (b.when === when) - (a.when === when)), [templates, when]);
  const [tpl, setTpl] = useState(list[0]);
  const [text, setText] = useState(() => (list[0] ? fillTemplate(list[0].text, { lead, admin: user?.name }) : ""));
  const ok = !!phoneDigits(lead.mobile) && text.trim();
  const send = () => {
    // Opened by the link itself (no popup blocker); then written down
    AdminAPI.crmWhatsApp(lead.lead_id, { text: text.trim(), template: tpl?.id, contact_id: contactId })
      .then(() => onSent?.())
      .catch((err) => toast.error(apiError(err, "WhatsApp opened, but it couldn't be noted on the lead")));
  };
  if (!phoneDigits(lead.mobile)) return <p className="text-sm text-slate-500">No mobile number to send a WhatsApp message to.</p>;
  return (
    <div className="space-y-2.5">
      {list.length > 1 && (
        <select
          aria-label="Message"
          className={input}
          value={tpl?.id}
          onChange={(e) => {
            const t = list.find((x) => x.id === e.target.value);
            setTpl(t);
            setText(fillTemplate(t.text, { lead, admin: user?.name }));
          }}
        >
          {list.map((t) => (
            <option key={t.id} value={t.id}>{t.label}</option>
          ))}
        </select>
      )}
      <textarea aria-label="WhatsApp message" rows={6} className={`${input} py-2.5 leading-relaxed`} value={text} onChange={(e) => setText(e.target.value)} />
      <a href={ok ? waLink(lead.mobile, text.trim()) : undefined} target="_blank" rel="noreferrer" onClick={send} className={`${btnGreen} w-full ${ok ? "" : "pointer-events-none opacity-50"}`} data-testid="whatsapp-send">
        <MessageCircle className="h-4 w-4" /> Send on WhatsApp
      </a>
    </div>
  );
}

const OUTCOMES = [
  ["ANSWERED", "Answered", Check, "border-emerald-600 bg-emerald-50 text-emerald-800"],
  ["NO_ANSWER", "Didn't answer", PhoneMissed, "border-amber-500 bg-amber-50 text-amber-900"],
  ["NOT_CONNECTED", "Didn't connect", PhoneOff, "border-orange-500 bg-orange-50 text-orange-900"],
];

function FinishSheet({ contact, lead, settings, onHide, onDone, onCancel }) {
  const [outcome, setOutcome] = useState(null);
  const [stage, setStage] = useState(lead.stage && lead.stage.id !== "NEW" ? lead.stage.id : null);
  const [custom, setCustom] = useState(null);
  const [note, setNote] = useState("");
  const [rang, setRang] = useState(() => toLocal(contact?.started_at || new Date()));
  const [next, setNext] = useState("");
  const [sent, setSent] = useState(!!contact?.whatsapp_sent_at);
  const [busy, setBusy] = useState(false);
  const answered = outcome === "ANSWERED";
  const typed = stage || custom?.label?.trim().length >= 2;
  const ready = contact && outcome && (!answered || typed) && (answered || rang);
  const week = lead.week;

  const save = async () => {
    setBusy(true);
    try {
      const { data } = await AdminAPI.crmFinishContact(contact.id, {
        outcome,
        rang_at: answered ? null : new Date(rang).toISOString(),
        stage: custom ? null : stage,
        new_stage: custom?.label?.trim() ? { label: custom.label.trim(), follow_up: custom.follow_up !== false } : null,
        note: note.trim() || null,
        next_follow_up_at: next ? new Date(next).toISOString() : null,
      });
      const w = data.lead?.week;
      toast.success(w ? (w.done >= w.target ? `Fully contacted this week: ${w.done} of ${w.target}` : `Contact ${w.done} of ${w.target} this week. ${w.left} left`) : "Contact saved");
      onDone(data.lead);
    } catch (err) {
      toast.error(apiError(err, "Couldn't save. Your answers are still here, try again."));
      setBusy(false);
    }
  };

  return (
    <BottomDrawer
      isOpen
      onClose={onHide}
      title={lead.name}
      subtitle={[lead.pharmacy_name, week && `${week.done} of ${week.target} contacts this week`].filter(Boolean).join(" · ")}
      maxWidth="max-w-lg"
      footer={
        <div className="flex items-center gap-2">
          <button type="button" className={`${btn} px-3 text-slate-500 hover:bg-rose-50 hover:text-rose-600`} onClick={onCancel} disabled={busy || !contact} title="Pressed by mistake: remove this contact">
            <Trash2 className="h-4 w-4" /> Cancel
          </button>
          <button type="button" className={`${btnPrimary} min-h-[2.75rem] flex-1`} disabled={!ready || busy} onClick={save} data-testid="finish-contact">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Finish contact
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        {lead.mobile ? (
          <a href={`tel:${lead.mobile}`} className="flex items-center justify-between gap-3 rounded-2xl bg-slate-900 px-4 py-3.5 text-white">
            <span className="min-w-0">
              <span className="block text-xs text-slate-300">{contact ? `Started ${ago(contact.started_at)}` : "Starting…"}</span>
              <span className="block truncate text-xl font-extrabold tabular-nums tracking-tight">{lead.mobile}</span>
            </span>
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2.5 text-sm font-bold"><Phone className="h-4 w-4" /> Call</span>
          </a>
        ) : (
          <p className="rounded-xl bg-amber-50 px-3.5 py-3 text-sm text-amber-900">No mobile number saved. Email: {lead.email || "none"}</p>
        )}

        <div>
          <p className={label}>After the call: how did it go?</p>
          <div className="grid grid-cols-3 gap-2">
            {OUTCOMES.map(([id, text, Icon, on]) => (
              <button key={id} type="button" aria-pressed={outcome === id} onClick={() => setOutcome(id)} data-testid={`outcome-${id}`} className={`flex min-h-[4.25rem] flex-col items-center justify-center gap-1.5 rounded-xl border-2 px-1 text-xs font-bold ${outcome === id ? on : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"}`}>
                <Icon className="h-5 w-5" /> {text}
              </button>
            ))}
          </div>
        </div>

        {outcome && !answered && (
          <>
            <label className="block">
              <span className={label}>When did you ring?</span>
              <input type="datetime-local" className={input} value={rang} max={toLocal(Date.now() + 6e4)} onChange={(e) => setRang(e.target.value)} />
            </label>
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3.5">
              <p className="mb-2.5 text-sm font-bold text-slate-900">{sent ? "WhatsApp message opened" : "Leave them a WhatsApp message"}</p>
              <WhatsAppBox lead={lead} templates={settings.templates} when="MISSED" contactId={contact?.id} onSent={() => setSent(true)} />
            </div>
          </>
        )}

        {outcome && (
          <>
            <div>
              <p className={label}>Lead type {!answered && <span className="font-medium text-slate-400">(optional)</span>}</p>
              <StagePicker stages={settings.stages} value={stage} custom={custom} onPick={setStage} onCustom={setCustom} />
            </div>
            <label className="block">
              <span className={label}>Notes {answered ? "" : <span className="font-medium text-slate-400">(optional)</span>}</span>
              <textarea rows={answered ? 5 : 2} className={`${input} py-2.5 leading-relaxed`} maxLength={5000} placeholder={answered ? "What they said, what they need, price talked about, questions…" : "Anything to remember"} value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
            <div>
              <p className={label}>Call again <span className="font-medium text-slate-400">(optional)</span></p>
              <div className="mb-2 flex flex-wrap gap-2">
                {[["Tomorrow", 1], ["In 2 days", 2], ["Next week", 7]].map(([t, n]) => (
                  <button key={n} type="button" onClick={() => setNext(next === inDays(n) ? "" : inDays(n))} className={`min-h-[2.25rem] rounded-full border px-3.5 text-xs font-bold ${next === inDays(n) ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 text-slate-600"}`}>{t}</button>
                ))}
              </div>
              <input aria-label="Call again at" type="datetime-local" className={input} value={next} onChange={(e) => setNext(e.target.value)} />
            </div>
          </>
        )}
      </div>
    </BottomDrawer>
  );
}

export function ContactProvider({ children }) {
  const { user } = useAuth();
  const { env } = useAdmin();
  const [open, setOpen] = useState([]); // contacts waiting to be finished
  const [active, setActive] = useState(null); // { lead, contact | null }
  const [settings, setSettings] = useState(null);
  const [busyBy, setBusyBy] = useState(null); // { lead, name }
  const starting = useRef(false);
  const works = canWorkLeads(user);

  const loadSettings = useCallback(() => AdminAPI.crmSettings().then((r) => setSettings(r.data)), []);
  useEffect(() => {
    setActive(null);
    setOpen([]);
    setSettings(null);
    if (!works) return undefined;
    let live = true;
    AdminAPI.crmOpenContacts().then((r) => live && setOpen(r.data.contacts)).catch(() => {});
    return () => {
      live = false;
    };
  }, [env, works]);

  const start = useCallback(
    async (lead, { force = false, dial = true } = {}) => {
      if (starting.current) return;
      starting.current = true;
      setBusyBy(null);
      setActive({ lead, contact: null });
      const request = AdminAPI.crmStartContact(lead.lead_id, { channel: "CALL", force });
      // On a phone, Contact dials straight away; the sheet is there on return
      if (dial && !force && lead.mobile && window.matchMedia?.("(pointer: coarse)").matches) window.location.href = `tel:${lead.mobile}`;
      try {
        const [{ data }] = await Promise.all([request, loadSettings()]);
        setActive({ lead: data.lead || lead, contact: data.contact });
        setOpen((o) => [data.contact, ...o.filter((c) => c.id !== data.contact.id)]);
      } catch (err) {
        setActive(null);
        const d = err.response?.data;
        if (d?.code === "IN_PROGRESS") setBusyBy({ lead, name: d.by?.name, at: d.started_at });
        else toast.error(apiError(err, "Couldn't start the contact. Check the connection and try again."));
      } finally {
        starting.current = false;
      }
    },
    [loadSettings]
  );

  const resume = useCallback(
    async (contact) => {
      const fallback = { lead_id: contact.lead_id, name: contact.lead_name || "Lead", pharmacy_name: contact.pharmacy_name, mobile: contact.mobile };
      try {
        const [lead] = await Promise.all([AdminAPI.crmLead(contact.lead_id).then((r) => r.data.lead).catch(() => fallback), loadSettings()]);
        setActive({ lead, contact });
      } catch (err) {
        toast.error(apiError(err, "Couldn't open the contact"));
      }
    },
    [loadSettings]
  );

  const drop = (id) => setOpen((o) => o.filter((c) => c.id !== id));
  const cancel = async () => {
    const { contact } = active;
    try {
      await AdminAPI.crmRemoveContact(contact.id);
      drop(contact.id);
      setActive(null);
      toast.success("Contact cancelled, nothing was counted");
    } catch (err) {
      toast.error(apiError(err, "Couldn't cancel"));
    }
  };

  const value = useMemo(() => ({ start, resume, open, canWork: works }), [start, resume, open, works]);
  const waiting = open.filter((c) => c.id !== active?.contact?.id);
  return (
    <Ctx.Provider value={value}>
      {children}
      {waiting.length > 0 && !active && (
        <div className="fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] z-30 mx-auto max-w-md lg:bottom-5 lg:left-auto lg:right-5 lg:mx-0 lg:w-96">
          <button type="button" onClick={() => resume(waiting[0])} data-testid="resume-contact" className="flex w-full items-center gap-3 rounded-2xl bg-slate-900 px-4 py-3 text-left text-white shadow-xl">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-orange-500"><Phone className="h-4 w-4" /></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-bold">Finish contact: {waiting[0].lead_name}</span>
              <span className="block truncate text-xs text-slate-300">Started {fmtDateTime(waiting[0].started_at)}{waiting.length > 1 ? ` · ${waiting.length - 1} more waiting` : ""}</span>
            </span>
            <ChevronUp className="h-5 w-5 text-slate-400" />
          </button>
        </div>
      )}
      {active && (settings ? (
        <FinishSheet
          key={active.lead.lead_id}
          {...active}
          settings={settings}
          onHide={() => setActive(null)}
          onCancel={cancel}
          onDone={(lead) => {
            drop(active.contact.id);
            setActive(null);
            tellLead(lead);
          }}
        />
      ) : (
        <BottomDrawer isOpen onClose={() => setActive(null)} title={active.lead.name} subtitle={active.lead.pharmacy_name} maxWidth="max-w-lg">
          <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-slate-400" /></div>
        </BottomDrawer>
      ))}
      {busyBy && (
        <BottomDrawer isOpen onClose={() => setBusyBy(null)} title={`${busyBy.name} is contacting them`} subtitle={`${busyBy.lead.name} · started ${ago(busyBy.at)}`} maxWidth="max-w-md">
          <p className="text-sm text-slate-600">If you both call, the customer is called twice. Continue only if you've agreed on it.</p>
          <div className="mt-4 flex gap-2">
            <button type="button" className={`${btnLight} flex-1`} onClick={() => setBusyBy(null)}>Leave it</button>
            <button type="button" className={`${btnPrimary} flex-1`} onClick={() => start(busyBy.lead, { force: true })}>Contact anyway</button>
          </div>
        </BottomDrawer>
      )}
    </Ctx.Provider>
  );
}
