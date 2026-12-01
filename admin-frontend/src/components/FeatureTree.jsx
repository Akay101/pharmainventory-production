// The app's feature tree (module -> feature -> action), for choosing what a
// plan or custom package includes, and for granting or taking away features
// for one pharmacy. Same rules as the server (backend-node/services/access/features.js):
// in a rule set the most specific node decides; later layers win.
import React, { useMemo, useState } from "react";
import AiAvatar from "./AiAvatar";
import { Check, ChevronDown, ChevronRight, Minus, X } from "lucide-react";

export const leavesOf = (tree, id) => {
  const all = tree.flatMap((m) => m.features.flatMap((f) => f.actions.map((a) => a.id)));
  if (id === "*") return all;
  return all.filter((l) => l === id || l.startsWith(`${id}.`));
};

const lineage = (leaf) => {
  const parts = leaf.split(".");
  const out = [];
  for (let i = parts.length; i > 0; i--) out.push(parts.slice(0, i).join("."));
  out.push("*");
  return out;
};

export function ruleFor(rules, leaf) {
  if (!rules) return null;
  for (const node of lineage(leaf)) {
    if ((rules.revoke || []).includes(node)) return false;
    if ((rules.grant || []).includes(node)) return true;
  }
  return null;
}

// Selected leaves -> the shortest rule set (whole modules and features where possible)
export function compress(tree, selected) {
  const all = leavesOf(tree, "*");
  const on = new Set(selected);
  const wholeOrParts = (want) => {
    const out = [];
    for (const m of tree) {
      const ml = leavesOf(tree, m.id);
      if (ml.every((l) => want(l))) {
        out.push(m.id);
        continue;
      }
      for (const f of m.features) {
        const fl = leavesOf(tree, f.id);
        if (fl.every((l) => want(l))) out.push(f.id);
        else fl.filter((l) => want(l)).forEach((l) => out.push(l));
      }
    }
    return out;
  };
  if (on.size === all.length) return { grant: ["*"], revoke: [] };
  // Mostly on: everything except a few, so features added later are included too
  if (on.size > all.length / 2) return { grant: ["*"], revoke: wholeOrParts((l) => !on.has(l)) };
  return { grant: wholeOrParts((l) => on.has(l)), revoke: [] };
}

export const selectedFrom = (tree, rules) => leavesOf(tree, "*").filter((l) => ruleFor(rules, l) === true);

const ActionChip = ({ on, label, onClick, disabled }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    className={`px-2 py-0.5 rounded-lg border text-[11px] font-bold transition ${on ? "bg-emerald-50 border-emerald-300 text-emerald-700" : "bg-white border-slate-200 text-slate-400 line-through"} disabled:opacity-60`}
  >
    {label}
  </button>
);

/**
 * Pick leaves (plan contents, custom package). value: rule set; onChange(rules).
 */
