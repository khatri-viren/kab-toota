"use client";

import { onScroll } from "animejs";
import { useEffect, useRef, useState } from "react";

export type Verdict = { id: string; title: string; body: string; signals: string[] };

/**
 * Pinned verdict stage: a giant word behind a frosted glass card, with a tab bar that fills
 * as you scroll. On narrow screens it becomes a plain stack of cards.
 */
export function VerdictStage({ items }: { items: Verdict[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [fill, setFill] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = onScroll({
      target: el,
      enter: "top top",
      leave: "bottom bottom",
      onUpdate: (self) => {
        const x = self.progress * items.length;
        const i = Math.min(items.length - 1, Math.floor(x));
        setActive(i);
        setFill(Math.min(1, x - i));
      },
    });
    return () => {
      obs.revert();
    };
  }, [items.length]);

  return (
    <div className="vstage" ref={ref} style={{ "--steps": items.length } as React.CSSProperties}>
      <div className="vstage-pin scanlines">
        <p className="vstage-kicker label">Five verdicts, one rule: no guessing</p>

        <div className="vstage-words" aria-hidden="true">
          {items.map((v, i) => (
            <span key={v.id} className="vstage-word" data-on={i === active || undefined}>
              {v.id}
            </span>
          ))}
        </div>

        <div className="vstage-cards">
          {items.map((v, i) => (
            <article key={v.id} className="glass-card" data-on={i === active || undefined}>
              <header className="glass-card-head">
                <span>Kab Toota / Verdicts</span>
                <span>
                  Verdict 0{i + 1}/0{items.length}
                </span>
              </header>
              <p className="glass-card-num">0{i + 1}</p>
              <h3 className="glass-card-title">{v.title}</h3>
              <p className="glass-card-body">{v.body}</p>
              <ul className="glass-card-list">
                {v.signals.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </article>
          ))}
        </div>

        <ol className="vstage-tabs" aria-hidden="true">
          {items.map((v, i) => (
            <li key={v.id} data-on={i === active || undefined}>
              <span
                className="vstage-bar"
                style={{ transform: `scaleX(${i < active ? 1 : i === active ? Math.max(0.04, fill) : 0})` }}
              />
              0{i + 1} {v.id}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
