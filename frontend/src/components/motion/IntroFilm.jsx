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
// pharmacy: { name, logo_url } of the shop just signed into (optional)
export function playIntro(pharmacy) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { pharmacy: pharmacy || null } }));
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
const TAGLINE = "PHARMACY MANAGEMENT SIMPLIFIED";

function Mark() {
  return (
    <motion.svg viewBox="0 0 393 468" className="h-[118px] w-auto overflow-visible sm:h-[150px]" aria-hidden initial={false}>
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

// The stage follows the theme: warm off-white in light, warm near-black in dark
const STAGE = {
  light: {
    bg: "radial-gradient(ellipse at 50% 45%, #FFFFFF 0%, #FBF5EE 48%, #F1E6DA 100%)",
    dots: "rgba(234,88,12,0.13)",
    desk: "#1C1917",
    tag: "#57534E",
    name: "#1C1917",
    sub: "#78716C",
  },
  dark: {
    bg: "radial-gradient(ellipse at 50% 45%, #2a1608 0%, #120b07 45%, #070504 100%)",
    dots: "rgba(251,146,60,0.16)",
    desk: "#F5F5F4",
    tag: "#D6D3D1",
    name: "#FAFAF9",
    sub: "#A8A29E",
  },
};

// Brand part ends here; with a pharmacy logo the flip follows, then the exit
const BRAND_MS = 2600;
const SHOP_HOLD_MS = 1250;

const loadImage = (src) =>
  new Promise((resolve) => {
    if (!src) return resolve(false);
    const img = new Image();
    const t = setTimeout(() => resolve(false), 2500);
    img.onload = () => {
      clearTimeout(t);
      resolve(true);
    };
    img.onerror = () => {
      clearTimeout(t);
      resolve(false);
    };
    img.src = src;
  });

export default function IntroFilm() {
  const [run, setRun] = useState(0);
  const [show, setShow] = useState(false);
  const [face, setFace] = useState("brand"); // brand | shop
  const [shop, setShop] = useState(null); // { name, logo }
  const [tone, setTone] = useState(STAGE.light);
  const stage = useRef(null);
  const markRef = useRef(null); // what flies to the top bar's logo
  const flipRef = useRef(null); // turns over to the pharmacy's logo
  const textRef = useRef(null); // what flies to the top bar's name
  const textFlipRef = useRef(null);
  const shopNameRef = useRef(null);
  const leavingRef = useRef(false);
  const shopReady = useRef(null);
  const reduced = prefersReducedMotion();

  useEffect(() => {
    let wait;
    const go = (e) => {
      clearTimeout(wait);
      const pharmacy = e?.detail?.pharmacy;
      // the pharmacy's own logo is fetched while the brand part plays
      shopReady.current = pharmacy?.logo_url ? loadImage(pharmacy.logo_url).then((ok) => (ok ? { name: pharmacy.name || "", logo: pharmacy.logo_url } : null)) : Promise.resolve(null);
      // waits for the sign-in bottle's celebration, if it asked
      wait = setTimeout(() => {
        setTone(document.documentElement.classList.contains("light") ? STAGE.light : STAGE.dark);
        setFace("brand");
        setShop(null);
        setRun((n) => n + 1);
        leavingRef.current = false;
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

  // DavaDesk turns over, like a card, to the pharmacy's logo and name
  const flipToShop = async (info) => {
    const card = flipRef.current;
    const words = textFlipRef.current;
    if (!card || !words) return;
    await Promise.all([
      animate(card, { rotateY: 90 }, { duration: 0.32, ease: [0.55, 0, 1, 0.45] }),
      animate(words, { rotateX: -90, opacity: 0 }, { duration: 0.32, ease: [0.55, 0, 1, 0.45] }),
    ]);
    setShop(info);
    setFace("shop");
    await new Promise((r) => requestAnimationFrame(() => r()));
    await Promise.all([
      animate(card, { rotateY: [-90, 0] }, { type: "spring", stiffness: 210, damping: 16 }),
      animate(words, { rotateX: [90, 0], opacity: [0, 1] }, { type: "spring", stiffness: 210, damping: 18 }),
    ]);
  };

  // Lands a piece on its place in the top bar
  // fit "text": the name inside `el` (measure) lands left-aligned on the target,
  // scaled to its line height; el scales about its own left middle
  const flyTo = (el, target, { fit = "contain", measure } = {}) => {
    const t = target.getBoundingClientRect();
    const e = el.getBoundingClientRect();
    if (fit === "text" && measure) {
      el.style.transformOrigin = "0% 50%";
      const m = measure.getBoundingClientRect();
      const scale = t.height / m.height;
      const eCy = e.top + e.height / 2;
      const landedCy = eCy + (m.top + m.height / 2 - eCy) * scale;
      return animate(el, { x: t.left - (e.left + (m.left - e.left) * scale), y: t.top + t.height / 2 - landedCy, scale }, { duration: 0.85, ease: EASE });
    }
    const scale = Math.min(t.width / e.width, t.height / e.height);
    return animate(el, { x: t.left + t.width / 2 - (e.left + e.width / 2), y: t.top + t.height / 2 - (e.top + e.height / 2), scale }, { duration: 0.85, ease: EASE });
  };

  // The exit: everything collapses into the top bar's logo
  const leave = useRef(null);
  leave.current = async () => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    const el = stage.current;
    if (!el) return setShow(false);
    if (reduced) {
      await animate(el, { opacity: 0 }, { duration: 0.3 });
      return setShow(false);
    }
    // the dashboard may still be loading: give its logo a moment to appear
    const visible = (sel) => [...document.querySelectorAll(sel)].find((n) => n.getBoundingClientRect().width > 0);
    let target = null;
    for (let i = 0; i < 12 && !target; i++) {
      target = visible("[data-brand-logo]");
      if (!target) await new Promise((r) => setTimeout(r, 60));
    }
    const nameTarget = visible("[data-brand-name]");
    const mark = markRef.current;
    const text = textRef.current;
    if (!target || !mark) {
      await animate(el, { y: "-100%" }, { duration: 0.85, ease: EASE });
      return setShow(false);
    }
    const t = target.getBoundingClientRect();
    const tx = t.left + t.width / 2;
    const ty = t.top + t.height / 2;
    const R = Math.hypot(Math.max(tx, window.innerWidth - tx), Math.max(ty, window.innerHeight - ty));
    // the name rides along into the top bar when it's the pharmacy's; otherwise it bows out
    let textMove = null;
    if (text && nameTarget && face === "shop") textMove = flyTo(text, nameTarget, { fit: "text", measure: shopNameRef.current });
    else if (text) textMove = animate(text, { opacity: 0, x: 24 }, { duration: 0.35, ease: EASE });
    await Promise.all([
      flyTo(mark, target),
      textMove,
      animate(el, { clipPath: [`circle(${R}px at ${tx}px ${ty}px)`, `circle(${Math.max(t.width, t.height) * 0.7}px at ${tx}px ${ty}px)`] }, { duration: 0.85, ease: EASE }),
    ]);
    await animate(el, { opacity: 0 }, { duration: 0.18 });
    setShow(false);
  };

  useEffect(() => {
    if (!show) return undefined;
    document.documentElement.style.overflow = "hidden";
    let alive = true;
    let t;
    const timeline = async () => {
      await new Promise((r) => (t = setTimeout(r, reduced ? 600 : BRAND_MS)));
      if (!alive || leavingRef.current) return;
      const info = await shopReady.current;
      if (!alive || leavingRef.current) return;
      if (info && !reduced) {
        await flipToShop(info);
        await new Promise((r) => (t = setTimeout(r, SHOP_HOLD_MS)));
        if (!alive) return;
      } else if (!reduced) {
        await new Promise((r) => (t = setTimeout(r, 350)));
      }
      if (alive) leave.current();
    };
    timeline();
    const skip = () => leave.current();
    window.addEventListener("keydown", skip);
    return () => {
      alive = false;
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
          data-face={face}
          aria-hidden
          onClick={() => leave.current()}
          className="fixed inset-0 flex cursor-pointer items-center justify-center overflow-hidden"
          style={{ zIndex: 2147483600, background: tone.bg }}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
        >
          {/* faint dot grid that drifts, for depth */}
          <motion.div
            className="pointer-events-none absolute inset-[-10%]"
            style={{ backgroundImage: `radial-gradient(${tone.dots} 1px, transparent 1px)`, backgroundSize: "26px 26px" }}
            initial={{ opacity: 0, y: 0 }}
            animate={{ opacity: 0.7, y: -40 }}
            transition={{ opacity: { duration: 1 }, y: { duration: 5, ease: "linear" } }}
          />

          <div className="relative flex items-center gap-4 px-6 sm:gap-6" style={{ perspective: 900 }}>
            {/* the mark turns over to the pharmacy's logo */}
            <div ref={markRef} className="relative shrink-0">
              <div ref={flipRef} style={{ transformStyle: "preserve-3d" }}>
                {face === "brand" ? (
                  <Mark />
                ) : (
                  <div className="relative flex h-[118px] w-[118px] items-center justify-center sm:h-[150px] sm:w-[150px]">
                    <div className="absolute -inset-6 rounded-full" style={{ background: "radial-gradient(circle, rgba(251,146,60,0.35) 0%, transparent 70%)" }} />
                    <img src={shop?.logo} alt="" className="relative h-full w-full rounded-[28%] object-cover shadow-xl ring-4 ring-white/80" />
                  </div>
                )}
              </div>
            </div>

            <div ref={textRef} className="flex min-w-0 flex-col" style={{ perspective: 600 }}>
              <div ref={textFlipRef} style={{ transformStyle: "preserve-3d", originY: 0.5 }}>
                {face === "brand" ? (
                  <>
                    <div className="flex overflow-hidden pb-1 font-sans text-[44px] font-extrabold leading-none tracking-tight sm:text-[68px]" style={{ fontWeight: 800 }}>
                      {WORD.map(([ch, part], i) => (
                        <motion.span
                          key={i}
                          className={part === "dava" ? "bg-gradient-to-b from-[#FB923C] to-[#C2410C] bg-clip-text text-transparent" : ""}
                          initial={reduced ? false : { y: "105%", rotate: 8 }}
                          animate={{ y: "0%", rotate: 0 }}
                          transition={{ delay: (reduced ? 0 : 1.35) + i * 0.055, duration: 0.6, ease: [0.2, 0.9, 0.3, 1] }}
                          style={{ display: "inline-block", originX: 0, originY: 1, color: part === "desk" ? tone.desk : undefined }}
                        >
                          {ch}
                        </motion.span>
                      ))}
                    </div>
                    {!reduced && <Heartbeat />}
                    <div className="mt-1 flex font-mono text-[10px] font-medium sm:text-xs" style={{ color: tone.tag }} aria-label="Pharmacy Management Simplified">
                      {TAGLINE.split("").map((ch, i) => (
                        <motion.span
                          key={i}
                          initial={reduced ? false : { opacity: 0, y: 6 }}
                          animate={{ opacity: 0.85, y: 0 }}
                          transition={{ delay: (reduced ? 0 : 2.0) + i * 0.016, duration: 0.3 }}
                          style={{ display: "inline-block", whiteSpace: "pre", letterSpacing: "0.24em" }}
                        >
                          {ch}
                        </motion.span>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="flex min-w-0 flex-col">
                    <span ref={shopNameRef} className="max-w-[62vw] truncate font-sans text-[34px] font-extrabold leading-tight tracking-tight sm:text-[54px]" style={{ color: tone.name, fontWeight: 800 }}>
                      {shop?.name}
                    </span>
                    <span className="mt-1 flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase sm:text-xs" style={{ color: tone.sub, letterSpacing: "0.22em" }}>
                      <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#F97316]" /> on DavaDesk
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