export function FeaturePicker({ tree, value, onChange, disabled = false }) {
  const selected = useMemo(() => new Set(selectedFrom(tree, value)), [tree, value]);
  const [open, setOpen] = useState({});
  const set = (ids, on) => {
    const next = new Set(selected);
    ids.forEach((l) => (on ? next.add(l) : next.delete(l)));
    onChange(compress(tree, [...next]));
  };
  return (
    <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100" data-testid="feature-picker">
      {tree.map((m) => {
        const ml = leavesOf(tree, m.id);
        const n = ml.filter((l) => selected.has(l)).length;
        const state = n === 0 ? "none" : n === ml.length ? "all" : "some";
        return (
          <div key={m.id} className="p-2.5">
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setOpen((o) => ({ ...o, [m.id]: !o[m.id] }))} className="p-0.5 text-slate-400" aria-label="Show features">
                {open[m.id] ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => set(ml, state !== "all")}
                className={`w-5 h-5 rounded-md border flex items-center justify-center ${state === "all" ? "bg-emerald-500 border-emerald-500 text-white" : state === "some" ? "bg-emerald-100 border-emerald-300 text-emerald-700" : "bg-white border-slate-300"}`}
                aria-label={`Include all of ${m.label}`}
                data-testid={`pick-${m.id}`}
              >
                {state === "all" ? <Check className="w-3.5 h-3.5" /> : state === "some" ? <Minus className="w-3.5 h-3.5" /> : null}
              </button>
              <span className="text-sm font-extrabold text-slate-800 flex items-center gap-1.5">
                {m.ai && <AiAvatar className="w-5 h-5" />}
                {m.label}
              </span>
              <span className="ml-auto text-[11px] font-bold text-slate-400">
                {n}/{ml.length}
              </span>
            </div>
            {open[m.id] && (
              <div className="mt-2 ml-8 space-y-1.5">
                {m.features.map((f) => {
                  const fl = leavesOf(tree, f.id);
                  const all = fl.every((l) => selected.has(l));
                  return (
                    <div key={f.id} className="flex flex-wrap items-center gap-2">
                      <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700 min-w-[180px]" title={f.hint}>
                        <input type="checkbox" checked={all} disabled={disabled} onChange={(e) => set(fl, e.target.checked)} />
                        {f.label}
                      </label>
                      {f.actions.length > 1 &&
                        f.actions.map((a) => <ActionChip key={a.id} label={a.label} on={selected.has(a.id)} disabled={disabled} onClick={() => set([a.id], !selected.has(a.id))} />)}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ---- Per-pharmacy overrides ---------------------------------------------------------

// One node's override in a rule set: "inherit" | "on" | "off"
const nodeState = (rules, id) => ((rules.revoke || []).includes(id) ? "off" : (rules.grant || []).includes(id) ? "on" : "inherit");
const setNode = (rules, id, state) => {
  const grant = (rules.grant || []).filter((x) => x !== id);
  const revoke = (rules.revoke || []).filter((x) => x !== id);
  if (state === "on") grant.push(id);
  if (state === "off") revoke.push(id);
  return { grant, revoke };
};

function Tri({ value, onChange, disabled, testid }) {
  const opts = [
    ["inherit", "Plan"],
    ["on", "On"],
    ["off", "Off"],
  ];
  return (
    <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden text-[10px] font-extrabold" data-testid={testid}>
      {opts.map(([v, label]) => (
        <button
          key={v}
          type="button"
          disabled={disabled}
          onClick={() => onChange(v)}
          className={`px-2 py-0.5 ${value === v ? (v === "on" ? "bg-emerald-500 text-white" : v === "off" ? "bg-rose-500 text-white" : "bg-slate-800 text-white") : "bg-white text-slate-500 hover:bg-slate-50"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/**
 * Grant or take away nodes for one pharmacy on top of its plan.
 * base: { [leaf]: boolean } what the plan / package (and account) gives;
 * value: overrides rule set; onChange(rules).
 */
export function OverrideEditor({ tree, base, accountRules = null, value, onChange, disabled = false }) {
  const [open, setOpen] = useState({});
  const effective = (leaf) => {
    const own = ruleFor(value, leaf);
    if (own !== null) return own;
    const acc = ruleFor(accountRules, leaf);
    if (acc !== null) return acc;
    return !!base[leaf];
  };
  const Dot = ({ on, changed }) => (
    <span className={`inline-flex items-center justify-center w-4 h-4 rounded-full ${on ? "bg-emerald-500 text-white" : "bg-rose-100 text-rose-500"} ${changed ? "ring-2 ring-amber-400" : ""}`}>
      {on ? <Check className="w-3 h-3" /> : <X className="w-3 h-3" />}
    </span>
  );
  return (
    <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100" data-testid="override-editor">
      {tree.map((m) => {
        const ml = leavesOf(tree, m.id);
        const onCount = ml.filter(effective).length;
        return (
          <div key={m.id} className="p-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => setOpen((o) => ({ ...o, [m.id]: !o[m.id] }))} className="p-0.5 text-slate-400" aria-label="Show features">
                {open[m.id] ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
              </button>
              <span className="text-sm font-extrabold text-slate-800 flex items-center gap-1.5 min-w-[150px]">
                {m.ai && <AiAvatar className="w-5 h-5" />}
                {m.label}
              </span>
              <span className={`text-[11px] font-bold ${onCount === ml.length ? "text-emerald-600" : onCount === 0 ? "text-rose-500" : "text-amber-600"}`}>
                {onCount}/{ml.length} on
              </span>
              <span className="ml-auto">
                <Tri value={nodeState(value, m.id)} disabled={disabled} onChange={(v) => onChange(setNode(value, m.id, v))} testid={`tri-${m.id}`} />
              </span>
            </div>
            {open[m.id] && (
              <div className="mt-2 ml-7 space-y-2">
                {m.features.map((f) => (
                  <div key={f.id} className="rounded-xl bg-slate-50/70 p-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-extrabold text-slate-700 min-w-[170px]" title={f.hint}>
                        {f.label}
                      </span>
                      <span className="ml-auto">
                        <Tri value={nodeState(value, f.id)} disabled={disabled} onChange={(v) => onChange(setNode(value, f.id, v))} testid={`tri-${f.id}`} />
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1.5">
                      {f.actions.map((a) => {
                        const on = effective(a.id);
                        return (
                          <span key={a.id} className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600">
                            <Dot on={on} changed={on !== !!base[a.id]} />
                            {a.label}
                            {f.actions.length > 1 && <Tri value={nodeState(value, a.id)} disabled={disabled} onChange={(v) => onChange(setNode(value, a.id, v))} testid={`tri-${a.id}`} />}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// Plain-words summary of what a rule set includes
export function describe(tree, rules) {
  const sel = new Set(selectedFrom(tree, rules));
  const out = [];
  for (const m of tree) {
    const ml = leavesOf(tree, m.id);
    const n = ml.filter((l) => sel.has(l)).length;
    if (!n) continue;
    if (n === ml.length) out.push(m.label);
    else out.push(`${m.label} (part)`);
  }
  return out;
}
