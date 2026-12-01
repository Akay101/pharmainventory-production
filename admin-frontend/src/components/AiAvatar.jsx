// DavaDesk AI's avatar for icon spots: the AI Rx bottle (violet cap, violet ->
// pink -> orange label with a sparkle and "AI") on a soft violet tile. Static
// and light, so it can sit in lists and badges; the animated character is
// RxBuddy variant="ai". Same props as a lucide icon (className sizes it).
// COPY of frontend/src/components/mascot/AiAvatar.jsx (separate app). KEEP IN SYNC.
import React, { useId } from "react";

export default function AiAvatar({ className = "h-5 w-5", tile = true, title = "DavaDesk AI" }) {
  const uid = useId().replace(/:/g, "");
  return (
    <span
      role="img"
      aria-label={title}
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden ${tile ? "rounded-[30%] bg-gradient-to-br from-violet-500/20 via-fuchsia-500/15 to-orange-400/20 ring-1 ring-violet-500/25" : ""} ${className}`}
    >
      <svg viewBox="0 0 120 150" className={tile ? "h-[82%] w-[82%]" : "h-full w-full"} aria-hidden>
        <defs>
          <linearGradient id={`${uid}-cap`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#A78BFA" />
            <stop offset="1" stopColor="#6366F1" />
          </linearGradient>
          <linearGradient id={`${uid}-label`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#7C3AED" />
            <stop offset="0.55" stopColor="#DB2777" />
            <stop offset="1" stopColor="#F97316" />
          </linearGradient>
          <linearGradient id={`${uid}-glass`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#F7F5FF" />
            <stop offset="1" stopColor="#FCE7F3" />
          </linearGradient>
        </defs>
        <rect x="30" y="34" width="60" height="12" rx="5" fill="#DDD6FE" />
        <rect x="16" y="42" width="88" height="98" rx="20" fill={`url(#${uid}-glass)`} stroke="#C4B5FD" strokeWidth="3" />
        <rect x="23" y="50" width="6" height="34" rx="3" fill="#fff" opacity="0.8" />
        <rect x="16" y="96" width="88" height="32" fill={`url(#${uid}-label)`} />
        <path d="M 40 104 L 43 112 L 51 115 L 43 118 L 40 126 L 37 118 L 29 115 L 37 112 Z" fill="#fff" />
        <text x="78" y="122" textAnchor="middle" fontSize="20" fontWeight="800" fill="#fff" fontFamily="Manrope, system-ui, sans-serif">
          AI
        </text>
        {/* face */}
        <ellipse cx="44" cy="70" rx="6" ry="7.5" fill="#2E1065" />
        <ellipse cx="76" cy="70" rx="6" ry="7.5" fill="#2E1065" />
        <circle cx="46" cy="67" r="2" fill="#fff" />
        <circle cx="78" cy="67" r="2" fill="#fff" />
        <path d="M 52 83 Q 60 90 68 83" stroke="#2E1065" strokeWidth="3.5" fill="none" strokeLinecap="round" />
        {/* cap */}
        <rect x="22" y="12" width="76" height="26" rx="8" fill={`url(#${uid}-cap)`} />
        <g stroke="#4C1D95" strokeWidth="2" opacity="0.45">
          {[32, 41, 50, 60, 70, 79, 88].map((x) => (
            <line key={x} x1={x} y1="17" x2={x} y2="33" />
          ))}
        </g>
        <rect x="22" y="12" width="76" height="7" rx="4" fill="#fff" opacity="0.2" />
      </svg>
    </span>
  );
}
