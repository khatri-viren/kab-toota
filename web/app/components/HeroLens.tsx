"use client";

import { useEffect, useRef } from "react";

/*
 * A glass lens that carries the hero into the next section.
 *   hover  - a small rounded rectangle follows the cursor and magnifies what is under it:
 *            the headline and copy (an inert clone of the DOM) and the bisect scene (mirrored
 *            from its WebGL canvas every frame). Fine pointers only.
 *   scroll - the lens grows until it fills the screen. Through it the next section (the
 *            manifesto, a real sibling of the hero, clipped to the lens) comes into view, then
 *            its words light up in reading order before the page moves on.
 * The pinned behaviour is switched on here (".is-lens"); without it, or under reduced motion,
 * the manifesto is an ordinary section below the hero.
 */

const ZOOM = 1.6;
const SMALL = { w: 260, h: 230, r: 56 };

const sm = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export function HeroLens({ caption }: { caption?: string }) {
  const lensRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const mirrorRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const lens = lensRef.current;
    const inner = innerRef.current;
    const mirror = mirrorRef.current;
    const hero = lens?.closest<HTMLElement>(".hero");
    const pin = hero?.closest<HTMLElement>(".hero-pin");
    const stage = pin?.querySelector<HTMLElement>(".lens-stage");
    if (!lens || !inner || !mirror || !hero || !pin || !stage) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)").matches;

    pin.classList.add("is-lens");
    const words = Array.from(stage.querySelectorAll<HTMLElement>(".w"));

    // Inert copy of the hero text, laid out exactly like the real one.
    const copy = hero.querySelector<HTMLElement>(".hero-copy");
    let clone: HTMLElement | null = null;
    if (copy && fine) {
      clone = copy.cloneNode(true) as HTMLElement;
      for (const n of [clone, ...clone.querySelectorAll("[id]")]) n.removeAttribute("id");
      clone.setAttribute("inert", "");
      inner.appendChild(clone);
    }
    const ctx = mirror.getContext("2d");

    // Last cursor position on screen. It stays put while the page scrolls.
    const ptr = { cx: -1, cy: -1 };
    const pos = { x: 0, y: 0, ready: false };
    let hover = 0;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" && e.pointerType !== "pen") return;
      ptr.cx = e.clientX;
      ptr.cy = e.clientY;
    };
    window.addEventListener("pointermove", onMove, { passive: true });

    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const r = hero.getBoundingClientRect();
      const pr = pin.getBoundingClientRect();
      const vw = document.documentElement.clientWidth;
      const vh = window.innerHeight;

      // Progress through the pinned stretch: 0 at the top, 1 when the page moves on.
      const p = Math.min(1, Math.max(0, -pr.top / Math.max(1, pr.height - vh)));
      const grow = sm(0.02, 0.32, p);

      const inside = fine && ptr.cx >= 0 && ptr.cy >= r.top && ptr.cy <= r.bottom && p < 0.02;
      hover += ((inside ? 1 : 0) - hover) * (1 - 0.002 ** dt);

      // Follow the cursor (or start from the centre), drifting to the centre as it grows.
      const tx = ptr.cx >= 0 ? ptr.cx : vw / 2;
      const ty = ptr.cy >= 0 ? ptr.cy : vh / 2;
      if (!pos.ready) {
        pos.x = tx;
        pos.y = ty;
        pos.ready = true;
      }
      const k = 1 - 0.0005 ** dt;
      pos.x += (tx - pos.x) * k;
      pos.y += (ty - pos.y) * k;
      const g = grow * grow * (3 - 2 * grow);
      const cx = mix(pos.x, vw / 2, g);
      const cy = mix(pos.y, vh / 2, g);
      const w = mix(SMALL.w, vw, g);
      const h = mix(SMALL.h, vh, g);
      const rad = mix(SMALL.r, 0, g);
      const shown = Math.max(hover, sm(0, 0.04, grow));

      // The glass frame: solid while small, clear as it opens, gone once it fills the screen.
      const glass = 1 - sm(0.1, 0.26, p);
      const frameAlpha = shown * (1 - sm(0.28, 0.34, p));
      lens.style.width = `${w}px`;
      lens.style.height = `${h}px`;
      lens.style.borderRadius = `${rad}px`;
      lens.style.backgroundColor = `rgb(5 5 5 / ${glass.toFixed(3)})`;
      lens.style.opacity = frameAlpha.toFixed(3);
      lens.style.visibility = frameAlpha < 0.005 ? "hidden" : "visible";
      lens.style.transform = `translate3d(${cx - w / 2}px, ${cy - h / 2}px, 0) scale(${(0.85 + 0.15 * Math.min(1, shown + g)).toFixed(3)})`;

      // The next section, visible only through the lens.
      if (shown < 0.01 && g < 0.001) {
        stage.style.clipPath = "inset(50% 50% 50% 50%)";
      } else {
        const t = Math.max(0, cy - h / 2);
        const l = Math.max(0, cx - w / 2);
        const b = Math.max(0, vh - (cy + h / 2));
        const rr = Math.max(0, vw - (cx + w / 2));
        stage.style.clipPath = `inset(${t.toFixed(1)}px ${rr.toFixed(1)}px ${b.toFixed(1)}px ${l.toFixed(1)}px round ${rad.toFixed(1)}px)`;
      }

      // Words light up in reading order once the lens has filled the screen.
      const q = sm(0.38, 0.9, p);
      const n = words.length;
      for (let i = 0; i < n; i++) {
        const a = Math.min(1, Math.max(0, (q * (n + 4) - i) / 4));
        words[i].style.opacity = (0.16 + 0.84 * a).toFixed(3);
      }

      // Magnified view while the lens is small.
      const zoomOn = 1 - sm(0.06, 0.2, p);
      inner.style.opacity = zoomOn.toFixed(3);
      if (fine && frameAlpha > 0.005 && zoomOn > 0.01) {
        const hx = cx - r.left;
        const hy = cy - r.top;
        inner.style.width = `${r.width}px`;
        inner.style.height = `${r.height}px`;
        inner.style.transform = `translate3d(${w / 2 - hx * ZOOM}px, ${h / 2 - hy * ZOOM}px, 0) scale(${ZOOM})`;
        const src = hero.querySelector<HTMLCanvasElement>(".field canvas");
        if (src && ctx && src.width > 0) {
          if (mirror.width !== src.width || mirror.height !== src.height) {
            mirror.width = src.width;
            mirror.height = src.height;
          }
          ctx.clearRect(0, 0, mirror.width, mirror.height);
          ctx.drawImage(src, 0, 0);
        }
      }
      raf = requestAnimationFrame(frame);
    };

    let on = false;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting && !on) {
        on = true;
        last = performance.now();
        raf = requestAnimationFrame(frame);
      } else if (!e.isIntersecting && on) {
        on = false;
        cancelAnimationFrame(raf);
        hover = 0;
        lens.style.opacity = "0";
        lens.style.visibility = "hidden";
      }
    });
    io.observe(pin);

    return () => {
      on = false;
      cancelAnimationFrame(raf);
      io.disconnect();
      window.removeEventListener("pointermove", onMove);
      clone?.remove();
      pin.classList.remove("is-lens");
      stage.style.clipPath = "";
      for (const wd of words) wd.style.opacity = "";
    };
  }, []);

  return (
    <div className="hero-lens" ref={lensRef} aria-hidden="true">
      <div className="hero-lens-inner" ref={innerRef}>
        <canvas className="hero-lens-mirror" ref={mirrorRef} />
      </div>
      {caption ? <span className="hero-lens-caption">{caption}</span> : null}
    </div>
  );
}
