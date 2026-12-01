// Shown instead of a page whose feature the pharmacy doesn't have: an upgrade
// offer when a higher plan includes it, otherwise "switched off by DavaDesk".
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Lock, Sparkles } from "lucide-react";
import RxBuddy from "../mascot/RxBuddy";
import { useAuth } from "../../App";
import { Button } from "../ui/button";
import { isUpgradeable, showLocked } from "../../lib/features";

export default function FeatureLockedPage({ feature, title }) {
  const { isAdmin } = useAuth();
  const navigate = useNavigate();
  const upgrade = isUpgradeable(feature);
  const ai = String(feature).startsWith("ai");
  return (
    <div className="min-h-[60vh] flex items-center justify-center p-6" data-testid="feature-locked-page">
      <div className="max-w-md w-full text-center space-y-4 rounded-3xl border border-border bg-card p-8 shadow-sm">
        {ai ? (
          <div className="mx-auto flex h-[104px] w-[104px] items-end justify-center rounded-[32px] bg-gradient-to-br from-violet-500/20 via-fuchsia-500/15 to-orange-400/20 ring-1 ring-violet-500/25 pb-2">
            <RxBuddy variant="ai" size={64} interactive={false} />
          </div>
        ) : (
          <div className="mx-auto w-fit p-3 rounded-2xl bg-orange-500/10 text-orange-500"><Lock className="w-8 h-8" /></div>
        )}
        <h1 className="text-2xl font-extrabold">{upgrade ? `${title || "This"} is part of DavaDesk Complete` : `${title || "This"} is switched off`}</h1>
        <p className="text-sm font-medium text-muted-foreground">
          {upgrade
            ? isAdmin
              ? "Upgrade any time. You pay only the difference for the time left on your current plan."
              : "Ask your pharmacy owner to upgrade to DavaDesk Complete."
            : "DavaDesk has switched this off for your pharmacy. Contact DavaDesk support to turn it on."}
        </p>
        <div className="flex flex-col gap-2">
          {upgrade && isAdmin && (
            <Button className="h-11 rounded-xl font-bold text-primary-foreground bg-primary hover:bg-primary/90" onClick={() => showLocked({ feature, upgrade: true, ai, detail: `${title || "This"} is part of DavaDesk Complete. Upgrade to use it.` })} data-testid="feature-locked-upgrade">
              <Sparkles className="w-4 h-4 mr-2" /> See upgrade price
            </Button>
          )}
          <Button variant="ghost" className="rounded-xl" onClick={() => navigate("/dashboard")}>
            <ArrowLeft className="w-4 h-4 mr-2" /> Back to dashboard
          </Button>
        </div>
      </div>
    </div>
  );
}
