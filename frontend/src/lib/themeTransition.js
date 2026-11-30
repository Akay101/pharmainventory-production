// Switching light and dark as a moment, not a flash. The new theme opens as a
// circle from the button that was pressed (or the middle of the screen) and
// settles from a slight zoom, while the old theme sinks back and dims.
// Browsers without view transitions, and reduced motion, just switch.

const isDark = () => !document.documentElement.classList.contains("light");

function apply(dark) {
  document.documentElement.classList.toggle("light", !dark);
  try {
    localStorage.setItem("theme", dark ? "dark" : "light");
  } catch {
    /* private mode */
  }
}

let running = null;
let pending = null; // the theme a running switch is heading to

// theme: "dark" | "light"; from: the element pressed, or a { x, y } point
export function switchTheme(theme, from) {
  const dark = theme === "dark";
  // Already there, or already on the way (the toggle and the saved setting both ask)
  if (pending ? pending === theme : dark === isDark()) return Promise.resolve();
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (!document.startViewTransition || reduced || document.visibilityState !== "visible") {
    apply(dark);
    return Promise.resolve();
  }
  running?.skipTransition?.();

  let x = window.innerWidth / 2;
  let y = window.innerHeight / 2;
  if (from?.getBoundingClientRect) {
    const r = from.getBoundingClientRect();
    x = r.left + r.width / 2;
    y = r.top + r.height / 2;
  } else if (from && typeof from.x === "number") {
    ({ x, y } = from);
  }
  const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  const root = document.documentElement;
  root.style.setProperty("--tt-x", `${x}px`);
  root.style.setProperty("--tt-y", `${y}px`);
  root.dataset.themeSwitch = dark ? "to-dark" : "to-light";

  pending = theme;
  const t = document.startViewTransition(() => apply(dark));
  running = t;
  t.ready
    .then(() => {
      const ease = "cubic-bezier(0.7, 0, 0.2, 1)";
      root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`], transform: ["scale(1.035)", "scale(1)"] },
        { duration: 760, easing: ease, pseudoElement: "::view-transition-new(root)" }
      );
      root.animate({ transform: ["scale(1)", "scale(0.965)"], opacity: [1, 0.6] }, { duration: 760, easing: ease, pseudoElement: "::view-transition-old(root)" });
    })
    .catch(() => {});
  return t.finished
    .catch(() => {})
    .finally(() => {
      if (running === t) {
        running = null;
        pending = null;
      }
      delete root.dataset.themeSwitch;
    });
}
