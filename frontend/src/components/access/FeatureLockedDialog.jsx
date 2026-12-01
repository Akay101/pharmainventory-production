// One dialog for anything the pharmacy's plan doesn't include. Opened by the
// API's FEATURE_LOCKED answer and by entry points (AI buttons, AI pages) through
// lib/features.js. On a plan a higher plan covers, it offers the upgrade with
// today's price: the unused part of the current plan comes off.
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import { toast } from "sonner";
import { Check, Loader2, Lock, Sparkles } from "lucide-react";
import RxBuddy from "../mascot/RxBuddy";
import { API, useAuth } from "../../App";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";

const formatINR = (paise) =>
  `₹${((paise || 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

const AI_POINTS = ["DavaDesk AI assistant, in Hindi and English", "Scan supplier invoices and medicine packs", "Scan to bill, voice typing and spoken replies", "Daily complimentary AI credits"];

export default function FeatureLockedDialog() {
  const { user, isAdmin } = useAuth();
  const navigate = useNavigate();
  const [lock, setLock] = useState(null);
  const [quote, setQuote] = useState(null); // { amount, credit } | { hidden } | null
  const [loadingQuote, setLoadingQuote] = useState(false);
  const lastShown = useRef({ key: "", at: 0 });

  useEffect(() => {
    const onLocked = (e) => {
      const d = e.detail || {};
      const key = d.feature || d.detail || "";
      // The same lock from several requests at once: one dialog
      if (lastShown.current.key === key && Date.now() - lastShown.current.at < 3000) return;
      lastShown.current = { key, at: Date.now() };
      if (!d.upgrade) {
        toast.error(d.detail || "This is switched off for your pharmacy. Contact DavaDesk support to turn it on.", { id: `locked-${key}` });
        return;
      }
      setLock(d);
    };
    window.addEventListener("feature-locked", onLocked);
    return () => window.removeEventListener("feature-locked", onLocked);
  }, []);

  // Today's upgrade price, for the account's admin
  useEffect(() => {
    if (!lock || !isAdmin) return;
    let alive = true;
    setQuote(null);
    setLoadingQuote(true);
    axios
      .post(`${API}/billing/quote`, { plan: lock.upgrade_plan || "COMPLETE" }, { _quietLock: true })
      .then((r) => alive && setQuote({ total: r.data.amount_paise, taxable: r.data.taxable_paise, credit: r.data.upgrade_credit, name: r.data.plan?.name }))
      .catch((err) => alive && setQuote(err.response?.data?.code === "PRICES_NOT_LAUNCHED" ? { hidden: true } : null))
      .finally(() => alive && setLoadingQuote(false));
    return () => {
      alive = false;
    };
  }, [lock, isAdmin]);

  if (!user) return null;
  const close = () => setLock(null);
  const isAi = lock?.ai || String(lock?.feature || "").startsWith("ai");
  const planName = quote?.name || "DavaDesk Complete";

  return (
    <Dialog open={!!lock} onOpenChange={(open) => !open && close()}>
      <DialogContent className="sm:max-w-md rounded-3xl" data-testid="upgrade-prompt">
        {lock && (
          <>
            <DialogHeader>
              {isAi ? (
                <div className="mx-auto mb-1 flex h-[88px] w-[88px] items-end justify-center rounded-[28px] bg-gradient-to-br from-violet-500/20 via-fuchsia-500/15 to-orange-400/20 ring-1 ring-violet-500/25 pb-2" data-testid="upgrade-prompt-ai-avatar">
                  <RxBuddy variant="ai" size={54} mood="happy" interactive={false} dozeAfter={0} />
                </div>
              ) : (
                <div className="mx-auto mb-2 p-3 rounded-2xl bg-orange-500/10 text-orange-500"><Lock className="w-7 h-7" /></div>
              )}
              <DialogTitle className="text-center text-xl font-extrabold">{isAi ? "AI is part of DavaDesk Complete" : `Part of ${planName}`}</DialogTitle>
              <DialogDescription className="text-center">{lock.detail || "Upgrade to use this."}</DialogDescription>
            </DialogHeader>
            {isAi && (
              <ul className="space-y-2 text-sm font-medium">
                {AI_POINTS.map((p) => (
                  <li key={p} className="flex items-start gap-2">
                    <Check className="w-4 h-4 mt-0.5 text-emerald-500 shrink-0" strokeWidth={3} />
                    <span>{p}</span>
                  </li>
                ))}
              </ul>
            )}
            {isAdmin ? (
              <div className="rounded-2xl bg-muted/60 px-4 py-3 text-sm font-semibold" data-testid="upgrade-prompt-price">
                {loadingQuote ? (
                  <span className="flex items-center gap-2 text-muted-foreground">
                    <Loader2 className="w-4 h-4 animate-spin" /> Working out your price…
                  </span>
                ) : quote?.hidden ? (
                  <span className="text-muted-foreground">Plans launch soon. Contact DavaDesk support to upgrade early.</span>
                ) : quote ? (
                  <>
                    <div className="flex justify-between gap-3">
                      <span>Upgrade today</span>
                      <span className="font-extrabold">
                        {formatINR(quote.taxable)} + GST
                      </span>
                    </div>
                    {quote.credit?.applied_paise > 0 && (
                      <p className="mt-1 text-xs text-emerald-600 dark:text-emerald-400">
                        {formatINR(quote.credit.applied_paise)} off for the {quote.credit.days_left} unused days of your {quote.credit.from_name} plan
                      </p>
                    )}
                    <p className="mt-1 text-xs text-muted-foreground">{formatINR(quote.total)} including GST, for a full year from today.</p>
                  </>
                ) : (
                  <span className="text-muted-foreground">You pay only the difference for the time left on your plan.</span>
                )}
              </div>
            ) : (
              <p className="rounded-2xl bg-muted/60 px-4 py-3 text-sm font-semibold text-muted-foreground">Ask your pharmacy owner to upgrade to {planName}.</p>
            )}
            <DialogFooter className="flex-col sm:flex-col gap-2">
              {isAdmin && !quote?.hidden && (
                <Button
                  className="w-full h-11 rounded-xl font-bold text-primary-foreground bg-primary hover:bg-primary/90"
                  onClick={() => {
                    close();
                    navigate(`/upgrade?plan=${encodeURIComponent(lock.upgrade_plan || "COMPLETE")}`);
                  }}
                  data-testid="upgrade-prompt-go"
                >
                  <Sparkles className="w-4 h-4 mr-2" /> Upgrade to {planName}
                </Button>
              )}
              <Button variant="ghost" className="w-full rounded-xl" onClick={close}>
                Not now
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
