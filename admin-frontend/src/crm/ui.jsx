// Small pieces every CRM screen uses: tags, the week's three dots, money, dates.
import React from "react";
import { Check, PhoneMissed } from "lucide-react";

export const TONES = {
  slate: "bg-slate-100 text-slate-700 border-slate-200",
  zinc: "bg-zinc-100 text-zinc-600 border-zinc-300",
  rose: "bg-rose-50 text-rose-700 border-rose-200",
  orange: "bg-orange-50 text-orange-700 border-orange-200",
  amber: "bg-amber-50 text-amber-800 border-amber-200",
  emerald: "bg-emerald-50 text-emerald-700 border-emerald-200",
  cyan: "bg-cyan-50 text-cyan-800 border-cyan-200",
  blue: "bg-blue-50 text-blue-700 border-blue-200",
  violet: "bg-violet-50 text-violet-700 border-violet-200",
};
export const DOT = { slate: "bg-slate-400", zinc: "bg-zinc-400", rose: "bg-rose-500", orange: "bg-orange-500", amber: "bg-amber-500", emerald: "bg-emerald-500", cyan: "bg-cyan-500", blue: "bg-blue-500", violet: "bg-violet-500" };

// Chart colours, checked for colour-blind readers; a series keeps its colour everywhere
export const SERIES = { PLAN: "#ea580c", ADDON: "#2563eb", CREDITS: "#0d9488", MANUAL: "#a855f7", answered: "#0d9488", missed: "#ea580c", signups: "#2563eb", converted: "#0d9488" };
export const KIND_LABEL = { PLAN: "Plans", ADDON: "Add-ons", CREDITS: "AI credits", MANUAL: "Recorded by hand" };

