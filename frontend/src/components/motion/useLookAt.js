import { useEffect, useRef, useState } from "react";
import { useMotionValue, useSpring } from "framer-motion";

// Where a character's eyes point: -1..1 on each axis, sprung so they glide.
// They follow the pointer anywhere on the page, or `target()` when it returns a
// point ({ x, y } in viewport pixels), e.g. the caret of the field being typed in.
export function useLookAt(ref, { target, reach = 220, stiffness = 220, damping = 22 } = {}) {
  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const x = useSpring(rawX, { stiffness, damping, mass: 0.6 });
  const y = useSpring(rawY, { stiffness, damping, mass: 0.6 });
  const pointer = useRef(null);
  const targetRef = useRef(target);
  targetRef.current = target;

  useEffect(() => {
    let frame = 0;
    const aim = () => {
      frame = 0;
      const el = ref.current;
      if (!el) return;
      const p = targetRef.current?.() || pointer.current;
      if (!p) return;
      const r = el.getBoundingClientRect();
      const dx = p.x - (r.left + r.width / 2);
      const dy = p.y - (r.top + r.height / 2);
      const d = Math.hypot(dx, dy) || 1;
      // Far away still looks that way, but never past the edge of the eye
      const k = Math.min(1, d / reach);
      rawX.set((dx / d) * k);
      rawY.set((dy / d) * k);
    };
    const queue = () => {
      if (!frame) frame = requestAnimationFrame(aim);
    };
    const onMove = (e) => {
      pointer.current = { x: e.clientX, y: e.clientY };
      queue();
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    // A target (like a caret) moves without the pointer: check it often
    const t = setInterval(() => targetRef.current && queue(), 80);
    return () => {
      window.removeEventListener("pointermove", onMove);
      clearInterval(t);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [ref, reach, rawX, rawY]);

  return { x, y };
}

// A natural blink every few seconds (sometimes twice)
export function useBlink(enabled = true) {
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    if (!enabled) return undefined;
    let t;
    const schedule = () => {
      t = setTimeout(() => {
        setClosed(true);
        t = setTimeout(() => {
          setClosed(false);
          if (Math.random() < 0.25) {
            t = setTimeout(() => {
              setClosed(true);
              t = setTimeout(() => {
                setClosed(false);
                schedule();
              }, 110);
            }, 160);
          } else schedule();
        }, 120);
      }, 2200 + Math.random() * 3800);
    };
    schedule();
    return () => clearTimeout(t);
  }, [enabled]);
  return closed;
}

// No pointer or key activity for `ms`: true (for a dozing face)
// ms 0 = never dozes
export function useIdle(ms = 15000) {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    if (!ms) return undefined;
    let t;
    const wake = () => {
      setIdle(false);
      clearTimeout(t);
      t = setTimeout(() => setIdle(true), ms);
    };
    wake();
    const events = ["pointermove", "keydown", "pointerdown", "wheel"];
    events.forEach((e) => window.addEventListener(e, wake, { passive: true }));
    return () => {
      clearTimeout(t);
      events.forEach((e) => window.removeEventListener(e, wake));
    };
  }, [ms]);
  return idle;
}

export const prefersReducedMotion = () =>
  typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

// The caret position of a text input, in viewport pixels (for eyes to read along)
let measureCanvas;
export function caretPoint(input) {
  if (!input) return null;
  const r = input.getBoundingClientRect();
  const cs = getComputedStyle(input);
  measureCanvas = measureCanvas || document.createElement("canvas");
  const ctx = measureCanvas.getContext("2d");
  ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const text = input.type === "password" ? "•".repeat(input.value.length) : input.value.slice(0, input.selectionEnd ?? input.value.length);
  const w = ctx.measureText(text).width;
  const left = r.left + parseFloat(cs.paddingLeft || 0) - input.scrollLeft;
  return { x: Math.min(r.right - 8, left + w), y: r.top + r.height / 2 };
}
