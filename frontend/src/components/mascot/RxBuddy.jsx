import { useEffect, useId, useRef, useState } from "react";
import { AnimatePresence, motion, useTransform } from "framer-motion";
import { useBlink, useIdle, useLookAt, prefersReducedMotion } from "../motion/useLookAt";

// The Rx bottle from the DavaDesk mark, as the sign-in companion. Its eyes follow
// the pointer (or the caret while the email is typed), the cap slides down over
// its eyes for the password, it peeks when the password is shown, rattles while
// signing in, shakes its head at a wrong password, dozes off when locked out,
// and pops its cap with confetti on success.
//
// mood: idle | email | happy | doubt | password | peek | loading | error | locked | success
// (sleepy comes by itself after `dozeAfter` ms without any pointer or key activity)
//
// variant "ai" is the same character as DavaDesk AI: a violet-to-pink bottle with
// a sparkle label, a shimmer and orbiting sparks while it thinks (mood loading).
const ORANGE = "#F97316";
const ORANGE_DEEP = "#EA580C";

const PALETTE = {
  rx: { cap: ["#FB923C", ORANGE_DEEP], label: [ORANGE, "#FB923C", "#FB923C"], glass: ["#FFFBF5", "#FDEBD3"], neck: "#FED7AA", stroke: "#FDBA74", ridge: "#C2410C", cheek: "#FB923C", z: "fill-amber-500" },
  ai: { cap: ["#A78BFA", "#6366F1"], label: ["#7C3AED", "#DB2777", "#F97316"], glass: ["#F7F5FF", "#FCE7F3"], neck: "#DDD6FE", stroke: "#C4B5FD", ridge: "#4C1D95", cheek: "#F472B6", z: "fill-violet-500" },
};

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
  if (mood === "locked" || mood === "sleepy") {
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
    sleepy: "M 57 83 Q 60 87 63 83 Q 60 80 57 83",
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

export default function RxBuddy({ mood: moodProp = "idle", message: messageProp, lookTarget, size = 96, className = "", variant = "rx", dozeAfter = 20000, interactive = true, onClick }) {
  const ref = useRef(null);
  const reduced = prefersReducedMotion();
  const uid = useId().replace(/:/g, "");
  const pal = PALETTE[variant] || PALETTE.rx;
  const idle = useIdle(dozeAfter);
  // poke it: a happy hop
  const [poked, setPoked] = useState(false);
  useEffect(() => {
    if (!poked) return undefined;
    const t = setTimeout(() => setPoked(false), 1100);
    return () => clearTimeout(t);
  }, [poked]);
  // nobody around: it dozes off (only from a calm mood, never mid-sign-in)
  const mood = poked ? "happy" : idle && ["idle", "doubt", "happy"].includes(moodProp) ? "sleepy" : moodProp;
  const message = mood === "sleepy" ? (messageProp ? "Zzz… I'll wake up when you're back." : null) : messageProp;
  const eyesOpen = !["password", "error", "success", "happy", "locked", "sleepy"].includes(mood);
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
            ? { y: [0, -7, 0, -3, 0], rotate: 0, x: 0 }
            : mood === "sleepy"
              ? { scaleY: [1, 0.965, 1], y: 1, rotate: -4, x: 0 }
              : { y: [0, -2.5, 0], rotate: 0, x: 0 };
  // waking up straightens it again (scaleY/rotate are otherwise left where sleep put them)
  const bodyAnim = reduced || mood === "sleepy" ? body : { scaleY: 1, rotate: 0, ...body };
  const bodyTransition =
    mood === "loading"
      ? { duration: 0.55, repeat: Infinity, ease: "easeInOut" }
      : mood === "sleepy"
        ? { scaleY: { duration: 3.6, repeat: Infinity, ease: "easeInOut" }, rotate: { duration: 0.8 } }
      : mood === "idle" || mood === "email" || mood === "password" || mood === "peek" || mood === "doubt"
        ? { y: { duration: 2.8, repeat: Infinity, ease: "easeInOut" } }
        : { duration: mood === "error" ? 0.5 : 0.7, ease: "easeOut" };

  return (
    <div
      className={`relative flex items-end gap-2 ${interactive ? "cursor-pointer" : ""} ${className}`}
      data-testid="rx-buddy"
      data-mood={mood}
      data-variant={variant}
      onClick={
        interactive
          ? (e) => {
              setPoked(true);
              onClick?.(e);
            }
          : undefined
      }
    >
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
            <linearGradient id={`${uid}-cap`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor={pal.cap[0]} />
              <stop offset="1" stopColor={pal.cap[1]} />
            </linearGradient>
            <linearGradient id={`${uid}-label`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor={pal.label[0]} />
              <stop offset="0.55" stopColor={pal.label[1]} />
              <stop offset="1" stopColor={pal.label[2]} />
            </linearGradient>
            <linearGradient id={`${uid}-glass`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor={pal.glass[0]} />
              <stop offset="1" stopColor={pal.glass[1]} />
            </linearGradient>
            <clipPath id={`${uid}-body`}>
              <rect x="16" y="42" width="88" height="98" rx="20" />
            </clipPath>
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

          <motion.g animate={bodyAnim} transition={bodyTransition} style={{ originX: "60px", originY: "140px" }}>
            {/* neck */}
            <rect x="30" y="34" width="60" height="12" rx="5" fill={pal.neck} />
            {/* bottle */}
            <rect x="16" y="42" width="88" height="98" rx="20" fill={`url(#${uid}-glass)`} stroke={mood === "error" ? "#F87171" : pal.stroke} strokeWidth="2.5" />
            {/* flushes red at a wrong password */}
            <motion.rect x="16" y="42" width="88" height="98" rx="20" fill="#FCA5A5" initial={false} animate={{ opacity: mood === "error" ? 0.35 : 0 }} transition={{ duration: 0.2 }} />
            {/* shine */}
            <rect x="23" y="50" width="6" height="34" rx="3" fill="#fff" opacity="0.8" />
            {/* label: Rx, or a sparkle and AI */}
            <rect x="16" y="96" width="88" height="32" fill={`url(#${uid}-label)`} />
            <g stroke="#fff" strokeWidth="2.4" strokeLinecap="round" opacity="0.9">
              <line x1="26" y1="105" x2="58" y2="105" />
              <line x1="26" y1="112" x2="52" y2="112" />
              <line x1="26" y1="119" x2="56" y2="119" />
            </g>
            {variant === "ai" ? (
              <g fill="#fff">
                <motion.path
                  d="M 72 104 L 74.2 110 L 80 112 L 74.2 114 L 72 120 L 69.8 114 L 64 112 L 69.8 110 Z"
                  animate={reduced ? undefined : { scale: [1, 1.18, 1], rotate: [0, 45, 0] }}
                  transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
                  style={{ originX: "72px", originY: "112px" }}
                />
                <text x="91" y="120" textAnchor="middle" fontSize="13" fontWeight="800" fontFamily="Manrope, system-ui, sans-serif">
                  AI
                </text>
              </g>
            ) : (
              <text x="80" y="122" textAnchor="middle" fontSize="20" fontWeight="800" fill="#fff" fontFamily="Manrope, system-ui, sans-serif">
                Rx
              </text>
            )}
            {/* the AI's shimmer sweeping across the glass */}
            {variant === "ai" && !reduced && (
              <g clipPath={`url(#${uid}-body)`}>
                <motion.rect
                  x="-40"
                  y="30"
                  width="22"
                  height="130"
                  fill="#fff"
                  opacity="0.35"
                  transform="rotate(20 60 90)"
                  animate={{ x: [-40, 170] }}
                  transition={{ duration: mood === "loading" ? 1.1 : 3.2, repeat: Infinity, repeatDelay: mood === "loading" ? 0 : 2.2, ease: "easeInOut" }}
                />
              </g>
            )}

            {/* face */}
            <AnimatePresence>
              {(mood === "peek" || mood === "success" || mood === "happy") && (
                <motion.g initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  <ellipse cx="33" cy="79" rx="6" ry="3.6" fill={pal.cheek} opacity="0.45" />
                  <ellipse cx="87" cy="79" rx="6" ry="3.6" fill={pal.cheek} opacity="0.45" />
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
              <rect x="22" y="12" width="76" height="26" rx="8" fill={`url(#${uid}-cap)`} />
              <g stroke={pal.ridge} strokeWidth="2" opacity="0.45">
                {[32, 41, 50, 60, 70, 79, 88].map((x) => (
                  <line key={x} x1={x} y1="17" x2={x} y2="33" />
                ))}
              </g>
              <rect x="22" y="12" width="76" height="7" rx="4" fill="#fff" opacity="0.18" />
            </motion.g>
          </motion.g>

          {/* dozing off when locked out */}
          {(mood === "locked" || mood === "sleepy") && !reduced && (
            <g fontFamily="Manrope, system-ui, sans-serif" fontWeight="800" className={pal.z}>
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
          {/* thinking: sparks orbit the AI bottle */}
          {variant === "ai" && mood === "loading" && !reduced && (
            <motion.g animate={{ rotate: 360 }} transition={{ duration: 1.6, repeat: Infinity, ease: "linear" }} style={{ originX: "60px", originY: "88px" }}>
              {[
                [60, 4, "#A78BFA", 1],
                [118, 104, "#F472B6", 0.8],
                [4, 112, "#FB923C", 0.7],
              ].map(([x, y, c, k], i) => (
                <path key={i} d={`M ${x} ${y - 7 * k} L ${x + 2 * k} ${y - 2 * k} L ${x + 7 * k} ${y} L ${x + 2 * k} ${y + 2 * k} L ${x} ${y + 7 * k} L ${x - 2 * k} ${y + 2 * k} L ${x - 7 * k} ${y} L ${x - 2 * k} ${y - 2 * k} Z`} fill={c} />
              ))}
            </motion.g>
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