export const Tag = ({ tone = "slate", children, title, className = "" }) => (
  <span title={title} className={`inline-flex max-w-full items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-bold leading-4 ${TONES[tone] || TONES.slate} ${className}`}>
    {children}
  </span>
);
export const StageTag = ({ stage }) => (
  <Tag tone={stage.tone} title={stage.by ? `Set by ${stage.by.name}, ${fmtDateTime(stage.at)}` : "Nobody has set a type yet"}>
    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT[stage.tone] || DOT.slate}`} />
    <span className="truncate">{stage.label}</span>
  </Tag>
);

export const btn = "inline-flex items-center justify-center gap-1.5 rounded-xl text-sm font-bold transition-colors disabled:opacity-50 disabled:pointer-events-none min-h-[2.5rem] px-3.5 whitespace-nowrap";
export const btnPrimary = `${btn} bg-orange-600 text-white hover:bg-orange-700`;
export const btnLight = `${btn} border border-slate-200 bg-white text-slate-700 hover:bg-slate-50`;
export const btnGreen = `${btn} bg-emerald-600 text-white hover:bg-emerald-700`;
// 16px text on phones, or iOS zooms into the field
export const input = "w-full min-h-[2.75rem] rounded-xl border border-slate-300 bg-white px-3 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-500/20";
export const label = "mb-1.5 block text-xs font-bold text-slate-700";

export const Card = ({ title, hint, right, children, className = "", pad = true }) => (
  <section className={`min-w-0 rounded-2xl border border-slate-200 bg-white ${className}`}>
    {title && (
      <header className="flex flex-wrap items-start justify-between gap-2 px-4 pt-4 sm:px-5">
        <div className="min-w-0">
          <h3 className="text-sm font-extrabold text-slate-900">{title}</h3>
          {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
        </div>
        {right}
      </header>
    )}
    <div className={pad ? "p-4 sm:p-5" : ""}>{children}</div>
  </section>
);

export const Stat = ({ label: name, value, sub, tone = "slate", onClick, big }) => {
  const El = onClick ? "button" : "div";
  return (
    <El
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={`min-w-0 rounded-2xl border border-slate-200 bg-white p-3.5 text-left sm:p-4 ${onClick ? "transition-colors hover:border-orange-300 hover:bg-orange-50/40" : ""}`}
    >
      <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
        <span className={`h-2 w-2 shrink-0 rounded-full ${DOT[tone]}`} />
        <span className="truncate">{name}</span>
      </span>
      <span className={`mt-1 block truncate font-extrabold tracking-tight text-slate-900 ${big ? "text-3xl sm:text-4xl" : "text-xl sm:text-2xl"}`}>{value}</span>
      {sub && <span className="mt-0.5 block text-xs text-slate-500">{sub}</span>}
    </El>
  );
};

/** This week's contacts: one mark per call that is due, filled when made */
export function WeekDots({ week, size = "md" }) {
  const n = Math.max(week.target, week.done);
  const box = size === "lg" ? "h-8 w-8" : "h-5 w-5";
  const icon = size === "lg" ? "h-4 w-4" : "h-3 w-3";
  return (
    <span className="inline-flex items-center gap-1.5" title={`${week.answered} answered, ${week.missed} not answered`}>
      <span className="flex gap-1">
        {Array.from({ length: Math.min(n, 7) }, (_, i) =>
          i < week.answered ? (
            <span key={i} className={`${box} flex items-center justify-center rounded-full bg-emerald-600 text-white`}><Check className={icon} strokeWidth={3} /></span>
          ) : i < week.done ? (
            <span key={i} className={`${box} flex items-center justify-center rounded-full bg-amber-500 text-white`}><PhoneMissed className={icon} /></span>
          ) : (
            <span key={i} className={`${box} rounded-full border-2 border-dashed border-slate-300`} />
          )
        )}
      </span>
      <span className="text-xs font-bold tabular-nums text-slate-700">
        {Math.min(week.done, week.target)}/{week.target}
        {week.done > week.target ? ` +${week.done - week.target}` : ""}
      </span>
    </span>
  );
}

export const money = (paise) => `₹${((paise || 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: (paise || 0) % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
export const moneyShort = (paise) => {
  const r = (paise || 0) / 100;
  return r >= 1e7 ? `₹${(r / 1e7).toFixed(1)}Cr` : r >= 1e5 ? `₹${(r / 1e5).toFixed(1)}L` : r >= 1e3 ? `₹${Math.round(r / 100) / 10}k` : `₹${Math.round(r)}`;
};
const IST = { timeZone: "Asia/Kolkata" };
export const fmtDate = (d) => (d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", ...IST }) : "—");
export const fmtDateTime = (d) => (d ? new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", ...IST }) : "—");
export const fmtTime = (d) => (d ? new Date(d).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", ...IST }) : "—");
export const istDay = (d = new Date()) => new Date(new Date(d).getTime() + 5.5 * 36e5).toISOString().slice(0, 10);
export const shiftWeek = (key, n) => new Date(Date.parse(`${key}T00:00:00Z`) + n * 7 * 864e5).toISOString().slice(0, 10);
export const weekLabel = (key) => {
  const f = (d) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
  const a = Date.parse(`${key}T00:00:00Z`);
  return `${f(a)} – ${f(a + 6 * 864e5)}`;
};
export const ago = (d) => {
  if (!d) return "never";
  const m = Math.floor((Date.now() - new Date(d)) / 6e4);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.floor(m / 60)} h ago`;
  const days = Math.floor(m / 1440);
  return days === 1 ? "yesterday" : days < 60 ? `${days} days ago` : fmtDate(d);
};
/** "Today", "Tomorrow", "2 days late" for a planned follow-up */
export const dueLabel = (d) => {
  const diff = Math.round((Date.parse(istDay(d)) - Date.parse(istDay())) / 864e5);
  return diff === 0 ? `Today, ${fmtTime(d)}` : diff === 1 ? `Tomorrow, ${fmtTime(d)}` : diff < 0 ? `${-diff} day${diff === -1 ? "" : "s"} late` : fmtDateTime(d);
};

export const OUTCOME = {
  ANSWERED: { label: "Answered", tone: "emerald" },
  NO_ANSWER: { label: "Didn't answer", tone: "amber" },
  NOT_CONNECTED: { label: "Didn't connect", tone: "orange" },
};
export const CHANNEL = { CALL: "Phone call", WHATSAPP: "WhatsApp", OTHER: "Other" };

// Indian mobile numbers are stored with and without the country code
export const phoneDigits = (mobile) => {
  const d = String(mobile || "").replace(/\D/g, "").replace(/^0+/, "");
  return d.length === 10 ? `91${d}` : d.length >= 11 && d.length <= 15 ? d : "";
};
export const waLink = (mobile, text) => `https://wa.me/${phoneDigits(mobile)}?text=${encodeURIComponent(text)}`;
export const fillTemplate = (text, { lead, admin }) =>
  text
    .replace(/\{name\}/g, lead.name && !/^Un(named|finished)/.test(lead.name) ? lead.name.trim() : "there")
    .replace(/\{pharmacy\}/g, lead.pharmacy_name && !/^(Not created|Unnamed)/.test(lead.pharmacy_name) ? lead.pharmacy_name.trim() : "your pharmacy")
    .replace(/\{admin\}/g, admin || "the DavaDesk team");

/** Named bars with their count, longest first or in the order given */
export function BarList({ rows, onPick, empty = "Nothing yet" }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.some((r) => r.value)) return <p className="py-6 text-center text-sm text-slate-500">{empty}</p>;
  return (
    <ul className="space-y-1">
      {rows.map((r) => {
        const El = onPick ? "button" : "div";
        return (
          <li key={r.id}>
            <El type={onPick ? "button" : undefined} onClick={onPick ? () => onPick(r) : undefined} className={`block w-full rounded-lg px-2 py-1.5 text-left ${onPick ? "hover:bg-slate-50" : ""}`}>
              <span className="flex justify-between gap-3 text-xs">
                <span className="truncate font-semibold text-slate-700">{r.label}</span>
                <b className="tabular-nums text-slate-900">{r.text ?? r.value}</b>
              </span>
              <span className="mt-1 block h-1.5 rounded-full bg-slate-100">
                <span className={`block h-full rounded-full ${DOT[r.tone] || DOT.slate}`} style={{ width: `${(r.value / max) * 100}%` }} />
              </span>
            </El>
          </li>
        );
      })}
    </ul>
  );
}

export const Chips = ({ items, value, onChange, label: name }) => (
  <div className="no-scrollbar -mx-3.5 flex gap-1.5 overflow-x-auto px-3.5 sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label={name}>
    {items.map((i) => (
      <button
        key={i.id}
        type="button"
        onClick={() => onChange(i.id)}
        aria-pressed={value === i.id}
        className={`min-h-[2.25rem] shrink-0 whitespace-nowrap rounded-full border px-3.5 text-xs font-bold ${value === i.id ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"}`}
      >
        {i.label}
        {i.count !== undefined && <span className={`ml-1.5 tabular-nums ${value === i.id ? "text-slate-300" : "text-slate-400"}`}>{i.count}</span>}
      </button>
    ))}
  </div>
);
