// Feature access for one pharmacy: what its plan or custom package gives, and
// DavaDesk's grants and revokes on top. Saved overrides apply from the
// pharmacy's next action (desktop apps with their next sync).
import React, { useEffect, useMemo, useState } from "react";
import { Loader2, RotateCcw, Save, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { AdminAPI, apiError } from "../api";
import BottomDrawer from "./BottomDrawer";
import AiAvatar from "./AiAvatar";
import { OverrideEditor } from "./FeatureTree";
import { StatusPill } from "./SubscriptionActionDrawer";

const SOURCE = { plan: "plan", package: "package", account: "main pharmacy's settings", pharmacy: "DavaDesk override" };

export default function PharmacyAccessDrawer({ pharmacyId, pharmacyName, onClose, onSaved }) {
  const [data, setData] = useState(null);
  const [rules, setRules] = useState({ grant: [], revoke: [] });
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const load = async () => {
    try {
      const res = await AdminAPI.getPharmacyAccess(pharmacyId);
      setData(res.data);
      setRules(res.data.overrides);
      setNote(res.data.overrides_note || "");
    } catch (err) {
      toast.error(apiError(err, "Couldn't load access"));
      onClose();
    }
  };
  useEffect(() => {
    if (pharmacyId) {
      setData(null);
      load();
    }
  }, [pharmacyId]); // eslint-disable-line

  const base = useMemo(() => Object.fromEntries(Object.entries(data?.leaves || {}).map(([k, v]) => [k, v.plan_on])), [data]);
  const dirty = data && (JSON.stringify([...rules.grant].sort()) !== JSON.stringify([...data.overrides.grant].sort()) || JSON.stringify([...rules.revoke].sort()) !== JSON.stringify([...data.overrides.revoke].sort()) || note !== (data.overrides_note || ""));

  const save = async () => {
    setSaving(true);
    try {
      const res = await AdminAPI.savePharmacyAccess(pharmacyId, { grant: rules.grant, revoke: rules.revoke, note });
      toast.success(res.data.message);
      setData((prev) => ({ ...res.data, tree: res.data.tree || prev?.tree }));
      setRules(res.data.overrides);
      onSaved?.();
    } catch (err) {
      toast.error(apiError(err, "Couldn't save access"));
    } finally {
      setSaving(false);
    }
  };

  if (!pharmacyId) return null;
  const overrideCount = rules.grant.length + rules.revoke.length;

  return (
    <BottomDrawer isOpen onClose={onClose} title="Feature access" subtitle={data?.pharmacy_name || pharmacyName} maxWidth="max-w-3xl">
      {!data ? (
        <div className="py-12 flex justify-center">
          <Loader2 className="w-5 h-5 animate-spin text-slate-400" />
        </div>
      ) : (
        <div className="space-y-4" data-testid="pharmacy-access">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-600 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>Plan</span>
              <span className="flex items-center gap-2">
                <span className="font-extrabold text-slate-900" data-testid="access-plan-name">{data.plan?.name || "No plan"}</span>
                <StatusPill sub={data.subscription} />
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>Features on</span>
              <span className="font-extrabold text-slate-900">
                {data.granted_count} of {data.total}
                {data.includes_ai ? (
                  <span className="ml-2 inline-flex items-center gap-1 text-violet-600"><AiAvatar className="w-4 h-4" /> AI on</span>
                ) : (
                  <span className="ml-2 text-slate-500">no AI</span>
                )}
              </span>
            </div>
            {data.linked_to && <p className="text-amber-700">A linked pharmacy: the main pharmacy's overrides apply here too; these apply on top, to this pharmacy only.</p>}
            {!data.linked_to && <p>Overrides here also apply to this account's linked pharmacies.</p>}
            {data.overrides_updated_at && (
              <p className="text-slate-400">
                Last changed {new Date(data.overrides_updated_at).toLocaleString("en-IN")}
                {data.overrides_updated_by?.email ? ` by ${data.overrides_updated_by.email}` : ""}
              </p>
            )}
          </div>

          <p className="text-[11px] text-slate-500">
            <b>Plan</b> follows the {data.subscription?.plan === "CUSTOM" ? "package" : "plan"}; <b>On</b> grants it, <b>Off</b> takes it away, at any level (a whole module, one feature or one action). The most specific choice wins. Ticks show the result; an amber ring marks a change from the plan.
          </p>

          <OverrideEditor tree={data.tree} base={base} accountRules={data.account_overrides} value={rules} onChange={setRules} />

          <div>
            <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">Note (saved with the change)</label>
            <textarea className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl focus:border-brand-500 focus:outline-none min-h-[60px] mt-1" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Free AI for 30 days as agreed on call" />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={!overrideCount}
              onClick={() => setRules({ grant: [], revoke: [] })}
              className="flex items-center gap-1 px-3 py-2 text-xs font-bold rounded-xl border border-slate-200 text-slate-600 disabled:opacity-40"
              data-testid="access-reset"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Back to the plan ({overrideCount} override{overrideCount === 1 ? "" : "s"})
            </button>
            <button onClick={save} disabled={!dirty || saving} className="flex items-center gap-1.5 px-4 py-2.5 text-sm font-extrabold text-white bg-brand-500 hover:bg-brand-600 rounded-xl disabled:opacity-40" data-testid="access-save">
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Save access
            </button>
          </div>
          <p className="flex items-center gap-1.5 text-[11px] text-slate-400">
            <ShieldCheck className="w-3.5 h-3.5" /> Enforced by the app's server on every request, offline desktop apps included. Sources: {Object.values(SOURCE).join(", ")}.
          </p>
        </div>
      )}
    </BottomDrawer>
  );
}
