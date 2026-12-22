"use client";

import { onScroll } from "animejs";
import { useEffect, useRef, useState } from "react";

/*
 * "The observer" — a pinned, scroll-scrubbed three.js act in three beats:
 *   1. An eye. Its iris follows the cursor, and it blinks.       (the agent watching the build)
 *   2. Through the pupil into a dark room. A spotlight follows   (only a failing test makes the
 *      the cursor and lights a sphere and a few solids.            bug visible)
 *   3. The sphere breaks into cubes that assemble into a wall    (history splits into commits;
 *      of commits. One cube is red.                                one of them is red)
 */

const COLS = 12;
const ROWS = 6;
const CUBES = COLS * ROWS;
const CULPRIT = 3 * COLS + 7;

const LINES = [
  { lead: "An agent watches the build.", tail: "It never blinks for long." },
  { lead: "Only a failing test", tail: "makes the bug visible." },
  { lead: "Then history breaks into commits.", tail: "One of them is red." },
];

const EYE_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const EYE_FRAG = /* glsl */ `
  precision highp float;
  uniform vec2 uRes;
  uniform vec2 uLook;
  uniform float uOpen;
  uniform float uZoom;
  uniform float uAlpha;
  uniform float uTime;
  varying vec2 vUv;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }

  void main() {
    float unit = min(uRes.y, uRes.x * 0.68);
    vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / unit;
    p /= uZoom;
    float W = 0.66;
    float H = 0.25 * uOpen;
    float x = clamp(abs(p.x) / W, 0.0, 1.0);
    float lid = H * (1.0 - x * x) * (1.0 - 0.18 * x);
    float inside = lid - abs(p.y);
    float px = 1.6 / unit / uZoom;
    float mask = smoothstep(-px, px, inside) * step(abs(p.x), W);

    // Sclera: soft grey, darker toward the corners and under the upper lid.
    float s = 0.66 - 0.42 * length(p / vec2(W, 0.42));
    s -= 0.18 * smoothstep(0.0, lid + 0.001, p.y) * smoothstep(0.08, 0.0, inside);
    s -= 0.1 * smoothstep(0.03, 0.0, inside);
    vec3 col = vec3(s);

    // Iris and pupil.
    vec2 c = uLook * vec2(0.2, 0.075);
    vec2 q = p - c;
    float d = length(q);
    float R = 0.18;
    float a = atan(q.y, q.x);
    float fib = noise(vec2(a * 22.0, d * 9.0)) * 0.6 + noise(vec2(a * 70.0, d * 30.0)) * 0.4;
    float irisL = 0.34 + fib * 0.3;
    irisL *= mix(0.62, 1.05, smoothstep(0.07, 0.15, d));
    irisL *= 1.0 - 0.55 * smoothstep(R * 0.8, R, d);
    float iris = 1.0 - smoothstep(R - px, R + px, d);
    col = mix(col, vec3(irisL), iris);
    float pupilR = 0.062 + 0.006 * sin(uTime * 0.7);
    col = mix(col, vec3(0.015), 1.0 - smoothstep(pupilR - px, pupilR + px, d));

    // Highlights.
    float hl = 1.0 - smoothstep(0.012, 0.02, length(q - vec2(-0.055, 0.058)));
    float hl2 = 1.0 - smoothstep(0.004, 0.008, length(q - vec2(-0.012, -0.03)));
    col += vec3(0.9) * (hl + hl2 * 0.7);

    // Lid line.
    float rim = smoothstep(3.0 * px, 0.0, abs(inside)) * step(abs(p.x), W);
    col = mix(col, vec3(0.82), rim * 0.85);

    // Grain.
    col += (hash(gl_FragCoord.xy + uTime) - 0.5) * 0.035;
    float alpha = max(mask, rim) * uAlpha;
    gl_FragColor = vec4(col, alpha);
  }
`;

