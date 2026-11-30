import { AnimatePresence, animate, motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "./useLookAt";

// The brand intro right after sign-in, built in code (no video to download):
// the stand rises, the D sweeps in, its screen flickers on, the Rx bottle drops
// into it, "DavaDesk" rises letter by letter, a heartbeat line runs under it and
// the tagline settles. Then the whole screen irises down into the logo in the top
// bar, landing the mark exactly where it lives, with the dashboard underneath.
// Click or press any key to skip.
const EVENT = "dd:intro";
// The transparent mark, drawn in a 393 x 468 frame (the PNG export's size, whose
// coordinates the clip regions below use)
const MARK = "/assets/svgs/logoBrand/logoOnlyWithoutBackground.svg";
const EASE = [0.76, 0, 0.24, 1];

let holdMs = 0;
export function playIntro() {
  window.dispatchEvent(new Event(EVENT));
}
// The sign-in page asks the intro to wait while its bottle celebrates; the
// returned function cancels the wait (e.g. the sign-in failed)
export function holdIntro(ms) {
  holdMs = ms;
  return () => {
    holdMs = 0;
  };
}
// Kept for the sign-in pages: the mark is the only file, so just warm it
export function warmIntro() {
  const img = new Image();
  img.src = MARK;
  return undefined;
}

const WORD = [
  ["D", "dava"],
  ["a", "dava"],
  ["v", "dava"],
  ["a", "dava"],
  ["D", "desk"],
  ["e", "desk"],
  ["s", "desk"],
  ["k", "desk"],
];
const TAGLINE = "SMART PHARMACY SOFTWARE";

function Mark({ markRef }) {
  return (
    <motion.svg ref={markRef} viewBox="0 0 393 468" className="h-[118px] w-auto overflow-visible sm:h-[150px]" aria-hidden initial={false}>
      <defs>
        {/* the D without the bottle's window, the bottle alone, the stand alone */}
        <clipPath id="ddi-d">
          <path d="M0 0 H393 V362 H0 Z M166 110 H274 V260 H166 Z" clipRule="evenodd" />
        </clipPath>
        <clipPath id="ddi-bottle">
          <rect x="166" y="110" width="108" height="150" />
        </clipPath>
        <clipPath id="ddi-stand">
          <rect x="0" y="362" width="393" height="106" />
        </clipPath>
        <clipPath id="ddi-sweep">
          <motion.circle cx="96" cy="350" initial={{ r: 0 }} animate={{ r: 560 }} transition={{ delay: 0.32, duration: 0.85, ease: [0.65, 0, 0.35, 1] }} />
        </clipPath>
        <radialGradient id="ddi-glow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#FB923C" stopOpacity="0.55" />
          <stop offset="1" stopColor="#FB923C" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* warm glow that breathes behind the mark */}
      <motion.circle
        cx="200"
        cy="210"
        r="260"
        fill="url(#ddi-glow)"
        initial={{ opacity: 0, scale: 0.6 }}
        animate={{ opacity: [0, 0.9, 0.55], scale: 1 }}
        transition={{ delay: 0.5, duration: 1.4, ease: "easeOut" }}
        style={{ originX: "200px", originY: "210px" }}
      />

      {/* 1. the stand rises and the base widens */}
      <motion.g initial={{ y: 120, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.55, ease: [0.2, 0.9, 0.3, 1] }}>
        <motion.g initial={{ scaleX: 0.2 }} animate={{ scaleX: 1 }} transition={{ delay: 0.15, duration: 0.5, ease: [0.2, 0.9, 0.3, 1] }} style={{ originX: "220px", originY: "420px" }}>
          <image href={MARK} width="393" height="468" preserveAspectRatio="none" clipPath="url(#ddi-stand)" />
        </motion.g>
      </motion.g>

      {/* 2. the D sweeps in from where it meets the stand */}
      <g clipPath="url(#ddi-sweep)">
        <image href={MARK} width="393" height="468" preserveAspectRatio="none" clipPath="url(#ddi-d)" />
      </g>

      {/* 3. its screen flickers on, like a monitor waking up */}
      <motion.rect
        x="172"
        y="116"
        width="96"
        height="138"
        rx="10"
        fill="#FFF7ED"
        initial={{ scaleY: 0.015, opacity: 0 }}
        animate={{ scaleY: [0.015, 0.015, 1, 1], opacity: [0, 1, 1, 0] }}
        transition={{ delay: 1.0, duration: 0.55, times: [0, 0.25, 0.6, 1] }}
        style={{ originX: "220px", originY: "185px" }}
      />

      {/* 4. the Rx bottle drops into the screen with a squash */}
      <motion.g
        initial={{ y: -300, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ delay: 1.2, type: "spring", stiffness: 260, damping: 13, mass: 0.9 }}
      >
        <motion.g
          initial={{ scaleY: 1, scaleX: 1 }}
          animate={{ scaleY: [1, 1, 0.86, 1.04, 1], scaleX: [1, 1, 1.1, 0.98, 1] }}
          transition={{ delay: 1.2, duration: 0.7, times: [0, 0.32, 0.45, 0.7, 1] }}
          style={{ originX: "220px", originY: "258px" }}
        >
          <image href={MARK} width="393" height="468" preserveAspectRatio="none" clipPath="url(#ddi-bottle)" />
        </motion.g>
      </motion.g>

      {/* sparkles as it lands */}
      {[
        [158, 112, 0],
        [290, 132, 0.08],
        [282, 262, 0.14],
      ].map(([x, y, d], i) => (
        <motion.path
          key={i}
          d={`M ${x} ${y - 14} L ${x + 3} ${y - 3} L ${x + 14} ${y} L ${x + 3} ${y + 3} L ${x} ${y + 14} L ${x - 3} ${y + 3} L ${x - 14} ${y} L ${x - 3} ${y - 3} Z`}
          fill="#FDBA74"
          initial={{ scale: 0, opacity: 0, rotate: 0 }}
          animate={{ scale: [0, 1.1, 0], opacity: [0, 1, 0], rotate: 90 }}
          transition={{ delay: 1.55 + d, duration: 0.7 }}
          style={{ originX: `${x}px`, originY: `${y}px` }}
        />
      ))}
    </motion.svg>
  );
}

