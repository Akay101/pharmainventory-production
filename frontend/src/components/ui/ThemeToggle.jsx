import React, { useState, useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Button } from "./button";
import { Sun, Moon } from "lucide-react";
import { useAuth } from "../../App";
import { switchTheme } from "../../lib/themeTransition";

// The sun and moon trade places with a turn, while the page opens the new
// theme as a circle from this button (lib/themeTransition.js)
export function ThemeIcon({ dark, className = "w-5 h-5" }) {
  return (
    <span className="relative flex items-center justify-center">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={dark ? "sun" : "moon"}
          initial={{ rotate: -120, scale: 0.2, opacity: 0 }}
          animate={{ rotate: 0, scale: 1, opacity: 1 }}
          exit={{ rotate: 120, scale: 0.2, opacity: 0 }}
          transition={{ type: "spring", stiffness: 380, damping: 22 }}
          className="flex"
        >
          {dark ? (
            <Sun className={`${className} text-amber-400 drop-shadow-[0_0_8px_rgba(251,191,36,0.4)]`} />
          ) : (
            <Moon className={`${className} text-orange-600 drop-shadow-[0_0_8px_rgba(234,88,12,0.3)]`} />
          )}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

export default function ThemeToggle({ className = "" }) {
  const auth = useAuth();
  const updateSetting = auth?.updateSetting;

  const [isDark, setIsDark] = useState(() => {
    return !document.documentElement.classList.contains("light");
  });

  useEffect(() => {
    const handleClassChange = () => {
      setIsDark(!document.documentElement.classList.contains("light"));
    };

    const observer = new MutationObserver(handleClassChange);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });

    return () => observer.disconnect();
  }, []);

  const toggleTheme = (e) => {
    const nextDark = !isDark;
    const themeVal = nextDark ? "dark" : "light";
    switchTheme(themeVal, e.currentTarget);
    if (updateSetting) {
      updateSetting("theme", themeVal);
    }
  };

  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={toggleTheme}
      className={`relative h-10 w-10 rounded-xl border border-border/80 dark:border-border/60 hover:bg-muted/80 transition-all active:scale-95 shadow-sm ${className}`}
      title={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
      data-testid="theme-toggle-btn"
    >
      <ThemeIcon dark={isDark} />
    </Button>
  );
}
