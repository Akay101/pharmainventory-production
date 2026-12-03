import React, { useEffect, useRef } from "react";
import { X } from "lucide-react";

// Drawers open over each other: the page scrolls again when the last one closes,
// and Escape closes only the one on top
const stack = [];

export default function BottomDrawer({
  isOpen,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = "max-w-2xl",
  footer = null,
}) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!isOpen) return undefined;
    const me = {};
    stack.push(me);
    document.body.style.overflow = "hidden";
    const onKey = (e) => {
      if (e.key === "Escape" && stack[stack.length - 1] === me) closeRef.current?.();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      stack.splice(stack.indexOf(me), 1);
      if (!stack.length) document.body.style.overflow = "";
      window.removeEventListener("keydown", onKey);
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end sm:justify-center sm:items-center">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm transition-opacity animate-fade-in"
        onClick={onClose}
      />

      {/* Sheet Container: Bottom-up on mobile, Centered Modal on Desktop */}
      <div
        className={`relative z-10 w-full ${maxWidth} bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200/80 max-h-[92vh] max-h-[92dvh] sm:max-h-[85vh] flex flex-col overflow-hidden animate-slide-up sm:animate-fade-in sm:my-8`}
      >
        {/* Mobile Drag Handle */}
        <div className="flex sm:hidden justify-center pt-3 pb-1 cursor-grab">
          <div className="w-12 h-1.5 rounded-full bg-slate-300" />
        </div>

        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="min-w-0">
            <h3 className="truncate text-lg font-bold text-slate-900 tracking-tight">{title}</h3>
            {subtitle && <p className="truncate text-xs text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-full transition-colors"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Area */}
        <div className="modal-body overflow-y-auto overscroll-contain flex-1">
          {children}
        </div>
        {footer && <div className="border-t border-slate-100 px-5 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">{footer}</div>}
      </div>
    </div>
  );
}
