import { useRef } from "react";
import { AnimatePresence, motion, useTransform } from "framer-motion";
import { useBlink, useLookAt, prefersReducedMotion } from "../motion/useLookAt";

// The Rx bottle from the DavaDesk mark, as the sign-in companion. Its eyes follow
// the pointer (or the caret while the email is typed), the cap slides down over
// its eyes for the password, it peeks when the password is shown, rattles while
// signing in, shakes its head at a wrong password, dozes off when locked out,
// and pops its cap with confetti on success.
//
// mood: idle | email | happy | doubt | password | peek | loading | error | locked | success
const ORANGE = "#F97316";
const ORANGE_DEEP = "#EA580C";

const CONFETTI = Array.from({ length: 14 }, (_, i) => {
  const a = (-90 + (i - 6.5) * 13) * (Math.PI / 180);
  const dist = 70 + (i % 3) * 22;
  return {
    x: Math.cos(a) * dist,
    y: Math.sin(a) * dist - 10,
    r: (i % 2 ? 1 : -1) * (90 + i * 25),
    kind: i % 3, // capsule, plus, dot
    color: ["#F97316", "#FB923C", "#22C55E", "#FACC15", "#38BDF8"][i % 5],
    delay: (i % 4) * 0.025,
  };
});

function Eye({ cx, look, closed, mood, side }) {
  const dx = useTransform(look.x, (v) => v * 4.2);
  const dy = useTransform(look.y, (v) => v * 3.2);
  if (mood === "error") {
    return (
      <g stroke="#1c1917" strokeWidth="3" strokeLinecap="round">
        <line x1={cx - 5} y1={61} x2={cx + 5} y2={71} />
        <line x1={cx + 5} y1={61} x2={cx - 5} y2={71} />
      </g>
    );
  }
  if (mood === "success" || mood === "happy") {
    return <path d={`M ${cx - 6} 69 Q ${cx} 59 ${cx + 6} 69`} fill="none" stroke="#1c1917" strokeWidth="3.2" strokeLinecap="round" />;
  }
  if (mood === "locked") {
    return <path d={`M ${cx - 6} 67 Q ${cx} 71 ${cx + 6} 67`} fill="none" stroke="#1c1917" strokeWidth="3" strokeLinecap="round" />;
  }
  // doubt: one brow up, eyes a little narrower
  const squint = mood === "doubt" ? 0.75 : mood === "loading" ? 0.85 : 1;
  return (
    <motion.g style={{ x: dx, y: dy }}>
      {mood === "doubt" && side === "left" && <path d={`M ${cx - 7} 54 Q ${cx} 49 ${cx + 7} 53`} fill="none" stroke="#1c1917" strokeWidth="2.4" strokeLinecap="round" />}
      <motion.g
        style={{ originX: `${cx}px`, originY: "66px" }}
        animate={{ scaleY: closed ? 0.08 : squint }}
        transition={{ duration: closed ? 0.06 : 0.12 }}
      >
        <ellipse cx={cx} cy={66} rx={6.4} ry={7.8} fill="#1c1917" />
        <circle cx={cx + 2} cy={63} r={2.1} fill="#fff" />
        <circle cx={cx - 2} cy={69} r={0.9} fill="#fff" opacity="0.7" />
      </motion.g>
    </motion.g>
  );
}

function Mouth({ mood }) {
  const d = {
    idle: "M 52 81 Q 60 87 68 81",
    email: "M 53 81 Q 60 86 67 81",
    happy: "M 50 80 Q 60 90 70 80",
    doubt: "M 53 83 Q 60 81 67 84",
    password: "M 54 82 Q 60 85 66 82",
    peek: "M 53 81 Q 60 86 67 81",
    loading: "M 57 82 Q 60 86 63 82 Q 60 79 57 82",
    error: "M 51 86 Q 60 78 69 86",
    locked: "M 55 83 L 65 83",
    success: "M 48 79 Q 60 93 72 79 Z",
  }[mood] || "M 52 81 Q 60 87 68 81";
  // Shapes differ between moods, so each mouth fades in rather than morphing
  return (
    <motion.path
      key={mood}
      d={d}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.18 }}
      fill={mood === "success" ? "#7c2d12" : "none"}
      stroke="#1c1917"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
}

const BUBBLE_TONE = {
  error: "border-red-500/30 bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300",
  locked: "border-amber-500/30 bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300",
  success: "border-emerald-500/30 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300",
  doubt: "border-amber-500/30 bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300",
};

