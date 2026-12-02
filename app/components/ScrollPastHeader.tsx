"use client";

import { useEffect, useRef } from "react";

/**
 * Scrolls the viewport right past the global site <Header /> on mount so
 * utility / full-screen pages (Recommendations, Currency) open directly into
 * the interactive view while still letting the user scroll up for navigation.
 */
export default function ScrollPastHeader() {
  const anchorRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = anchorRef.current;
    if (!el) return;

    const raf = requestAnimationFrame(() => {
      if (window.scrollY > 10) return;
      const top = el.getBoundingClientRect().top + window.scrollY;
      if (top > 0) {
        window.scrollTo({ top, behavior: "instant" as ScrollBehavior });
      }
    });

    return () => cancelAnimationFrame(raf);
  }, []);

  return <div ref={anchorRef} aria-hidden="true" className="h-0 w-full" />;
}
