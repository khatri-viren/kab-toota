"use client";

import { animate, onScroll } from "animejs";
import { useEffect, useRef } from "react";

type Stat = { value: number; decimals?: number; suffix?: string; label: string };

/** Counts each figure up once when the row scrolls into view. Final values are in the HTML. */
export function Stats({ items }: { items: Stat[] }) {
  const ref = useRef<HTMLDListElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const nodes = Array.from(el.querySelectorAll<HTMLElement>("[data-value]"));
    const counters = nodes.map((n) => ({ n, v: 0, to: Number(n.dataset.value), d: Number(n.dataset.decimals) }));
    for (const c of counters) c.n.textContent = (0).toFixed(c.d);
    const anim = animate(counters, {
      v: (c: unknown) => (c as { to: number }).to,
      duration: 1600,
      ease: "outExpo",
      autoplay: onScroll({ target: el, enter: "85% top" }),
      onUpdate: () => {
        for (const c of counters) c.n.textContent = c.v.toFixed(c.d);
      },
    });
    return () => {
      anim.revert();
      for (const c of counters) c.n.textContent = c.to.toFixed(c.d);
    };
  }, []);

  return (
    <dl className="stats" ref={ref}>
      {items.map((s) => (
        <div className="stat" key={s.label}>
          <dt className="label">{s.label}</dt>
          <dd>
            <span data-value={s.value} data-decimals={s.decimals ?? 0}>
              {s.value.toFixed(s.decimals ?? 0)}
            </span>
            {s.suffix && <span className="stat-suffix">{s.suffix}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}