export default function RxBuddy({ mood = "idle", message, lookTarget, size = 96, className = "" }) {
  const ref = useRef(null);
  const reduced = prefersReducedMotion();
  const eyesOpen = !["password", "error", "success", "happy", "locked"].includes(mood);
  const blink = useBlink(eyesOpen && !reduced);
  const look = useLookAt(ref, { target: mood === "email" ? lookTarget : undefined });

  const cap = {
    password: { y: 41, rotate: 0, opacity: 1 },
    peek: { y: 33, rotate: -14, x: 8, opacity: 1 },
    success: { y: -78, rotate: 210, x: 18, opacity: 0 },
  }[mood] || { y: 0, rotate: 0, x: 0, opacity: 1 };

  const body = reduced
    ? {}
    : mood === "error"
      ? { x: [0, -9, 9, -7, 7, -3, 0], rotate: 0, y: 0 }
      : mood === "loading"
        ? { rotate: [0, -5, 5, -5, 5, 0], y: 0, x: 0 }
        : mood === "success"
          ? { y: [0, -16, 0, -6, 0], rotate: 0, x: 0 }
          : mood === "happy"
            ? { y: [0, -5, 0], rotate: 0, x: 0 }
            : { y: [0, -2.5, 0], rotate: 0, x: 0 };
  const bodyTransition =
    mood === "loading"
      ? { duration: 0.55, repeat: Infinity, ease: "easeInOut" }
      : mood === "idle" || mood === "email" || mood === "password" || mood === "peek" || mood === "doubt"
        ? { y: { duration: 2.8, repeat: Infinity, ease: "easeInOut" } }
        : { duration: mood === "error" ? 0.5 : 0.7, ease: "easeOut" };

  return (
    <div className={`relative flex items-end gap-2 ${className}`} data-testid="rx-buddy" data-mood={mood}>
      <AnimatePresence mode="popLayout">
        {message && (
          <motion.div
            key={message}
            role="status"
            aria-live="polite"
            initial={reduced ? false : { opacity: 0, y: 6, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? undefined : { opacity: 0, y: -4, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 420, damping: 28 }}
            style={{ originX: 1, originY: 1 }}
            className={`absolute bottom-full right-2 z-10 mb-0.5 w-max max-w-[290px] rounded-2xl rounded-br-sm border px-3 py-2 text-xs font-semibold leading-snug shadow-sm ${BUBBLE_TONE[mood] || "border-border bg-card text-foreground"}`}
          >
            {message}
          </motion.div>
        )}
      </AnimatePresence>

      <div ref={ref} className="relative shrink-0" style={{ width: size, height: size * 1.25 }}>
        <svg viewBox="0 0 120 150" className="h-full w-full overflow-visible" aria-hidden>
          <defs>
            <linearGradient id="rxb-cap" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#FB923C" />
              <stop offset="1" stopColor={ORANGE_DEEP} />
            </linearGradient>
            <linearGradient id="rxb-label" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor={ORANGE} />
              <stop offset="1" stopColor="#FB923C" />
            </linearGradient>
            <linearGradient id="rxb-glass" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#FFFBF5" />
              <stop offset="1" stopColor="#FDEBD3" />
            </linearGradient>
          </defs>

          {/* floor shadow */}
          <motion.ellipse
            cx="60"
            cy="143"
            rx="34"
            ry="5"
            className="fill-black/10 dark:fill-black/40"
            animate={reduced ? undefined : mood === "success" ? { scaleX: [1, 0.7, 1, 0.9, 1] } : { scaleX: [1, 0.94, 1] }}
            transition={mood === "success" ? { duration: 0.7 } : { duration: 2.8, repeat: Infinity, ease: "easeInOut" }}
            style={{ originX: "60px" }}
          />

          <motion.g animate={body} transition={bodyTransition} style={{ originX: "60px", originY: "140px" }}>
            {/* neck */}
            <rect x="30" y="34" width="60" height="12" rx="5" fill="#FED7AA" />
            {/* bottle */}
            <rect x="16" y="42" width="88" height="98" rx="20" fill="url(#rxb-glass)" stroke={mood === "error" ? "#F87171" : "#FDBA74"} strokeWidth="2.5" />
            {/* flushes red at a wrong password */}
            <motion.rect x="16" y="42" width="88" height="98" rx="20" fill="#FCA5A5" initial={false} animate={{ opacity: mood === "error" ? 0.35 : 0 }} transition={{ duration: 0.2 }} />
            {/* shine */}
            <rect x="23" y="50" width="6" height="34" rx="3" fill="#fff" opacity="0.8" />
            {/* label */}
            <rect x="16" y="96" width="88" height="32" fill="url(#rxb-label)" />
            <g stroke="#fff" strokeWidth="2.4" strokeLinecap="round" opacity="0.9">
              <line x1="26" y1="105" x2="58" y2="105" />
              <line x1="26" y1="112" x2="52" y2="112" />
              <line x1="26" y1="119" x2="56" y2="119" />
            </g>
            <text x="80" y="122" textAnchor="middle" fontSize="20" fontWeight="800" fill="#fff" fontFamily="Manrope, system-ui, sans-serif">
              Rx
            </text>

            {/* face */}
            <AnimatePresence>
              {(mood === "peek" || mood === "success" || mood === "happy") && (
                <motion.g initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  <ellipse cx="33" cy="79" rx="6" ry="3.6" fill="#FB923C" opacity="0.45" />
                  <ellipse cx="87" cy="79" rx="6" ry="3.6" fill="#FB923C" opacity="0.45" />
                </motion.g>
              )}
            </AnimatePresence>
            <Eye cx={44} look={look} closed={blink} mood={mood} side="left" />
            <Eye cx={76} look={look} closed={blink} mood={mood} side="right" />
            <Mouth mood={mood} />
            {mood === "error" && !reduced && (
              <motion.path
                d="M 98 50 Q 103 58 98 62 Q 93 58 98 50 Z"
                fill="#7DD3FC"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: [0, 1, 1, 0], y: [-4, 0, 6, 12] }}
                transition={{ duration: 1.1 }}
              />
            )}

            {/* cap: slides over the eyes for the password, pops off on success */}
            <motion.g
              initial={false}
              animate={cap}
              transition={mood === "success" ? { duration: 0.75, ease: [0.2, 0.9, 0.3, 1] } : { type: "spring", stiffness: 320, damping: 20 }}
              style={{ originX: "60px", originY: "26px" }}
            >
              <rect x="22" y="12" width="76" height="26" rx="8" fill="url(#rxb-cap)" />
              <g stroke="#C2410C" strokeWidth="2" opacity="0.45">
                {[32, 41, 50, 60, 70, 79, 88].map((x) => (
                  <line key={x} x1={x} y1="17" x2={x} y2="33" />
                ))}
              </g>
              <rect x="22" y="12" width="76" height="7" rx="4" fill="#fff" opacity="0.18" />
            </motion.g>
          </motion.g>

          {/* dozing off when locked out */}
          {mood === "locked" && !reduced && (
            <g fontFamily="Manrope, system-ui, sans-serif" fontWeight="800" className="fill-amber-500">
              {[0, 1, 2].map((i) => (
                <motion.text
                  key={i}
                  x={96 + i * 7}
                  y={40 - i * 9}
                  fontSize={9 + i * 3}
                  initial={{ opacity: 0, y: 0 }}
                  animate={{ opacity: [0, 1, 0], y: -12 }}
                  transition={{ duration: 2, repeat: Infinity, delay: i * 0.5 }}
                >
                  z
                </motion.text>
              ))}
            </g>
          )}
        </svg>

        {/* confetti of pills and pluses when the cap pops */}
        <AnimatePresence>
          {mood === "success" && !reduced && (
            <div className="pointer-events-none absolute left-1/2 top-[14%]">
              {CONFETTI.map((c, i) => (
                <motion.span
                  key={i}
                  className="absolute block"
                  initial={{ x: 0, y: 0, opacity: 0, rotate: 0, scale: 0.4 }}
                  animate={{ x: c.x, y: [0, c.y, c.y + 40], opacity: [0, 1, 0], rotate: c.r, scale: 1 }}
                  transition={{ duration: 1.3, delay: 0.12 + c.delay, ease: [0.15, 0.8, 0.3, 1] }}
                  style={{ marginLeft: -4, marginTop: -4 }}
                >
                  {c.kind === 0 ? (
                    <span className="block h-2 w-4 rounded-full" style={{ background: `linear-gradient(90deg, ${c.color} 50%, #fff 50%)` }} />
                  ) : c.kind === 1 ? (
                    <span className="relative block h-3 w-3">
                      <span className="absolute left-1/2 top-0 h-3 w-1 -translate-x-1/2 rounded-full" style={{ background: c.color }} />
                      <span className="absolute left-0 top-1/2 h-1 w-3 -translate-y-1/2 rounded-full" style={{ background: c.color }} />
                    </span>
                  ) : (
                    <span className="block h-2 w-2 rounded-full" style={{ background: c.color }} />
                  )}
                </motion.span>
              ))}
            </div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
