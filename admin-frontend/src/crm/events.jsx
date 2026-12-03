import React from "react";
import { AlarmClock, ArrowRightLeft, BadgeIndianRupee, MessageCircle, PhoneCall, PhoneMissed, StickyNote, Trash2, Trophy, Undo2, UserRound } from "lucide-react";
import { Link } from "react-router-dom";
import { leadUrl } from "./LeadCard";
import { fmtDateTime, fmtTime } from "./ui";

export const EVENT = {
  CONTACT: ["Contacts", PhoneCall, "bg-emerald-50 text-emerald-700"],
  STAGE: ["Type changes", ArrowRightLeft, "bg-violet-50 text-violet-700"],
  NOTE: ["Notes", StickyNote, "bg-amber-50 text-amber-700"],
  WHATSAPP: ["WhatsApp", MessageCircle, "bg-emerald-50 text-emerald-700"],
  FOLLOW_UP: ["Follow-ups", AlarmClock, "bg-blue-50 text-blue-700"],
  ASSIGNED: ["Assignments", UserRound, "bg-slate-100 text-slate-600"],
  CONVERTED: ["Conversions", Trophy, "bg-emerald-50 text-emerald-700"],
  CONVERSION_UNDONE: ["Conversions removed", Undo2, "bg-slate-100 text-slate-600"],
  SALE_COUNTED: ["Payments counted", BadgeIndianRupee, "bg-emerald-50 text-emerald-700"],
  SALE_REMOVED: ["Payments not counted", BadgeIndianRupee, "bg-slate-100 text-slate-600"],
  CONTACT_REMOVED: ["Contacts removed", Trash2, "bg-slate-100 text-slate-600"],
  NOTE_REMOVED: ["Notes removed", Trash2, "bg-slate-100 text-slate-600"],
};

export function EventRow({ e, withLead }) {
  const missed = e.type === "CONTACT" && e.data?.outcome !== "ANSWERED";
  const [, Base, cls] = EVENT[e.type] || EVENT.NOTE;
  const Icon = missed ? PhoneMissed : Base;
  return (
    <li className="flex gap-3 py-3">
      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${missed ? "bg-orange-50 text-orange-700" : cls}`}><Icon className="h-4 w-4" /></span>
      <div className="min-w-0 flex-1">
        <p className="text-sm text-slate-800">
          <b>{e.by?.name || "Admin"}</b>
          {withLead && <> · <Link to={leadUrl(e.lead_id)} className="font-semibold text-orange-700 hover:underline">{e.lead_name || "Lead"}</Link>{e.pharmacy_name ? <span className="text-slate-500">, {e.pharmacy_name}</span> : null}</>}
        </p>
        <p className="mt-0.5 whitespace-pre-line break-words text-sm text-slate-600 line-clamp-6">
          {e.type === "WHATSAPP" ? `WhatsApp: ${e.text}` : e.text}
          {missed && e.data?.rang_at ? `, rang at ${fmtTime(e.data.rang_at)}` : ""}
          {e.type === "FOLLOW_UP" && e.data?.at ? ` for ${fmtDateTime(e.data.at)}` : ""}
        </p>
        <p className="mt-0.5 text-xs text-slate-400">{fmtDateTime(e.at)}</p>
      </div>
    </li>
  );
}