function Heartbeat() {
  const d = "M0 22 H128 L140 22 L150 6 L162 40 L174 2 L184 30 L192 22 H420";
  return (
    <svg viewBox="0 0 420 44" className="mt-1 h-7 w-full overflow-visible sm:h-8" preserveAspectRatio="none" aria-hidden>
      <motion.path d={d} fill="none" stroke="#F97316" strokeOpacity="0.35" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ delay: 1.85, duration: 0.8, ease: "easeInOut" }} />
      {/* the bright pulse running along it */}
      <motion.path
        d={d}
        fill="none"
        stroke="#FDBA74"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={{ pathLength: 0.14, pathOffset: 0, opacity: 0 }}
        animate={{ pathOffset: 0.86, opacity: [0, 1, 1, 0] }}
        transition={{ delay: 1.85, duration: 0.95, ease: "easeInOut" }}
      />
    </svg>
  );
}

export default function IntroFilm() {
  const [run, setRun] = useState(0);
  const [show, setShow] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const stage = useRef(null);
  const markRef = useRef(null);
  const textRef = useRef(null);
  const leavingRef = useRef(false);
  const reduced = prefersReducedMotion();

  useEffect(() => {
    let wait;
    const go = () => {
      clearTimeout(wait);
      // waits for the sign-in bottle's celebration, if it asked
      wait = setTimeout(() => {
        setRun((n) => n + 1);
        leavingRef.current = false;
        setLeaving(false);
        setShow(true);
      }, holdMs);
      holdMs = 0;
    };
    window.addEventListener(EVENT, go);
    return () => {
      window.removeEventListener(EVENT, go);
      clearTimeout(wait);
    };
  }, []);

  // The exit: everything collapses into the top bar's logo
  const leave = useRef(null);
  leave.current = async () => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    setLeaving(true);
    const el = stage.current;
    if (!el) return setShow(false);
    if (reduced) {
      await animate(el, { opacity: 0 }, { duration: 0.3 });
      return setShow(false);
    }
    // the dashboard may still be loading: give its logo a moment to appear
    let target = null;
    for (let i = 0; i < 12 && !target; i++) {
      target = [...document.querySelectorAll("[data-brand-logo]")].find((n) => n.getBoundingClientRect().width > 0);
      if (!target) await new Promise((r) => setTimeout(r, 60));
    }
    const mark = markRef.current;
    if (textRef.current) animate(textRef.current, { opacity: 0, x: 24 }, { duration: 0.35, ease: EASE });
    if (!target || !mark) {
      await animate(el, { y: "-100%" }, { duration: 0.85, ease: EASE });
      return setShow(false);
    }
    const t = target.getBoundingClientRect();
    const m = mark.getBoundingClientRect();
    const tx = t.left + t.width / 2;
    const ty = t.top + t.height / 2;
    const scale = Math.min(t.width / m.width, t.height / m.height);
    const R = Math.hypot(Math.max(tx, window.innerWidth - tx), Math.max(ty, window.innerHeight - ty));
    await Promise.all([
      animate(mark, { x: tx - (m.left + m.width / 2), y: ty - (m.top + m.height / 2), scale }, { duration: 0.85, ease: EASE }),
      animate(el, { clipPath: [`circle(${R}px at ${tx}px ${ty}px)`, `circle(${Math.max(t.width, t.height) * 0.7}px at ${tx}px ${ty}px)`] }, { duration: 0.85, ease: EASE }),
    ]);
    await animate(el, { opacity: 0 }, { duration: 0.18 });
    setShow(false);
  };

  useEffect(() => {
    if (!show) return undefined;
    document.documentElement.style.overflow = "hidden";
    const t = setTimeout(() => leave.current(), reduced ? 700 : 2950);
    const skip = () => leave.current();
    window.addEventListener("keydown", skip);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", skip);
    };
  }, [show, run, reduced]);

  return (
    <AnimatePresence onExitComplete={() => (document.documentElement.style.overflow = "")}>
      {show && (
        <motion.div
          key={run}
          ref={stage}
          data-testid="intro-film"
          aria-hidden
          onClick={() => leave.current()}
          className="fixed inset-0 flex cursor-pointer items-center justify-center overflow-hidden"
          style={{ zIndex: 2147483600, background: "radial-gradient(ellipse at 50% 45%, #2a1608 0%, #120b07 45%, #070504 100%)" }}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
        >
          {/* faint dot grid that drifts, for depth */}
          <motion.div
            className="pointer-events-none absolute inset-[-10%]"
            style={{ backgroundImage: "radial-gradient(rgba(251,146,60,0.16) 1px, transparent 1px)", backgroundSize: "26px 26px" }}
            initial={{ opacity: 0, y: 0 }}
            animate={{ opacity: 0.7, y: -26 }}
            transition={{ opacity: { duration: 1 }, y: { duration: 3.2, ease: "linear" } }}
          />

          <div className="relative flex items-center gap-4 px-6 sm:gap-6">
            <Mark markRef={markRef} />
            <div ref={textRef} className="flex flex-col">
              <div className="flex overflow-hidden pb-1 font-sans text-[44px] font-extrabold leading-none tracking-tight sm:text-[68px]" style={{ fontWeight: 800 }}>
                {WORD.map(([ch, part], i) => (
                  <motion.span
                    key={i}
                    className={part === "dava" ? "bg-gradient-to-b from-[#FB923C] to-[#C2410C] bg-clip-text text-transparent" : "text-[#F5F5F4]"}
                    initial={reduced ? false : { y: "105%", rotate: 8 }}
                    animate={{ y: "0%", rotate: 0 }}
                    transition={{ delay: (reduced ? 0 : 1.35) + i * 0.055, duration: 0.6, ease: [0.2, 0.9, 0.3, 1] }}
                    style={{ display: "inline-block", originX: 0, originY: 1 }}
                  >
                    {ch}
                  </motion.span>
                ))}
              </div>
              {!reduced && <Heartbeat />}
              <div className="mt-1 flex font-mono text-[10px] font-medium text-[#D6D3D1] sm:text-xs" aria-label="Smart Pharmacy Software">
                {TAGLINE.split("").map((ch, i) => (
                  <motion.span
                    key={i}
                    initial={reduced ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 0.85, y: 0 }}
                    transition={{ delay: (reduced ? 0 : 2.15) + i * 0.018, duration: 0.3 }}
                    style={{ display: "inline-block", whiteSpace: "pre", letterSpacing: "0.28em" }}
                  >
                    {ch}
                  </motion.span>
                ))}
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
