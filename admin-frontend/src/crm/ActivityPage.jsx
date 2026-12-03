import React, { useEffect, useState } from "react";
import { AdminAPI, apiError } from "../api";
import { toast } from "sonner";
import { PageError, PageLoader } from "../components/PageState";
import { EVENT, EventRow } from "./events";
import { btnLight } from "./ui";

export default function ActivityPage() {
  const [type, setType] = useState("ALL");
  const [admin, setAdmin] = useState("ALL");
  const [s, setS] = useState(null);
  const [error, setError] = useState(null);
  const [again, setAgain] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    setS(null);
    setError(null);
    AdminAPI.crmActivity({ type, admin }).then((r) => live && setS(r.data)).catch((e) => live && setError(apiError(e, "Couldn't load the activity")));
    return () => { live = false; };
  }, [type, admin, again]);
  const more = async () => {
    setBusy(true);
    try {
      const { data } = await AdminAPI.crmActivity({ type, admin, before: s.events[s.events.length - 1].at });
      setS((p) => ({ ...data, events: [...p.events, ...data.events] }));
    } catch (e) {
      toast.error(apiError(e, "Couldn't load more"));
    } finally {
      setBusy(false);
    }
  };
  const select = "min-h-[2.75rem] min-w-0 rounded-xl border border-slate-300 bg-white px-3 text-base sm:text-sm";
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:flex">
        <select aria-label="What" className={select} value={type} onChange={(e) => setType(e.target.value)}><option value="ALL">Everything</option>{Object.entries(EVENT).map(([id, [t]]) => <option key={id} value={id}>{t}</option>)}</select>
        <select aria-label="Who" className={select} value={admin} onChange={(e) => setAdmin(e.target.value)}><option value="ALL">Everyone</option>{(s?.team || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
      </div>
      {error ? <PageError error={error} onRetry={() => setAgain((n) => n + 1)} /> : !s ? <PageLoader /> : (
        <div className="rounded-2xl border border-slate-200 bg-white px-4 sm:px-5">
          {s.events.length === 0 ? <p className="py-14 text-center text-sm text-slate-500">Nothing yet. Contacts, notes and changes show here with who made them.</p> : <ul className="divide-y divide-slate-100">{s.events.map((e) => <EventRow key={e.id} e={e} withLead />)}</ul>}
          {s.more && <button type="button" className={`${btnLight} mb-4 w-full`} disabled={busy} onClick={more}>Show older</button>}
        </div>
      )}
    </div>
  );
}
