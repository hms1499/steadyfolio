"use client";

import { useSyncExternalStore } from "react";

const media = () => window.matchMedia("(prefers-color-scheme: dark)");
const isDark = () => (document.documentElement.dataset.theme ?? (media().matches ? "dark" : "light")) === "dark";
function subscribe(onChange: () => void) {
  const m = media();
  m.addEventListener("change", onChange);
  window.addEventListener("themechange", onChange);
  return () => { m.removeEventListener("change", onChange); window.removeEventListener("themechange", onChange); };
}

/** Light/dark switch. The choice is stored and applied before paint by the script in app/layout.tsx. */
export default function ThemeToggle() {
  const dark = useSyncExternalStore(subscribe, isDark, () => false);
  const toggle = () => {
    const next = isDark() ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("theme", next); } catch { /* storage blocked: the switch still works for this visit */ }
    window.dispatchEvent(new Event("themechange"));
  };
  return (
    <button type="button" className="theme" aria-pressed={dark} aria-label="Dark mode" onClick={toggle}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" aria-hidden="true">
        {dark
          ? <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>
          : <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z" />}
      </svg>
    </button>
  );
}
