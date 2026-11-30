import { useNavigate } from "react-router-dom";
import AssistantFace from "./AssistantFace";
import { formatCombo } from "../../lib/shortcuts";

// Floating button that opens the full-screen assistant (also Alt/⌥ + J, a
// global shortcut in DashboardLayout; Ctrl/⌘ + J is the browser's Downloads)
export default function AssistantLauncher() {
  const navigate = useNavigate();

  return (
    <button
      type="button"
      onClick={() => navigate("/assistant")}
      title={`DavaDesk AI (${formatCombo("alt+j")})`}
      data-kbd={formatCombo("alt+j")}
      aria-label="Open DavaDesk AI"
      data-tour="assistant"
      className="group fixed bottom-5 right-5 z-[60] flex items-center gap-2 rounded-full bg-card p-1 pr-1 shadow-xl shadow-indigo-500/20 ring-1 ring-border transition-all hover:pr-4 sm:bottom-6 sm:right-6"
    >
      {/* the AI's face keeps an eye on the pointer from the corner */}
      <AssistantFace size={48} interactive={false} />
      <span className="max-w-0 overflow-hidden whitespace-nowrap text-sm font-semibold transition-all duration-300 group-hover:max-w-[120px]">Ask DavaDesk AI</span>
    </button>
  );
}
