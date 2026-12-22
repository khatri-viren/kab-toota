"use client";

import { animate, onScroll } from "animejs";
import { useEffect, useRef, useState } from "react";

/**
 * The night-to-morning turn. While pinned, scrolling raises a paper sun from below until it fills
 * the screen, and a particle shell (three.js) opens outward from a point.
 * Without motion or JavaScript the section shows its morning state.
 */

const SHELL = 9000;

const VERT = /* glsl */ `
  attribute vec3 aDir;
  attribute float aSeed;
  uniform float uP;
  uniform float uTime;
  uniform float uPixel;
  varying float vAlpha;
  void main() {
    float burst = smoothstep(0.0, 1.0, uP);
    float r = mix(0.05, 3.2 + aSeed * 2.6, burst);
    vec3 p = aDir * r;
    float a = uTime * 0.05 + aSeed * 0.2;
    p.xz = mat2(cos(a), -sin(a), sin(a), cos(a)) * p.xz;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = (1.0 + aSeed * 1.8) * uPixel * (10.0 / -mv.z);
    vAlpha = (0.25 + aSeed * 0.6) * smoothstep(0.02, 0.25, uP);
  }
`;

const FRAG = /* glsl */ `
  uniform vec3 uColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.1, d) * vAlpha;
    if (a < 0.004) discard;
    gl_FragColor = vec4(uColor, a);
  }
`;

export function Dawn() {
  const ref = useRef<HTMLElement>(null);
  const glHost = useRef<HTMLDivElement>(null);
  const progress = useRef(1);
  const [light, setLight] = useState(100);

  // Background and text colour, scrubbed by scroll.
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const stage = el.querySelector<HTMLElement>(".dawn-stage");
    if (!stage) return;
    setLight(0);
    progress.current = 0;
    // A paper "sun" rises from below the fold and grows until it fills the screen. Text,
    // readout and particles use difference blending, so each is light over the night and
    // dark over the paper: full contrast at every point of the scroll, never grey on grey.
    const sun = { r: 0 };
    const anim = animate(sun, {
      r: [0, 1],
      ease: "linear",
      duration: 1000,
      autoplay: onScroll({
        target: el,
        enter: "top top",
        leave: "bottom bottom",
        sync: 0.3,
        onUpdate: (self) => {
          progress.current = self.progress;
          setLight(Math.round(self.progress * 100));
        },
      }),
      onRender: () => {
        const x = Math.min(1, Math.max(0, (sun.r - 0.12) / 0.76));
        stage.style.setProperty("--sun", `${(x * x * (3 - 2 * x) * 165).toFixed(2)}%`);
      },
    });
    return () => {
      anim.revert();
    };
  }, []);

  // Particle shell.
  useEffect(() => {
    const host = glHost.current;
    if (!host) return;
    let disposed = false;
    let cleanup = () => {};

    (async () => {
      const THREE = await import("three");
      if (disposed) return;
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      let renderer: InstanceType<typeof THREE.WebGLRenderer>;
      try {
        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      } catch {
        return;
      }
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      renderer.setPixelRatio(dpr);
      renderer.setClearColor(0x000000, 0);
      renderer.domElement.setAttribute("aria-hidden", "true");
      host.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
      camera.position.set(0, 0, 12);

      let seed = 7;
      const r = () => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
      };
      const dir = new Float32Array(SHELL * 3);
      const aSeed = new Float32Array(SHELL);
      for (let i = 0; i < SHELL; i++) {
        const u = r() * 2 - 1;
        const th = r() * Math.PI * 2;
        const s = Math.sqrt(1 - u * u);
        dir[i * 3] = s * Math.cos(th);
        dir[i * 3 + 1] = u;
        dir[i * 3 + 2] = s * Math.sin(th);
        aSeed[i] = r();
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(SHELL * 3), 3));
      geo.setAttribute("aDir", new THREE.BufferAttribute(dir, 3));
      geo.setAttribute("aSeed", new THREE.BufferAttribute(aSeed, 1));
      const uniforms = {
        uP: { value: progress.current },
        uTime: { value: 0 },
        uPixel: { value: dpr },
        uColor: { value: new THREE.Color(0.93, 0.93, 0.93) },
      };
      const mat = new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        uniforms,
        transparent: true,
        depthWrite: false,
      });
      const points = new THREE.Points(geo, mat);
      points.frustumCulled = false;
      scene.add(points);


      const resize = () => {
        const b = host.getBoundingClientRect();
        renderer.setSize(Math.max(1, b.width), Math.max(1, b.height), false);
        renderer.domElement.style.width = `${b.width}px`;
        renderer.domElement.style.height = `${b.height}px`;
        camera.aspect = Math.max(1, b.width) / Math.max(1, b.height);
        camera.updateProjectionMatrix();
      };

      let raf = 0;
      let on = false;
      let t = 0;
      let last = performance.now();
      const frame = (now: number) => {
        if (!reduced) t += Math.min(0.05, (now - last) / 1000);
        last = now;
        const p = progress.current;
        uniforms.uP.value = p;
        uniforms.uTime.value = t;
        renderer.render(scene, camera);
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
      io.observe(host);
      const ro = new ResizeObserver(resize);
      ro.observe(host);
      resize();

      cleanup = () => {
        on = false;
        cancelAnimationFrame(raf);
        io.disconnect();
        ro.disconnect();
        geo.dispose();
        mat.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      };
      if (disposed) cleanup();
    })().catch((error: unknown) => console.error("Dawn scene failed", error));

    return () => {
      disposed = true;
      cleanup();
    };
  }, []);

  return (
    <section className="dawn" ref={ref} aria-labelledby="dawn-title">
      <div className="dawn-stage">
        <div className="dawn-sun" aria-hidden="true" />
        <div className="dawn-gl" ref={glHost} />
        <div className="hud hud-dawn" aria-hidden="true">
          <span>
            light <b>{light}%</b>
          </span>
          <span>
            shift <b>{light < 100 ? "ending" : "over"}</b>
          </span>
        </div>
        <div className="dawn-copy">
          <h2 className="dawn-title" id="dawn-title">
            by morning,
          </h2>
          <p className="dawn-sub">a report you can read in a minute.</p>
        </div>
      </div>
    </section>
  );
}
