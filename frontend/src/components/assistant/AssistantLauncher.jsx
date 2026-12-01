import { useNavigate } from "react-router-dom";
import RxBuddy from "../mascot/RxBuddy";
import { formatCombo } from "../../lib/shortcuts";
import { requireFeature } from "../../lib/features";

// Floating button that opens the full-screen assistant (also Alt/⌥ + J, a
// global shortcut in DashboardLayout; Ctrl/⌘ + J is the browser's Downloads)
export default function AssistantLauncher() {
  const navigate = useNavigate();

  return (
    <button
      type="button"
      onClick={() => requireFeature("ai.assistant") && navigate("/assistant")}
      title={`DavaDesk AI (${formatCombo("alt+j")})`}
      data-kbd={formatCombo("alt+j")}
      aria-label="Open DavaDesk AI"
      data-tour="assistant"
      className="group fixed bottom-5 right-5 z-[60] flex items-center gap-2 rounded-full bg-card p-1 pr-1 shadow-xl shadow-indigo-500/20 ring-1 ring-border transition-all hover:pr-4 sm:bottom-6 sm:right-6"
    >
      {/* the AI's face keeps an eye on the pointer from the corner */}
      <span className="flex h-12 w-12 items-center justify-center overflow-visible rounded-full bg-gradient-to-br from-violet-500/15 via-fuchsia-500/10 to-orange-500/15">
        <RxBuddy variant="ai" size={34} interactive={false} />
      </span>
      <span className="max-w-0 overflow-hidden whitespace-nowrap text-sm font-semibold transition-all duration-300 group-hover:max-w-[120px]">Ask DavaDesk AI</span>
    </button>
  );
}
