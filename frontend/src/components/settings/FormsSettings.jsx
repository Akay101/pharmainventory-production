// Settings, Forms & bills: which fields every bill, purchase and supplier must
// have (for everyone in the pharmacy), and the default terms printed on bill PDFs.
// The owner or an admin changes them; the server enforces the same on every save.
import { useEffect, useMemo, useState } from "react";
import axios from "axios";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, FileText, ListChecks, Loader2, Lock, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { API, useAuth } from "../../App";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";
import { Textarea } from "../ui/textarea";
import { SectionCard } from "./SettingsKit";
import { TERMS_LIMITS, charCount, termsProblem, tidyPoint, wordCount } from "../../lib/billTerms";

function RequiredToggle({ value, onChange, disabled, testid }) {
  return (
    <div className="inline-flex shrink-0 rounded-xl border border-border/70 p-0.5 text-xs font-bold" data-testid={testid}>
      {[
        ["optional", "Optional"],
        ["required", "Required"],
      ].map(([v, label]) => (
        <button
          key={v}
          type="button"
          disabled={disabled}
          onClick={() => onChange(v)}
          className={`rounded-lg px-3 py-1.5 transition ${value === v ? (v === "required" ? "bg-primary text-primary-foreground" : "bg-muted text-foreground") : "text-muted-foreground hover:text-foreground"} disabled:opacity-60`}
          aria-pressed={value === v}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function FieldRules({ canEdit }) {
  const { fetchUser } = useAuth();
  const [forms, setForms] = useState(null);
  const [saved, setSaved] = useState(null);
  const [rules, setRules] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    axios
      .get(`${API}/pharmacy/form-rules`)
      .then((r) => {
        setForms(r.data.forms);
        setSaved(r.data.rules);
        setRules(r.data.rules);
      })
      .catch(() => toast.error("Couldn't load the form settings"));
  }, []);

  const dirty = useMemo(() => JSON.stringify(rules) !== JSON.stringify(saved), [rules, saved]);
  const setRule = (form, key, v) => setRules((r) => ({ ...r, [form]: { ...r[form], [key]: v } }));
  const defaults = () =>
    setRules(Object.fromEntries(Object.entries(forms).map(([form, def]) => [form, Object.fromEntries(def.fields.map((f) => [f.key, f.default]))])));

  const save = async () => {
    setSaving(true);
    try {
      const r = await axios.put(`${API}/pharmacy/form-rules`, { rules });
      setSaved(r.data.rules);
      setRules(r.data.rules);
      await fetchUser().catch(() => {});
      toast.success(r.data.message);
    } catch (err) {
      toast.error(err.response?.data?.detail || "Couldn't save the form settings");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SectionCard icon={ListChecks} title="Required fields" description="Choose what must be filled before a record can be saved. Applies to everyone in this pharmacy, on the web and the desktop app.">
      {!forms || !rules ? (
        <div className="flex justify-center py-8">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div className="space-y-5" data-testid="form-rules">
          {Object.entries(forms).map(([form, def]) => (
            <div key={form} className="rounded-2xl border border-border/70">
              <div className="border-b border-border/60 px-4 py-3">
                <p className="font-bold">{def.label}</p>
                <p className="text-xs text-muted-foreground">{def.hint}</p>
              </div>
              <ul className="divide-y divide-border/50">
                {def.fields.map((f) => (
                  <li key={f.key} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">{f.label}</p>
                      {f.hint && <p className="text-xs text-muted-foreground">{f.hint}</p>}
                    </div>
                    <RequiredToggle value={rules[form][f.key]} disabled={!canEdit} onChange={(v) => setRule(form, f.key, v)} testid={`rule-${form}-${f.key}`} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {canEdit && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button type="button" variant="ghost" className="rounded-xl" onClick={defaults}>
                <RotateCcw className="mr-2 h-4 w-4" /> Back to DavaDesk's defaults
              </Button>
              <Button type="button" className="rounded-xl font-bold" disabled={!dirty || saving} onClick={save} data-testid="save-form-rules">
                {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />} Save required fields
              </Button>
            </div>
          )}
        </div>
      )}
    </SectionCard>
  );
}

/** The list editor, also used in the bill PDF dialog */
export function TermsEditor({ points, onChange, disabled = false, compact = false }) {
  const chars = charCount(points);
  const problem = termsProblem(points);
  const move = (i, d) => {
    const next = [...points];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onChange(next);
  };
  return (
    <div className="space-y-2" data-testid="terms-editor">
      {points.length === 0 && <p className="text-sm text-muted-foreground">No terms. Add a point to print one.</p>}
      {points.map((p, i) => {
        const len = tidyPoint(p).length;
        return (
          <div key={i} className="flex items-start gap-2">
            <span className="mt-2.5 w-5 shrink-0 text-right text-xs font-bold text-muted-foreground">{i + 1}.</span>
            <div className="min-w-0 flex-1">
              <Textarea
                value={p}
                disabled={disabled}
                rows={2}
                maxLength={TERMS_LIMITS.pointChars + 20}
                onChange={(e) => onChange(points.map((x, j) => (j === i ? e.target.value : x)))}
                className={`min-h-0 resize-none text-sm ${len > TERMS_LIMITS.pointChars ? "border-rose-500" : ""}`}
                aria-label={`Term ${i + 1}`}
              />
              <p className={`mt-0.5 text-right text-[11px] ${len > TERMS_LIMITS.pointChars ? "text-rose-500" : "text-muted-foreground"}`}>
                {len}/{TERMS_LIMITS.pointChars}
              </p>
            </div>
            {!disabled && (
              <div className="flex shrink-0 flex-col">
                <button type="button" className="rounded p-1 text-muted-foreground hover:text-foreground disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button type="button" className="rounded p-1 text-muted-foreground hover:text-foreground disabled:opacity-30" disabled={i === points.length - 1} onClick={() => move(i, 1)} aria-label="Move down">
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
                <button type="button" className="rounded p-1 text-muted-foreground hover:text-rose-500" onClick={() => onChange(points.filter((_, j) => j !== i))} aria-label="Remove point">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        );
      })}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {!disabled && (
          <Button type="button" variant="outline" size="sm" className="rounded-xl" disabled={points.length >= TERMS_LIMITS.points} onClick={() => onChange([...points, ""])} data-testid="terms-add">
            <Plus className="mr-1 h-4 w-4" /> Add point
          </Button>
        )}
        <p className={`text-xs font-semibold ${problem ? "text-rose-500" : "text-muted-foreground"}`} data-testid="terms-count">
          {problem || `${points.length}/${TERMS_LIMITS.points} points · ${wordCount(points)} words · ${chars}/${TERMS_LIMITS.totalChars} characters`}
        </p>
      </div>
    </div>
  );
}

function BillTerms({ canEdit }) {
  const { pharmacy, fetchUser } = useAuth();
  const initial = pharmacy?.bill_terms || { enabled: false, points: [] };
  const [enabled, setEnabled] = useState(!!initial.enabled);
  const [points, setPoints] = useState(initial.points || []);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!pharmacy?.bill_terms) return;
    setEnabled(!!pharmacy.bill_terms.enabled);
    setPoints(pharmacy.bill_terms.points || []);
  }, [pharmacy?.id]); // eslint-disable-line

  const dirty = enabled !== !!initial.enabled || JSON.stringify(points) !== JSON.stringify(initial.points || []);
  const problem = termsProblem(points);

  const save = async () => {
    setSaving(true);
    try {
      const r = await axios.put(`${API}/pharmacy/bill-terms`, { enabled, points: points.map(tidyPoint).filter(Boolean) });
      setPoints(r.data.bill_terms.points);
      await fetchUser().catch(() => {});
      toast.success(r.data.message);
    } catch (err) {
      toast.error(err.response?.data?.detail || "Couldn't save the terms");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SectionCard icon={FileText} title="Terms & conditions on bills" description="Printed at the end of every bill PDF, in every paper size. You can still change them for one bill when you make its PDF.">
      <label className="flex items-center justify-between gap-3 rounded-2xl border border-border/70 px-4 py-3">
        <span>
          <span className="block text-sm font-semibold">Print terms on bill PDFs</span>
          <span className="block text-xs text-muted-foreground">Long terms wrap; on the A5 landscape bill they move to a page of their own.</span>
        </span>
        <Switch checked={enabled} disabled={!canEdit} onCheckedChange={setEnabled} data-testid="terms-enabled" />
      </label>
      <TermsEditor points={points} onChange={setPoints} disabled={!canEdit} />
      {canEdit && (
        <div className="flex justify-end">
          <Button type="button" className="rounded-xl font-bold" disabled={!dirty || !!problem || saving} onClick={save} data-testid="save-terms">
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />} Save terms
          </Button>
        </div>
      )}
    </SectionCard>
  );
}

export default function FormsSettings() {
  const { isAdmin } = useAuth();
  return (
    <div className="space-y-6" data-testid="forms-settings">
      {!isAdmin && (
        <p className="flex items-center gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm font-semibold text-amber-800 dark:text-amber-300">
          <Lock className="h-4 w-4 shrink-0" /> View only. The pharmacy owner decides these.
        </p>
      )}
      <FieldRules canEdit={isAdmin} />
      <BillTerms canEdit={isAdmin} />
    </div>
  );
}
