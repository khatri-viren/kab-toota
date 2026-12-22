"use client";

import { useEffect, useRef } from "react";

/*
 * A giant wordmark with a glass shape over it (three.js shader). The glass follows the cursor,
 * magnifies and bends the letters under it, splits colour at its rim, catches a highlight and,
 * as a lens, shows a caption that is only visible through the glass. Decorative.
 *
 *   variant "pill": tall capsule, moves along x only (footer).
 *   variant "lens": rounded square, moves in x and y (hero backdrop).
 */

const VERT = /* glsl */ `
  void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const FRAG = /* glsl */ `
  precision highp float;
  uniform sampler2D uTex;
  uniform sampler2D uCap;
  uniform vec2 uRes;
  uniform vec2 uPill;
  uniform vec2 uSize;
  uniform float uRadius;
  uniform float uDpr;
  uniform float uMag;
  uniform float uBase;
  uniform float uHasCap;
  uniform float uIntro;

  float sdRoundBox(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  }
  float ink(vec2 uv) { return texture2D(uTex, clamp(uv, 0.0, 1.0)).r; }

  void main() {
    vec2 fc = gl_FragCoord.xy;
    vec2 uv = fc / uRes;
    vec2 rel = fc - uPill;
    vec2 size = uSize * uIntro;
    float d = sdRoundBox(rel, size, uRadius * uIntro);
    float px = uDpr;

    vec3 col = vec3(ink(uv) * uBase);

    // Soft shadow the glass casts on the letters.
    col *= 1.0 - 0.5 * exp(-max(d, 0.0) / (30.0 * px)) * step(0.0, d) * uIntro;

    if (d < 0.0) {
      vec2 local = rel / max(size, vec2(1.0));
      float edge = smoothstep(-40.0 * px, 0.0, d);
      vec2 dir = normalize(rel + 0.0001);
      vec2 src = uPill + rel * uMag - dir * edge * edge * 14.0 * px;
      vec2 ca = dir * edge * edge * 3.0 * px / uRes;
      vec2 suv = src / uRes;
      vec3 glass = vec3(ink(suv + ca), ink(suv), ink(suv - ca)) * 0.92;
      // Frosted tint, a little lighter toward the top.
      glass += 0.05 + 0.05 * smoothstep(-1.0, 1.0, local.y);
      // Soft highlight bar across the top.
      float bar = exp(-pow((local.y - 0.82) * 9.0, 2.0)) * smoothstep(0.9, 0.5, abs(local.x));
      glass += 0.28 * bar;
      // Rim light: cool on the left edge, warm on the right.
      glass += edge * edge * mix(vec3(0.25, 0.45, 1.0), vec3(1.0, 0.55, 0.3), smoothstep(-0.6, 0.6, local.x)) * 0.35;
      // Caption, only visible through the glass.
      if (uHasCap > 0.5) {
        vec2 cuv = vec2(local.x * 0.5 + 0.5, (local.y - 0.5) * 3.2 + 0.5);
        if (cuv.y > 0.0 && cuv.y < 1.0) glass += texture2D(uCap, cuv).r * 0.55;
      }
      col = glass;
    }
    float rim = 1.0 - smoothstep(0.0, 1.6 * px, abs(d));
    col = mix(col, vec3(0.9), rim * 0.6 * uIntro);

    // Scanlines.
    col *= 0.9 + 0.1 * step(0.5, fract(fc.y / (3.0 * px)));
    gl_FragColor = vec4(col, 1.0);
  }
