"use client";

import { animate, createScope, onScroll, stagger, utils } from "animejs";
import { useEffect } from "react";

/**
 * Fades in the children of every `[data-reveal]` group once, as it scrolls into view.
 * Content stays visible without JavaScript and under reduced motion.
 */
export function Reveal() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const scope = createScope().add(() => {
      for (const group of document.querySelectorAll<HTMLElement>("[data-reveal]")) {
        const items = Array.from(group.children) as HTMLElement[];
        utils.set(items, { opacity: 0, translateY: 14 });
        animate(items, {
          opacity: 1,
          translateY: 0,
          duration: 800,
          ease: "outQuart",
          delay: stagger(70),
          autoplay: onScroll({ target: group, enter: "88% top" }),
        });
      }
    });
    return () => scope.revert();
  }, []);
  return null;
}