export function Observer() {
  const section = useRef<HTMLElement>(null);
  const glHost = useRef<HTMLDivElement>(null);
  const progress = useRef(0);
  const [beat, setBeat] = useState(0);
  const [commits, setCommits] = useState(0);

  useEffect(() => {
    const el = section.current;
    if (!el) return;
    const obs = onScroll({
      target: el,
      enter: "top top",
      leave: "bottom bottom",
      onUpdate: (self) => {
        const p = self.progress;
        progress.current = p;
        setBeat(p < 0.3 ? 0 : p < 0.6 ? 1 : 2);
        setCommits(Math.round(Math.min(1, Math.max(0, (p - 0.6) / 0.32)) * CUBES));
      },
    });
    return () => {
      obs.revert();
    };
  }, []);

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
        renderer = new THREE.WebGLRenderer({ antialias: true });
      } catch {
        return;
      }
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      renderer.setPixelRatio(dpr);
      renderer.setClearColor(0x000000, 1);
      renderer.autoClear = false;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.domElement.setAttribute("aria-hidden", "true");
      host.appendChild(renderer.domElement);

      const disposables: { dispose: () => void }[] = [];
      const track = <T extends { dispose: () => void }>(x: T) => {
        disposables.push(x);
        return x;
      };

      // ---------- Room ----------
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
      camera.position.set(0, 0.5, 10);

      scene.add(new THREE.HemisphereLight(0xffffff, 0x111111, 0.05));

      const spot = new THREE.SpotLight(0xffffff, 260, 30, 0.36, 0.65, 2);
      spot.position.set(0, 3.2, 7.5);
      spot.castShadow = true;
      spot.shadow.mapSize.set(1024, 1024);
      spot.shadow.bias = -0.0004;
      spot.shadow.radius = 6;
      scene.add(spot, spot.target);

      const surface = track(new THREE.MeshStandardMaterial({ color: 0x8a8a8a, roughness: 0.95 }));
      const floor = new THREE.Mesh(track(new THREE.PlaneGeometry(40, 40)), surface);
      floor.rotation.x = -Math.PI / 2;
      floor.position.y = -1.7;
      floor.receiveShadow = true;
      const wall = new THREE.Mesh(track(new THREE.PlaneGeometry(40, 20)), surface);
      wall.position.z = -3.2;
      wall.receiveShadow = true;
      scene.add(floor, wall);

      const matte = track(new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.5 }));
      const sphere = new THREE.Mesh(track(new THREE.SphereGeometry(1.15, 64, 48)), matte);
      sphere.position.set(1.0, -0.4, 0.2);
      sphere.castShadow = true;
      const block = new THREE.Mesh(track(new THREE.BoxGeometry(1.3, 1.9, 1.3)), matte);
      block.position.set(-2.6, -0.75, -1.4);
      block.rotation.y = 0.5;
      block.castShadow = true;
      block.receiveShadow = true;
      const pill = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.32, 1.3, 8, 24)), matte);
      pill.position.set(-0.6, 1.55, -1.2);
      pill.rotation.z = 1.25;
      pill.castShadow = true;
      scene.add(sphere, block, pill);

      // Commit cubes: start on the sphere's surface, end in a wall.
      const cubeGeo = track(new THREE.BoxGeometry(0.4, 0.4, 0.4));
      const cubeMat = track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45 }));
      const cubes = new THREE.InstancedMesh(cubeGeo, cubeMat, CUBES);
      cubes.castShadow = true;
      cubes.receiveShadow = true;
      scene.add(cubes);
      const from: InstanceType<typeof THREE.Vector3>[] = [];
      const to: InstanceType<typeof THREE.Vector3>[] = [];
      const spinAxis: InstanceType<typeof THREE.Vector3>[] = [];
      const delay: number[] = [];
      const golden = Math.PI * (3 - Math.sqrt(5));
      let seed = 3;
      const rnd = () => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
      };
      for (let i = 0; i < CUBES; i++) {
        const y = 1 - (i / (CUBES - 1)) * 2;
        const r = Math.sqrt(1 - y * y);
        const th = golden * i;
        from.push(new THREE.Vector3(Math.cos(th) * r, y, Math.sin(th) * r).multiplyScalar(1.0).add(sphere.position));
        const col = i % COLS;
        const row = Math.floor(i / COLS);
        to.push(new THREE.Vector3((col - (COLS - 1) / 2) * 0.46, (ROWS - 1) / 2 * 0.46 - row * 0.46 + 0.1, -0.6));
        spinAxis.push(new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize());
        delay.push(rnd() * 0.45);
        cubes.setColorAt(i, new THREE.Color(i === CULPRIT ? 0xff4a38 : 0xffffff));
      }
      if (cubes.instanceColor) cubes.instanceColor.needsUpdate = true;
      // The culprit glows on its own, so it reads even outside the spotlight.
      const redMat = track(
        new THREE.MeshStandardMaterial({ color: 0xff4a38, emissive: 0xff2a18, emissiveIntensity: 0, roughness: 0.4 }),
      );
      const red = new THREE.Mesh(cubeGeo, redMat);
      red.castShadow = true;
      scene.add(red);

      // ---------- Eye overlay ----------
      const eyeScene = new THREE.Scene();
      const eyeCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      const eyeUniforms = {
        uRes: { value: new THREE.Vector2(1, 1) },
        uLook: { value: new THREE.Vector2(0, 0) },
        uOpen: { value: 1 },
        uZoom: { value: 1 },
        uAlpha: { value: 1 },
        uTime: { value: 0 },
      };
      const eyeMat = track(
        new THREE.ShaderMaterial({
          vertexShader: EYE_VERT,
          fragmentShader: EYE_FRAG,
          uniforms: eyeUniforms,
          transparent: true,
          depthTest: false,
        }),
      );
      eyeScene.add(new THREE.Mesh(track(new THREE.PlaneGeometry(2, 2)), eyeMat));

      // ---------- Input ----------
      const pointer = { x: 0, y: 0, tx: 0, ty: 0, active: false };
      const onMove = (e: PointerEvent) => {
        const b = host.getBoundingClientRect();
        pointer.tx = ((e.clientX - b.left) / b.width) * 2 - 1;
        pointer.ty = -(((e.clientY - b.top) / b.height) * 2 - 1);
        pointer.active = true;
      };
      window.addEventListener("pointermove", onMove, { passive: true });

      const resize = () => {
        const b = host.getBoundingClientRect();
        const w = Math.max(1, b.width);
        const h = Math.max(1, b.height);
        renderer.setSize(w, h, false);
        renderer.domElement.style.width = `${w}px`;
        renderer.domElement.style.height = `${h}px`;
        camera.aspect = w / h;
        camera.position.z = w / h < 1 ? 15 : 10;
        camera.updateProjectionMatrix();
        eyeUniforms.uRes.value.set(w * dpr, h * dpr);
      };

      const m4 = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const v = new THREE.Vector3();
      const sc = new THREE.Vector3();
      const aim = new THREE.Vector3();
      const sm = (a: number, b: number, x: number) => {
        const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
        return t * t * (3 - 2 * t);
      };

      let t = 0;
      let last = performance.now();
      let nextBlink = 2.5;
      let blink = 0;

      const frame = (now: number) => {
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        t += dt;
        const p = progress.current;

        // Pointer: follow the cursor; without one, wander slowly.
        if (!pointer.active && !reduced) {
          pointer.tx = Math.sin(t * 0.5) * 0.6;
          pointer.ty = Math.sin(t * 0.37) * 0.35;
        }
        const k = reduced ? 1 : 1 - 0.0008 ** dt;
        pointer.x += (pointer.tx - pointer.x) * k;
        pointer.y += (pointer.ty - pointer.y) * k;

        // ---- Beat weights ----
        const eyeOut = sm(0.2, 0.34, p);
        const roomIn = sm(0.26, 0.38, p);
        const breakT = sm(0.6, 0.92, p);

        // ---- Eye ----
        if (!reduced) {
          nextBlink -= dt;
          if (nextBlink <= 0) {
            blink = 1;
            nextBlink = 3 + Math.random() * 3;
          }
          blink = Math.max(0, blink - dt * 6);
        }
        const blinkShape = blink > 0 ? Math.sin((1 - blink) * Math.PI) : 0;
        eyeUniforms.uOpen.value = 1 - blinkShape * 0.95;
        eyeUniforms.uLook.value.set(pointer.x, pointer.y);
        eyeUniforms.uZoom.value = 1 + eyeOut * 9;
        eyeUniforms.uAlpha.value = 1 - sm(0.26, 0.34, p);
        eyeUniforms.uTime.value = t;

        // ---- Room ----
        renderer.toneMappingExposure = roomIn * 1.1;
        aim.set(pointer.x * 3.6, pointer.y * 1.8 - 0.2, -0.6);
        spot.target.position.copy(aim);
        spot.position.set(pointer.x * 1.2, 3.2 + pointer.y * 0.6, 7.5);
        camera.position.x = pointer.x * 0.35;
        camera.position.y = 0.5 + pointer.y * 0.2;
        camera.lookAt(0, -0.1, 0);

        // Sphere dissolves into cubes; the other solids slide away.
        sphere.scale.setScalar(Math.max(0.001, 1 - sm(0, 0.25, breakT)));
        block.position.x = -2.6 - breakT * 4;
        pill.position.y = 1.55 + breakT * 3;
        for (let i = 0; i < CUBES; i++) {
          const c = sm(delay[i], delay[i] + 0.55, breakT);
          v.copy(from[i]).lerp(to[i], c);
          v.z += Math.sin(c * Math.PI) * 1.2;
          q.setFromAxisAngle(spinAxis[i], (1 - c) * 3.2 + (reduced ? 0 : Math.sin(t + i) * 0.02 * c));
          const s = breakT > 0 ? 0.6 + 0.4 * c : 0.0001;
          sc.setScalar(i === CULPRIT ? s * (1 + 0.15 * c) : s);
          if (i === CULPRIT) {
            red.position.copy(v);
            red.quaternion.copy(q);
            red.scale.copy(sc);
            redMat.emissiveIntensity = sm(0.7, 1, breakT) * (reduced ? 1 : 0.85 + 0.15 * Math.sin(t * 3));
            sc.setScalar(0.0001);
          }
          m4.compose(v, q, sc);
          cubes.setMatrixAt(i, m4);
        }
        cubes.instanceMatrix.needsUpdate = true;

        renderer.clear();
        if (roomIn > 0.001) renderer.render(scene, camera);
        if (eyeUniforms.uAlpha.value > 0.001) renderer.render(eyeScene, eyeCam);
        raf = requestAnimationFrame(frame);
      };

      let raf = 0;
      let on = false;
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
        window.removeEventListener("pointermove", onMove);
        for (const d of disposables) d.dispose();
        cubes.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      };
      if (disposed) cleanup();
    })().catch((error: unknown) => console.error("Observer scene failed", error));

    return () => {
      disposed = true;
      cleanup();
    };
  }, []);

  const labels = ["watching", "lighting", "splitting"];

  return (
    <section className="observer" ref={section} aria-labelledby="observer-title">
      <div className="observer-stage">
        <div className="observer-gl" ref={glHost} />
        <div className="hud hud-left" aria-hidden="true">
          <span>
            observer <b>{labels[beat]}</b>
          </span>
          <span>
            light <b>follows the cursor</b>
          </span>
          <span>
            commits <b>{commits}</b>
          </span>
        </div>
        <h2 className="sr-only" id="observer-title">
          The observer
        </h2>
        <div className="observer-lines">
          {LINES.map((l, i) => (
            <p key={l.lead} className="observer-line" data-on={i === beat || undefined} aria-hidden={i !== beat}>
              {l.lead} <span>{l.tail}</span>
            </p>
          ))}
        </div>
      </div>
    </section>
  );
}