`;

type Props = {
  text?: string;
  variant?: "pill" | "lens";
  caption?: string;
  className?: string;
};

export function GlassMark({ text = "kab toota", variant = "pill", caption, className }: Props) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let disposed = false;
    let cleanup = () => {};
    const lens = variant === "lens";

    (async () => {
      const THREE = await import("three");
      await document.fonts.ready;
      if (disposed) return;
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      let renderer: InstanceType<typeof THREE.WebGLRenderer>;
      try {
        renderer = new THREE.WebGLRenderer({ antialias: false });
      } catch {
        return;
      }
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      renderer.setPixelRatio(dpr);
      renderer.domElement.setAttribute("aria-hidden", "true");
      el.appendChild(renderer.domElement);

      const canvas = document.createElement("canvas");
      const ctx2d = canvas.getContext("2d");
      const tex = new THREE.CanvasTexture(canvas);
      tex.minFilter = THREE.LinearFilter;
      tex.generateMipmaps = false;

      const capCanvas = document.createElement("canvas");
      const capCtx = capCanvas.getContext("2d");
      const capTex = new THREE.CanvasTexture(capCanvas);
      capTex.minFilter = THREE.LinearFilter;
      capTex.generateMipmaps = false;

      const uniforms = {
        uTex: { value: tex },
        uCap: { value: capTex },
        uRes: { value: new THREE.Vector2(1, 1) },
        uPill: { value: new THREE.Vector2(0, 0) },
        uSize: { value: new THREE.Vector2(100, 100) },
        uRadius: { value: 60 },
        uDpr: { value: dpr },
        uMag: { value: lens ? 0.72 : 0.88 },
        uBase: { value: lens ? 0.3 : 0.5 },
        uHasCap: { value: caption ? 1 : 0 },
        uIntro: { value: 1 },
      };
      const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms });
      const geo = new THREE.PlaneGeometry(2, 2);
      const scene = new THREE.Scene();
      scene.add(new THREE.Mesh(geo, mat));
      const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

      const rootStyle = getComputedStyle(document.documentElement);
      const sans = rootStyle.getPropertyValue("--font-sans").trim() || "sans-serif";
      const mono = rootStyle.getPropertyValue("--font-mono").trim() || "monospace";
      type Ctx = CanvasRenderingContext2D & { letterSpacing: string };
      let W = 1;
      let H = 1;

      const paint = () => {
        if (!ctx2d) return;
        canvas.width = W;
        canvas.height = H;
        ctx2d.fillStyle = "#000";
        ctx2d.fillRect(0, 0, W, H);
        const setFont = (size: number) => {
          ctx2d.font = `500 ${size}px ${sans}`;
          (ctx2d as Ctx).letterSpacing = `${-0.06 * size}px`;
        };
        if (text) {
        let size = 100;
        setFont(size);
        const m = ctx2d.measureText(text);
        const capH = (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) / size;
        const maxH = lens ? H * 0.42 : H * 0.9;
        size = Math.min((size * W * (lens ? 0.9 : 0.96)) / m.width, maxH / Math.max(0.5, capH));
        setFont(size);
        ctx2d.fillStyle = "#fff";
        ctx2d.textAlign = "center";
        ctx2d.textBaseline = "alphabetic";
        const mm = ctx2d.measureText(text);
        const cy = lens ? H * 0.47 : H / 2;
        ctx2d.fillText(text, W / 2, cy + (mm.actualBoundingBoxAscent - mm.actualBoundingBoxDescent) / 2);
        }
        tex.needsUpdate = true;

        if (caption && capCtx) {
          const cw = Math.max(1, Math.round(uniforms.uSize.value.x * 2));
          const ch = Math.max(1, Math.round(cw / 6.4));
          capCanvas.width = cw;
          capCanvas.height = ch;
          capCtx.fillStyle = "#000";
          capCtx.fillRect(0, 0, cw, ch);
          const fs = ch * 0.34;
          capCtx.font = `500 ${fs}px ${mono}`;
          (capCtx as Ctx).letterSpacing = `${0.12 * fs}px`;
          capCtx.fillStyle = "#fff";
          capCtx.textAlign = "center";
          capCtx.textBaseline = "middle";
          capCtx.fillText(caption.toUpperCase(), cw / 2, ch / 2);
          capCtx.fillStyle = "rgba(255,255,255,0.18)";
          capCtx.fillRect(cw * 0.08, ch - Math.max(1, dpr), cw * 0.84, Math.max(1, dpr));
          capTex.needsUpdate = true;
        }
      };

      let on = false;
      const resize = () => {
        const b = el.getBoundingClientRect();
        const w = Math.max(1, b.width);
        const h = Math.max(1, b.height);
        renderer.setSize(w, h, false);
        renderer.domElement.style.width = `${w}px`;
        renderer.domElement.style.height = `${h}px`;
        W = Math.round(w * dpr);
        H = Math.round(h * dpr);
        uniforms.uRes.value.set(W, H);
        if (lens) {
          const s = Math.min(H * 0.27, W * 0.3);
          uniforms.uSize.value.set(s, s * 0.92);
          uniforms.uRadius.value = s * 0.36;
        } else {
          uniforms.uSize.value.set(H * 0.3, H * 0.42);
          uniforms.uRadius.value = H * 0.2;
        }
        paint();
        if (!on) draw(performance.now());
      };

      // Pointer as a fraction of the element; y measured from the bottom (GL space).
      const ptr = { x: 0.42, y: 0.58, tx: 0.42, ty: 0.58, active: false };
      const onMove = (e: PointerEvent) => {
        const b = el.getBoundingClientRect();
        if (e.clientY < b.top - 200 || e.clientY > b.bottom + 200) return;
        ptr.tx = Math.min(0.9, Math.max(0.1, (e.clientX - b.left) / b.width));
        if (lens) ptr.ty = Math.min(0.8, Math.max(0.25, 1 - (e.clientY - b.top) / b.height));
        ptr.active = true;
      };
      window.addEventListener("pointermove", onMove, { passive: true });

      let t = 0;
      let intro = reduced ? 1 : 0;
      let last = performance.now();
      const draw = (now: number) => {
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        t += dt;
        if (!ptr.active && !reduced) {
          ptr.tx = 0.5 + Math.sin(t * 0.35) * 0.3;
          if (lens) ptr.ty = 0.55 + Math.sin(t * 0.27) * 0.08;
        }
        const k = reduced ? 1 : 1 - 0.003 ** dt;
        ptr.x += (ptr.tx - ptr.x) * k;
        ptr.y += (ptr.ty - ptr.y) * k;
        intro = Math.min(1, intro + dt * 1.4);
        uniforms.uIntro.value = Math.max(0.0001, 1 - (1 - intro) ** 3);
        uniforms.uPill.value.set(ptr.x * W, (lens ? ptr.y : 0.5) * H);
        renderer.render(scene, cam);
      };

      let raf = 0;
      const frame = (now: number) => {
        draw(now);
        raf = requestAnimationFrame(frame);
      };
      const io = new IntersectionObserver(([e]) => {
        if (e.isIntersecting && !on) {
          on = true;
          last = performance.now();
          raf = requestAnimationFrame(frame);
        } else if (!e.isIntersecting && on) {
          on = false;
          cancelAnimationFrame(raf);
        }
      });
      io.observe(el);
      const ro = new ResizeObserver(resize);
      ro.observe(el);
      resize();

      cleanup = () => {
        on = false;
        cancelAnimationFrame(raf);
        io.disconnect();
        ro.disconnect();
        window.removeEventListener("pointermove", onMove);
        tex.dispose();
        capTex.dispose();
        mat.dispose();
        geo.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      };
      if (disposed) cleanup();
    })().catch((error: unknown) => console.error("Glass mark scene failed", error));

    return () => {
      disposed = true;
      cleanup();
    };
  }, [text, variant, caption]);

  return <div className={className ?? "glassmark"} ref={host} aria-hidden="true" />;
}
