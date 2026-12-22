"use client";

import { onScroll } from "animejs";
import { useEffect, useRef, useState } from "react";
import { Helix3D } from "./Helix3D";

export type Step = { tag: string; name: string; body: string; meta: string };

/**
 * Pinned on wide screens: scrolling steps through the five agents while the diagram on the
 * right redraws for each one. On narrow screens it is a plain list with every step visible.
 */
export function NightShift({ steps }: { steps: Step[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = onScroll({
      target: el,
      enter: "top top",
      leave: "bottom bottom",
      onUpdate: (self) => {
        setActive(Math.min(steps.length - 1, Math.floor(self.progress * steps.length)));
      },
    });
    return () => {
      obs.revert();
    };
  }, [steps.length]);

  return (
    <div className="shift" ref={ref} style={{ "--steps": steps.length } as React.CSSProperties}>
      <div className="shift-stage">
        <div className="shift-copy">
          <p className="label">How it works</p>
          <h2 className="h2" id="shift-title">
            Five agents.
            <br />
            One night.
          </h2>
          <ol className="steps">
            {steps.map((s, i) => (
              <li key={s.name} className="step" data-active={i === active || undefined}>
                <span className="step-tag label">
                  0{i + 1} · {s.tag}
                </span>
                <div>
                  <h3 className="step-name">{s.name}</h3>
                  <p className="step-body">{s.body}</p>
                  <p className="step-meta">{s.meta}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>

        <figure className="shift-figure" aria-hidden="true">
          <Helix3D step={active} />
          <figcaption className="figure-note">
            {steps[active].tag} · step {active + 1} of {steps.length} · illustrative
          </figcaption>
        </figure>
      </div>
    </div>
  );
}
