// Terms & conditions in the bill PDF dialog: shows what this bill will print
// (its own terms, else the pharmacy's default from Settings) and lets them be
// changed for this bill before the PDF is made. The change stays on the bill.
//
// value: undefined = unchanged, an array = this bill's own terms, null = back
// to the pharmacy's default.
import { useState } from "react";
import { ChevronDown, ChevronUp, FileText, RotateCcw } from "lucide-react";
import { useAuth } from "../../App";
import { TermsEditor } from "../settings/FormsSettings";
import { termsProblem, tidyPoint } from "../../lib/billTerms";

export const pdfTermsPayload = (value) => (value === undefined ? {} : { terms: value === null ? null : value.map(tidyPoint).filter(Boolean) });
export const pdfTermsProblem = (value) => (Array.isArray(value) ? termsProblem(value) : null);

export default function BillPdfTerms({ bill, value, onChange }) {
  const { pharmacy } = useAuth();
  const [open, setOpen] = useState(false);
  const fallback = pharmacy?.bill_terms?.enabled ? pharmacy.bill_terms.points || [] : [];
  const billOwn = Array.isArray(bill?.terms) ? bill.terms : null;
  const shown = Array.isArray(value) ? value : value === null ? fallback : billOwn ?? fallback;
  const source = Array.isArray(value) || (value === undefined && billOwn) ? "this bill" : pharmacy?.bill_terms?.enabled ? "settings" : "none";

  return (
    <div className="rounded-2xl border border-border/70" data-testid="pdf-terms">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left">
        <span className="flex min-w-0 items-center gap-2">
          <FileText className="h-4 w-4 shrink-0 text-orange-500" />
          <span className="min-w-0">
            <span className="block text-xs font-bold text-foreground">Terms &amp; conditions</span>
            <span className="block truncate text-[11px] text-muted-foreground">
              {shown.length ? `${shown.length} point${shown.length === 1 ? "" : "s"} · ${source === "this bill" ? "changed for this bill" : "from Settings"}` : "None on this PDF"}
            </span>
          </span>
        </span>
        {open ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
      </button>
      {open && (
        <div className="max-h-[45vh] space-y-2 overflow-y-auto border-t border-border/60 px-3 py-3">
          <TermsEditor points={shown} onChange={(next) => onChange(next)} compact />
          {(Array.isArray(value) || billOwn) && (
            <button type="button" onClick={() => onChange(null)} className="flex items-center gap-1 text-[11px] font-bold text-muted-foreground hover:text-foreground" data-testid="pdf-terms-default">
              <RotateCcw className="h-3.5 w-3.5" /> Use the terms from Settings
            </button>
          )}
        </div>
      )}
    </div>
  );
}
