"use client";

import { animate, onScroll, stagger } from "animejs";
import { useEffect, useRef } from "react";

/** Words brighten in reading order as the paragraph scrolls through the viewport. */
/** With `driven`, the hero lens scrubs the words instead (see HeroLens). */
export function Manifesto({ text, dimFrom, driven }: { text: string; dimFrom?: number; driven?: boolean }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const words = text.split(" ");

  useEffect(() => {
    const el = ref.current;
    if (!el || driven || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const spans = el.querySelectorAll<HTMLElement>(".w");
    const anim = animate(spans, {
      opacity: [0.16, 1],
      duration: 400,
      delay: stagger(60),
      ease: "linear",
      autoplay: onScroll({ target: el, enter: "85% top", leave: "35% bottom", sync: 0.4 }),
    });
    return () => {
      anim.revert();
    };
  }, [driven]);

  return (
    <p className="manifesto-text" ref={ref}>
      {words.map((w, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static text, order never changes
        <span key={i} className={dimFrom !== undefined && i >= dimFrom ? "w w-dim" : "w"}>
          {w}{" "}
        </span>
      ))}
    </p>
  );
}
