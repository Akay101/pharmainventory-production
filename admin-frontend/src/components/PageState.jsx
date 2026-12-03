import React from "react";
import { AlertTriangle, Loader2, RefreshCw } from "lucide-react";

export const PageLoader = () => (
  <div className="flex items-center justify-center py-24" role="status" aria-label="Loading">
    <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
  </div>
);

export const PageError = ({ error, onRetry }) => (
  <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-10 text-center">
    <AlertTriangle className="mx-auto h-6 w-6 text-rose-500" />
    <p className="mt-2 text-sm font-semibold text-rose-800">{error}</p>
    {onRetry && (
      <button type="button" onClick={onRetry} className="mt-4 inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-4 py-2 text-sm font-bold text-rose-700 hover:bg-rose-100">
        <RefreshCw className="h-4 w-4" /> Try again
      </button>
    )}
  </div>
);

// A panel left open over a release asks for page files that are gone
const STALE = /dynamically imported module|module script|Importing a module/i;
const RELOADED = "admin_reloaded_at";

/** A page that breaks shows a message in its place; the menu keeps working. */
export class PageBoundary extends React.Component {
  state = { error: null };
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error) {
    console.error("[Admin] page error:", error);
    if (!STALE.test(String(error?.message))) return;
    try {
      // Once a minute at most, so a file that is really missing can't loop
      if (Date.now() - Number(sessionStorage.getItem(RELOADED) || 0) < 60000) return;
      sessionStorage.setItem(RELOADED, String(Date.now()));
      window.location.reload();
    } catch {
      /* no storage: the button below reloads */
    }
  }
  componentDidUpdate(prev) {
    if (this.state.error && prev.page !== this.props.page) this.setState({ error: null });
  }
  render() {
    if (!this.state.error) return this.props.children;
    return <PageError error="This page hit a problem. Nothing was changed by it." onRetry={() => window.location.reload()} />;
  }
}
