import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useTransform } from "framer-motion";
import { useBlink, useIdle, useLookAt, prefersReducedMotion } from "../motion/useLookAt";

// DavaDesk AI as a living orb: a warm orange sphere with a violet rim and a
// slow sheen. Its face slides across the sphere to look at the pointer (so it
// reads as turning its head), it blinks, looks down at the message box while you
// type, rolls its eyes up and spins its sheen while thinking, beams when a reply
// lands or when poked, and dozes off when the page is left alone.
//
// mood (optional, otherwise it decides): idle | listening | thinking | happy
// interactive={false} draws it as a plain span (inside another button)
export default function AssistantFace({ size = 96, mood: moodProp, lookTarget, onClick, className = "", title, interactive = true }) {
  const ref = useRef(null);
  const reduced = prefersReducedMotion();
  const idle = useIdle(20000);
  const [poked, setPoked] = useState(false);
  const mood = poked ? "happy" : moodProp || (idle ? "sleepy" : "idle");
  const open = mood === "idle" || mood === "listening";
  const blink = useBlink(open && !reduced);
  const look = useLookAt(ref, { target: mood === "listening" ? lookTarget : undefined, reach: size * 3 });

  // the face pans across the sphere; looking sideways squeezes it a little
  const faceX = useTransform(look.x, (v) => v * size * 0.16);
  const faceY = useTransform(look.y, (v) => v * size * 0.12);
  const squeeze = useTransform(look.x, (v) => 1 - Math.abs(v) * 0.14);

  useEffect(() => {
    if (!poked) return undefined;
    const t = setTimeout(() => setPoked(false), 1100);
    return () => clearTimeout(t);
  }, [poked]);

  const eyeW = size * 0.11;
  const eyeH = size * 0.2;
  const gap = size * 0.13;

  const thinking = mood === "thinking";
  const fixed = thinking ? { x: size * 0.1, y: -size * 0.12 } : mood === "sleepy" ? { x: 0, y: size * 0.06 } : null;

  const Root = interactive ? motion.button : motion.span;
  const press = interactive
    ? {
        type: "button",
        title,
        "aria-label": title || "DavaDesk AI",
        onClick: (e) => {
          setPoked(true);
          onClick?.(e);
        },
        whileHover: reduced ? undefined : { scale: 1.05 },
        whileTap: reduced ? undefined : { scale: 0.9 },
      }
    : { "aria-hidden": true };
  return (
    <Root
      ref={ref}
      {...press}
      className={`relative block shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-primary ${className}`}
      style={{ width: size, height: size }}
      data-testid="assistant-face"
      data-mood={mood}
    >
      {/* halo */}
      <motion.span
        aria-hidden
        className="pointer-events-none absolute -inset-[18%] rounded-full"
        style={{ background: "radial-gradient(circle, rgba(249,115,22,0.35) 0%, rgba(139,92,246,0.18) 45%, transparent 70%)" }}
        animate={reduced ? undefined : { scale: thinking ? [1, 1.15, 1] : [1, 1.06, 1], opacity: mood === "sleepy" ? 0.4 : 1 }}
        transition={{ duration: thinking ? 1.1 : 3.2, repeat: Infinity, ease: "easeInOut" }}
      />
      {/* the sphere */}
      <span
        aria-hidden
        className="absolute inset-0 overflow-hidden rounded-full"
        style={{
          background: "radial-gradient(circle at 34% 28%, #FFE8D1 0%, #FDBA74 18%, #F97316 48%, #C2410C 78%, #6D28D9 100%)",
          boxShadow: `inset ${-size * 0.06}px ${-size * 0.08}px ${size * 0.18}px rgba(76,29,149,0.45), inset ${size * 0.04}px ${size * 0.05}px ${size * 0.1}px rgba(255,255,255,0.35), 0 ${size * 0.08}px ${size * 0.25}px rgba(249,115,22,0.35)`,
        }}
      >
        {/* slow sheen, fast while thinking */}
        {!reduced && (
          <motion.span
            className="absolute -inset-1/4"
            style={{ background: "conic-gradient(from 0deg, transparent 0deg, rgba(255,255,255,0.28) 40deg, transparent 90deg, transparent 200deg, rgba(196,181,253,0.25) 240deg, transparent 290deg)" }}
            animate={{ rotate: 360 }}
            transition={{ duration: thinking ? 1.4 : 9, repeat: Infinity, ease: "linear" }}
          />
        )}
        {/* specular highlight */}
        <span className="absolute rounded-full bg-white/70" style={{ left: "22%", top: "16%", width: "18%", height: "11%", transform: "rotate(-28deg)" }} />
      </span>

      {/* orbiting electron while thinking */}
      <AnimatePresence>
        {thinking && !reduced && (
          <motion.span
            aria-hidden
            className="pointer-events-none absolute inset-[-14%]"
            initial={{ opacity: 0, rotate: 0 }}
            animate={{ opacity: 1, rotate: 360 }}
            exit={{ opacity: 0 }}
            transition={{ rotate: { duration: 1.2, repeat: Infinity, ease: "linear" }, opacity: { duration: 0.2 } }}
          >
            <span className="absolute left-1/2 top-0 h-[10%] w-[10%] -translate-x-1/2 rounded-full bg-white shadow-[0_0_10px_rgba(255,255,255,0.9)]" />
          </motion.span>
        )}
      </AnimatePresence>

      {/* the face */}
      <motion.span
        aria-hidden
        className="absolute inset-0 flex items-center justify-center"
        style={fixed || reduced ? undefined : { x: faceX, y: faceY, scaleX: squeeze }}
        animate={fixed ? { x: fixed.x, y: fixed.y } : undefined}
        transition={{ type: "spring", stiffness: 200, damping: 20 }}
      >
        <span className="relative flex items-center" style={{ gap }}>
          {[0, 1].map((i) => (
            <span key={i} className="relative flex items-center justify-center" style={{ width: eyeW, height: eyeH }}>
              {mood === "happy" ? (
                <svg viewBox="0 0 10 10" className="absolute inset-0 h-full w-full overflow-visible">
                  <path d="M 1 7 Q 5 0 9 7" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
                </svg>
              ) : mood === "sleepy" ? (
                <span className="absolute left-0 right-0 top-1/2 rounded-full bg-white/90" style={{ height: Math.max(2, size * 0.025) }} />
              ) : (
                <motion.span
                  className="absolute inset-0 rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.6)]"
                  animate={{ scaleY: blink ? 0.1 : thinking ? 0.55 : mood === "listening" ? 1.08 : 1, y: thinking ? -size * 0.02 : 0 }}
                  transition={{ duration: blink ? 0.06 : 0.15 }}
                />
              )}
            </span>
          ))}
          {/* a smile only when happy or listening */}
          <AnimatePresence>
            {(mood === "happy" || mood === "listening") && (
              <motion.svg
                viewBox="0 0 20 10"
                className="absolute left-1/2 -translate-x-1/2"
                style={{ top: eyeH * 1.05, width: size * 0.16 }}
                initial={{ opacity: 0, scale: 0.4 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.4 }}
              >
                <path d="M 3 3 Q 10 10 17 3" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
              </motion.svg>
            )}
          </AnimatePresence>
        </span>
      </motion.span>

      {/* dozing */}
      <AnimatePresence>
        {mood === "sleepy" && !reduced && (
          <motion.span aria-hidden className="pointer-events-none absolute -right-[8%] -top-[14%] font-extrabold text-orange-400" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            {[0, 1].map((i) => (
              <motion.span
                key={i}
                className="absolute"
                style={{ fontSize: size * (0.14 + i * 0.06), left: i * size * 0.1, top: -i * size * 0.12 }}
                animate={{ y: [-0, -size * 0.12], opacity: [0, 1, 0] }}
                transition={{ duration: 2.2, repeat: Infinity, delay: i * 0.7 }}
              >
                z
              </motion.span>
            ))}
          </motion.span>
        )}
      </AnimatePresence>
    </Root>
  );
}
