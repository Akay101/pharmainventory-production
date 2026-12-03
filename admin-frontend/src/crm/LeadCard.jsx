// One lead in a list: a card on phones, a row on desktop. Tap it for the full
// record; Contact, call and WhatsApp work right from the list.
import React, { useState } from "react";
import { Link } from "react-router-dom";
import { AlarmClock, Building2, MessageCircle, PhoneCall, ShoppingCart, StickyNote, UserRound, Users } from "lucide-react";
import BottomDrawer from "../components/BottomDrawer";
import { useCrm } from "./CrmLayout";
import { WhatsAppBox, useContactFlow } from "./ContactFlow";
import { StageTag, Tag, WeekDots, ago, btnLight, btnPrimary, dueLabel, fmtDate, istDay, money, OUTCOME, phoneDigits } from "./ui";

export const leadUrl = (id) => `/crm/leads/${encodeURIComponent(id)}`;

/** Signed up, trial, plan end: the one line that matters for this lead's state */
export function planLine(l) {
  if (l.type === "UNFINISHED") return `Started ${ago(l.created_at)}`;
  if (l.converted) return `${money(l.revenue_paise)} paid${l.plan?.ends_at ? ` · plan ${l.status === "PAID" ? "until" : "ended"} ${fmtDate(l.plan.ends_at)}` : ""}`;
  if (l.status === "TRIAL") return l.plan.days_left <= 0 ? "Trial ends today" : `${l.plan.days_left} day${l.plan.days_left === 1 ? "" : "s"} of trial left`;
  if (l.status === "GRANTED") return `Free until ${fmtDate(l.plan.ends_at)}`;
  if (l.plan?.ends_at) return `Ended ${fmtDate(l.plan.ends_at)}`;
  return `Signed up ${ago(l.created_at)}`;
}

export function LeadTags({ lead: l }) {
  return (
    <>
      <Tag tone={l.status_tone}>{l.status_label}</Tag>
      {!l.converted && <StageTag stage={l.stage} />}
      {l.offer_5050 && <Tag tone="orange">50-50 offer</Tag>}
      {l.abandoned_checkout_at && <Tag tone="violet" title={`Started a payment ${ago(l.abandoned_checkout_at)} and didn't finish`}><ShoppingCart className="h-3 w-3" /> Left checkout</Tag>}
    </>
  );
}

export function WhatsAppSheet({ lead, onClose }) {
  const { data } = useCrm();
  return (
    <BottomDrawer isOpen onClose={onClose} title={`WhatsApp ${lead.name}`} subtitle={lead.mobile} maxWidth="max-w-lg">
      <WhatsAppBox lead={lead} templates={data.settings.templates} when={lead.last_contact && lead.last_contact.outcome !== "ANSWERED" ? "MISSED" : "ANY"} onSent={onClose} />
    </BottomDrawer>
  );
}

export default function LeadCard({ lead: l, showWeek = true }) {
  const { canWork } = useCrm();
  const flow = useContactFlow();
  const [wa, setWa] = useState(false);
  const due = l.next_follow_up_at && istDay(l.next_follow_up_at) <= istDay();
  return (
    <li className="relative p-3.5 sm:px-5 lg:grid lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1.15fr)_minmax(0,1fr)_auto] lg:items-center lg:gap-5 lg:py-3.5 lg:hover:bg-slate-50/70" data-testid="lead-card">
      <div className="min-w-0">
        {/* The name's link covers the card; buttons sit above it */}
        <Link to={leadUrl(l.lead_id)} className="block truncate text-[15px] font-extrabold text-slate-900 after:absolute after:inset-0">{l.name}</Link>
        <p className="mt-0.5 flex items-center gap-1.5 text-sm text-slate-600"><Building2 className="h-3.5 w-3.5 shrink-0 text-slate-400" /><span className="truncate">{l.pharmacy_name}</span></p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500">
          <span className="tabular-nums">{l.mobile || l.email || "No contact details"}</span>
          {l.users.length > 0 && <span className="inline-flex items-center gap-1" title="Other users they created"><Users className="h-3 w-3" /> +{l.users.length} user{l.users.length > 1 ? "s" : ""}</span>}
          {l.linked_pharmacies.length > 0 && <span className="inline-flex items-center gap-1" title={l.linked_pharmacies.map((p) => p.name).join(", ")}><Building2 className="h-3 w-3" /> +{l.linked_pharmacies.length} linked</span>}
        </p>
      </div>

      <div className="mt-2.5 min-w-0 lg:mt-0">
        <div className="flex flex-wrap gap-1.5"><LeadTags lead={l} /></div>
        <p className="mt-1.5 text-xs text-slate-500">{planLine(l)}</p>
      </div>

      <div className="mt-2.5 min-w-0 space-y-1 lg:mt-0">
        {showWeek && (l.week.in_list || l.week.done > 0) && <WeekDots week={l.week} />}
        <p className="truncate text-xs text-slate-500">
          {l.last_contact ? `${OUTCOME[l.last_contact.outcome]?.label || "Contacted"} ${ago(l.last_contact.at)}${l.last_contact.by ? ` · ${l.last_contact.by.name}` : ""}` : "Never contacted"}
        </p>
        <p className="flex flex-wrap gap-x-3 text-xs">
          {l.next_follow_up_at && <span className={`inline-flex items-center gap-1 font-semibold ${due ? "text-rose-600" : "text-slate-600"}`}><AlarmClock className="h-3 w-3" /> {dueLabel(l.next_follow_up_at)}</span>}
          {l.assigned_to && <span className="inline-flex items-center gap-1 text-slate-500"><UserRound className="h-3 w-3" /> {l.assigned_to.name}</span>}
          {l.notes_count > 0 && <span className="inline-flex items-center gap-1 text-slate-500" title={l.last_note?.text}><StickyNote className="h-3 w-3" /> {l.notes_count}</span>}
        </p>
      </div>

      <div className="relative z-10 mt-3 flex gap-2 lg:mt-0">
        {canWork && (
          <button type="button" onClick={() => flow.start(l)} className={`${btnPrimary} flex-1 lg:flex-none`} data-testid="contact">
            <PhoneCall className="h-4 w-4" /> Contact
          </button>
        )}
        {canWork && phoneDigits(l.mobile) && (
          <button type="button" onClick={() => setWa(true)} className={`${btnLight} px-3 text-emerald-700`} aria-label={`WhatsApp ${l.name}`} title="WhatsApp">
            <MessageCircle className="h-4 w-4" />
          </button>
        )}
      </div>
      {wa && <WhatsAppSheet lead={l} onClose={() => setWa(false)} />}
    </li>
  );
}

/** A long list, shown a page at a time */
export function LeadList({ leads, showWeek, empty }) {
  const [shown, setShown] = useState(40);
  if (!leads.length) return <div className="rounded-2xl border border-slate-200 bg-white px-5 py-14 text-center text-sm text-slate-500">{empty}</div>;
  return (
    <>
      <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {leads.slice(0, shown).map((l) => <LeadCard key={l.lead_id} lead={l} showWeek={showWeek} />)}
      </ul>
      {leads.length > shown && (
        <button type="button" onClick={() => setShown((n) => n + 40)} className={`${btnLight} mt-3 w-full`}>Show more ({leads.length - shown} left)</button>
      )}
    </>
  );
}
