"use client";

import { animate, createTimeline, stagger, type Timeline } from "animejs";
import { useEffect, useRef, useState } from "react";

/*
 * Hero scene (three.js). A dark core with a rotating particle disc. In front of it, 33
 * commits stand on an arc as particle pillars. A bisect plays: each probe lights a commit,
 * eliminated commits spiral into the core, and the first bad commit turns red.
 * Illustration, not a real run: the culprit is fixed at index 21.
 */

const N = 33;
const CULPRIT = 21;
const PER = 140;
const DISC = 42000;

type Status = 0 | 1 | 2 | 3; // idle, pass, fail, skip
const PASS: Status = 1;
const FAIL: Status = 2;
const SKIP: Status = 3;

const PROBES: { i: number; outcome: Status; lo: number; hi: number }[] = [
  { i: 16, outcome: PASS, lo: 16, hi: 32 },
  { i: 24, outcome: FAIL, lo: 16, hi: 24 },
  { i: 20, outcome: PASS, lo: 20, hi: 24 },
  { i: 22, outcome: SKIP, lo: 20, hi: 24 },
  { i: 21, outcome: FAIL, lo: 20, hi: 21 },
];

const sha = (i: number) => (((i + 7) * 2654435761) >>> 0).toString(16).padStart(8, "0").slice(0, 7);

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Hud = { candidates: string; probe: string; commit: string; verdict: string };
const HUD_START: Hud = { candidates: "32", probe: "0 / 5", commit: "—", verdict: "searching" };
const HUD_END: Hud = { candidates: "1", probe: "5 / 5", commit: sha(CULPRIT), verdict: "identified" };

/* ---------------- Shaders ---------------- */

const DISC_VERT = /* glsl */ `
  attribute float aR;
  attribute float aA;
  attribute float aY;
  attribute float aSeed;
  uniform float uTime;
  uniform float uPixel;
  uniform float uIntro;
  uniform float uHit;
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    float a = aA + uTime * 0.55 / pow(aR, 1.5);
    float r = aR * mix(1.8, 1.0, uIntro);
    vec3 p = vec3(cos(a) * r, aY, sin(a) * r);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float hot = smoothstep(2.6, 1.15, aR);
    gl_PointSize = (0.9 + aSeed * 1.6 + hot * 1.2) * uPixel * (9.0 / -mv.z);
    vAlpha = ((0.18 + 0.7 * aSeed) * smoothstep(7.8, 1.25, aR) + hot * 0.55) * uIntro;
    vColor = mix(vec3(0.93), vec3(1.0, 0.33, 0.24), uHit * hot);
  }
`;

const POINT_FRAG = /* glsl */ `
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.05, d) * vAlpha;
    if (a < 0.003) discard;
    gl_FragColor = vec4(vColor, a);
  }
`;

const PILLAR_VERT = /* glsl */ `
  attribute float aCommit;
  attribute vec3 aJ;
  attribute float aSize;
  uniform float uOut[${N}];
  uniform float uState[${N}];
  uniform float uFlash[${N}];
  uniform float uLit;
  uniform float uTime;
  uniform float uPixel;
  uniform float uIntro;
  uniform float uRA;
  uniform float uSpan;
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    int i = int(aCommit + 0.5);
    float outv = uOut[i];
    float st = uState[i];
    float fl = uFlash[i];
    bool culprit = i == ${CULPRIT};
    float height = 0.85 * (culprit ? 1.0 + uLit * 0.75 : 1.0) * uIntro;

    float t = aCommit / ${(N - 1).toFixed(1)} * 2.0 - 1.0;
    float ang = t * uSpan;
    float r0 = uRA + aJ.z * 0.045 * (1.0 + fl * 2.0);
    float a0 = ang + aJ.x * 0.006 * (1.0 + fl * 2.0);
    float y0 = aJ.y * height;

    float o = smoothstep(0.0, 1.0, outv);
    float r = mix(r0, 1.05, o);
    float a = a0 + o * (2.4 + aJ.x * 0.9);
    vec3 p = vec3(sin(a) * r, y0 * (1.0 - o), cos(a) * r);
    p += aJ * 0.006 * sin(uTime * 1.4 + aJ.z * 9.0);

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uPixel * (9.0 / -mv.z);

    vec3 col = vec3(0.85);
    float alpha = 0.55;
    if (st > 0.5 && st < 1.5) { col = vec3(1.0); alpha = 0.9; }
    else if (st > 1.5 && st < 2.5) { col = vec3(1.0, 0.29, 0.22); alpha = 0.95; }
    else if (st > 2.5) { col = vec3(0.55); alpha = 0.16; }
    if (culprit) { col = mix(col, vec3(1.0, 0.27, 0.2), uLit); alpha = mix(alpha, 1.0, uLit); }
    col = mix(col, vec3(1.0), fl * 0.6);
    alpha = min(1.0, alpha + fl * 0.6);
    vAlpha = alpha * (1.0 - smoothstep(0.7, 1.0, outv)) * uIntro;
    vColor = col;
  }
`;

const RIM_VERT = /* glsl */ `
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

const RIM_FRAG = /* glsl */ `
  uniform float uHit;
  uniform float uIntro;
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    float f = pow(1.0 - max(dot(vN, vV), 0.0), 3.2);
    vec3 col = mix(vec3(0.95), vec3(1.0, 0.3, 0.22), uHit);
    gl_FragColor = vec4(col, f * 0.9 * uIntro);
  }
`;

type Controls = { setMotion: (on: boolean) => void; replay: () => void };

export function CommitField() {
  const wrap = useRef<HTMLDivElement>(null);
  const ctl = useRef<Controls | null>(null);
  const [hud, setHud] = useState<Hud>(HUD_END);
  const [motion, setMotion] = useState(true);
  const [done, setDone] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const host = wrap.current;
    if (!host) return;
    let disposed = false;
    let cleanup = () => {};

    (async () => {
      const THREE = await import("three");
      if (disposed) return;

      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      let renderer: InstanceType<typeof THREE.WebGLRenderer>;
      try {
        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true, powerPreference: "high-performance" });
      } catch {
        return; // No WebGL: the headline and copy still carry the page.
      }
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      renderer.setPixelRatio(dpr);
      renderer.setClearColor(0x000000, 0);
      renderer.domElement.setAttribute("aria-hidden", "true");
      host.prepend(renderer.domElement);
      setReady(true);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
      const world = new THREE.Group();
      scene.add(world);

      const r = rng(21);
      const gauss = () => (r() + r() + r() + r() - 2) / 2;

      // ---- Disc ----
      const dGeo = new THREE.BufferGeometry();
      const aR = new Float32Array(DISC);
      const aA = new Float32Array(DISC);
      const aY = new Float32Array(DISC);
      const aSeed = new Float32Array(DISC);
      for (let k = 0; k < DISC; k++) {
        const rad = 1.2 + r() ** 1.7 * 6.4;
        aR[k] = rad;
        aA[k] = r() * Math.PI * 2;
        aY[k] = gauss() * 0.035 * rad;
        aSeed[k] = r();
      }
      dGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(DISC * 3), 3));
      dGeo.setAttribute("aR", new THREE.BufferAttribute(aR, 1));
      dGeo.setAttribute("aA", new THREE.BufferAttribute(aA, 1));
      dGeo.setAttribute("aY", new THREE.BufferAttribute(aY, 1));
      dGeo.setAttribute("aSeed", new THREE.BufferAttribute(aSeed, 1));
      const shared = {
        uTime: { value: 0 },
        uPixel: { value: dpr },
        uIntro: { value: 0 },
        uHit: { value: 0 },
      };
      const dMat = new THREE.ShaderMaterial({
        vertexShader: DISC_VERT,
        fragmentShader: POINT_FRAG,
        uniforms: shared,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const disc = new THREE.Points(dGeo, dMat);
      disc.frustumCulled = false;
      const discTilt = new THREE.Group();
      discTilt.rotation.set(0.32, 0, -0.14);
      discTilt.add(disc);
      world.add(discTilt);

      // ---- Core, rim and photon ring ----
      const coreGeo = new THREE.SphereGeometry(1, 64, 48);
      const coreMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
      world.add(new THREE.Mesh(coreGeo, coreMat));
      const rimGeo = new THREE.SphereGeometry(1.06, 64, 48);
      const rimMat = new THREE.ShaderMaterial({
        vertexShader: RIM_VERT,
        fragmentShader: RIM_FRAG,
        uniforms: { uHit: shared.uHit, uIntro: shared.uIntro },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      world.add(new THREE.Mesh(rimGeo, rimMat));
      const ringGeo = new THREE.BufferGeometry().setFromPoints(
        Array.from({ length: 129 }, (_, k) => {
          const a = (k / 128) * Math.PI * 2;
          return new THREE.Vector3(Math.cos(a) * 1.16, Math.sin(a) * 1.16, 0);
        }),
      );
      const ringMat = new THREE.LineBasicMaterial({ color: 0xededed, transparent: true, opacity: 0 });
      const ring = new THREE.Line(ringGeo, ringMat);
      world.add(ring);

      // ---- Commit pillars ----
      const total = N * PER;
      const pGeo = new THREE.BufferGeometry();
      const aCommit = new Float32Array(total);
      const aJ = new Float32Array(total * 3);
      const aSize = new Float32Array(total);
      for (let c = 0; c < N; c++) {
        for (let k = 0; k < PER; k++) {
          const idx = c * PER + k;
          aCommit[idx] = c;
          aJ[idx * 3] = gauss();
          aJ[idx * 3 + 1] = r() * 2 - 1;
          aJ[idx * 3 + 2] = gauss();
          aSize[idx] = r() < 0.15 ? 3.0 : 1.9;
        }
      }
      pGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(total * 3), 3));
      pGeo.setAttribute("aCommit", new THREE.BufferAttribute(aCommit, 1));
      pGeo.setAttribute("aJ", new THREE.BufferAttribute(aJ, 3));
      pGeo.setAttribute("aSize", new THREE.BufferAttribute(aSize, 1));
      const uOut = new Array<number>(N).fill(0);
      const uState = new Array<number>(N).fill(0);
      const uFlash = new Array<number>(N).fill(0);
      const pUniforms = {
        ...shared,
        uOut: { value: uOut },
        uState: { value: uState },
        uFlash: { value: uFlash },
        uLit: { value: 0 },
        uRA: { value: 5.4 },
        uSpan: { value: 0.82 },
      };
      const pMat = new THREE.ShaderMaterial({
        vertexShader: PILLAR_VERT,
        fragmentShader: POINT_FRAG,
        uniforms: pUniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const pillars = new THREE.Points(pGeo, pMat);
      pillars.frustumCulled = false;
      world.add(pillars);

      // ---- Probe beam ----
      const beamGeo = new THREE.PlaneGeometry(0.018, 3.4);
      const beamMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const beam = new THREE.Mesh(beamGeo, beamMat);
      world.add(beam);

      // ---- State the timeline animates ----
      const st = { intro: 0, probe: 0, probeOn: 0, lit: 0, hit: 0 };
      const cs = Array.from({ length: N }, () => ({ out: 0, flash: 0 }));
      const arc = { x: 0, z: 0 };
      const arcPos = (i: number) => {
        const a = ((i / (N - 1)) * 2 - 1) * pUniforms.uSpan.value;
        arc.x = Math.sin(a) * pUniforms.uRA.value;
        arc.z = Math.cos(a) * pUniforms.uRA.value;
      };

      // ---- Layout ----
      let w = 1;
      let h = 1;
      let baseDist = 16;
      const resize = () => {
        const rect = host.getBoundingClientRect();
        w = Math.max(1, rect.width);
        h = Math.max(1, rect.height);
        renderer.setSize(w, h, false);
        renderer.domElement.style.width = `${w}px`;
        renderer.domElement.style.height = `${h}px`;
        camera.aspect = w / h;
        // Keep the arc of commits inside the frame on narrow screens.
        const halfW = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect;
        baseDist = Math.max(12.5, (h > w ? 5.2 : 6.2) / halfW + 3.2);
        camera.updateProjectionMatrix();
        if (!loopOn) render(performance.now());
      };

      // ---- Render ----
      const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
      const onPointer = (e: PointerEvent) => {
        pointer.tx = (e.clientX / window.innerWidth) * 2 - 1;
        pointer.ty = (e.clientY / window.innerHeight) * 2 - 1;
      };
      if (!reduced) window.addEventListener("pointermove", onPointer, { passive: true });

      const look = new THREE.Vector3();
      let clock = 0;
      let last = performance.now();
      const render = (now: number) => {
        // Own clock so pausing freezes the disc instead of jumping on resume.
        if (loopOn) clock += Math.min(0.05, (now - last) / 1000);
        last = now;
        shared.uTime.value = reduced ? 40 : clock;
        shared.uIntro.value = st.intro;
        shared.uHit.value = st.hit;
        pUniforms.uLit.value = st.lit;
        for (let i = 0; i < N; i++) {
          uOut[i] = cs[i].out;
          uFlash[i] = cs[i].flash;
        }

        // Scrolling pulls the camera in toward the core.
        const sp = reduced ? 0 : Math.min(1, Math.max(0, window.scrollY / h));
        pointer.x += (pointer.tx - pointer.x) * 0.04;
        pointer.y += (pointer.ty - pointer.y) * 0.04;
        const dist = baseDist * (1 - 0.5 * sp);
        camera.position.set(pointer.x * 0.9, 2.1 - sp * 1.4 - pointer.y * 0.4, dist);
        // Wide screens: push the scene right of the headline, like a poster.
        if (w / h > 1.25) look.set(-2.5, -0.9, 0);
        else look.set(0, h > w ? -3.4 : -1.2, 0);
        camera.lookAt(look);
        if (!reduced) world.rotation.y = Math.sin(clock * 0.07) * 0.05;

        arcPos(st.probe);
        beam.position.set(arc.x, 0.1, arc.z);
        beam.quaternion.copy(camera.quaternion);
        beamMat.opacity = st.probeOn * 0.85;

        ring.quaternion.copy(camera.quaternion);
        ringMat.opacity = st.intro * 0.35;
        ringMat.color.setRGB(0.93 + st.hit * 0.07, 0.93 - st.hit * 0.6, 0.93 - st.hit * 0.7);

        renderer.render(scene, camera);
      };

      let loopOn = false;
      let visible = true;
      let running = true;
      let raf = 0;
      const frame = (now: number) => {
        render(now);
        raf = requestAnimationFrame(frame);
      };
      const startLoop = () => {
        if (loopOn || reduced || !visible || !running) return;
        loopOn = true;
        last = performance.now();
        raf = requestAnimationFrame(frame);
      };
      const stopLoop = () => {
        loopOn = false;
        cancelAnimationFrame(raf);
      };

      const ro = new ResizeObserver(resize);
      ro.observe(host);
      resize();

      const io = new IntersectionObserver(([e]) => {
        visible = e.isIntersecting;
        if (visible) startLoop();
        else stopLoop();
      });
      io.observe(host);

      // ---- Bisect timeline ----
      const tl: Timeline = createTimeline({
        autoplay: false,
        defaults: { ease: "outQuart", duration: 500 },
        onComplete: () => setDone(true),
      });

      tl.call(() => setHud(HUD_START), 0)
        .add(st, { intro: [0, 1], duration: 2200, ease: "inOutQuart" }, 0)
        .call(() => {
          uState[0] = PASS;
        }, 1900)
        .add(cs[0], { flash: [1, 0], duration: 800 }, 1900)
        .call(() => {
          uState[N - 1] = FAIL;
        }, 2200)
        .add(cs[N - 1], { flash: [1, 0], duration: 800 }, 2200);

      const gone = new Set<number>();
      let at = 3000;
      PROBES.forEach((p, n) => {
        tl.call(() => setHud((v) => ({ ...v, probe: `${n + 1} / 5`, commit: sha(p.i) })), at)
          .add(st, { probeOn: 1, duration: 300 }, at)
          .add(st, { probe: p.i, duration: 800, ease: "inOutQuart" }, at)
          .call(() => {
            uState[p.i] = p.outcome;
          }, at + 1100)
          .add(cs[p.i], { flash: [1, 0], duration: 900 }, at + 1100);
        if (p.outcome === SKIP) {
          at += 1800;
          return;
        }
        tl.call(() => setHud((v) => ({ ...v, candidates: String(p.hi - p.lo) })), at + 1400);
        const targets: { out: number }[] = [];
        cs.forEach((c, i) => {
          if ((i < p.lo || i > p.hi) && !gone.has(i)) {
            gone.add(i);
            targets.push(c);
          }
        });
        if (targets.length) {
          tl.add(targets, { out: 1, duration: 2200, ease: "inOutCubic", delay: stagger(40) }, at + 1400);
        }
        at += 2300;
      });

      tl.add(st, { probeOn: 0, duration: 400 }, at)
        .add(cs[CULPRIT - 1], { flash: [1, 0], duration: 800 }, at + 200)
        .add(st, { lit: 1, duration: 1100, ease: "outExpo" }, at + 500)
        .add(st, { hit: [0, 1], duration: 1600, ease: "outQuart" }, at + 500)
        .call(() => setHud(HUD_END), at + 700);

      ctl.current = {
        setMotion: (on) => {
          running = on;
          if (on) {
            if (!tl.completed) tl.resume();
            startLoop();
          } else {
            tl.pause();
            stopLoop();
          }
        },
        replay: () => {
          uState.fill(0);
          running = true;
          setDone(false);
          setMotion(true);
          tl.restart();
          startLoop();
        },
      };

      let starter: ReturnType<typeof animate> | null = null;
      if (reduced) {
        tl.seek(tl.duration, true);
        uState[0] = PASS;
        uState[N - 1] = FAIL;
        for (const p of PROBES) uState[p.i] = p.outcome;
        setHud(HUD_END);
        setDone(true);
        render(performance.now());
      } else {
        starter = animate(st, {
          duration: 1,
          delay: 400,
          onComplete: () => {
            setHud(HUD_START);
            tl.play();
          },
        });
        startLoop();
      }

      cleanup = () => {
        starter?.cancel();
        tl.revert();
        stopLoop();
        ro.disconnect();
        io.disconnect();
        window.removeEventListener("pointermove", onPointer);
        for (const g of [dGeo, coreGeo, rimGeo, ringGeo, pGeo, beamGeo]) g.dispose();
        for (const m of [dMat, coreMat, rimMat, ringMat, pMat, beamMat]) m.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      };
      if (disposed) cleanup();
    })().catch((error: unknown) => console.error("Commit field scene failed", error));

    return () => {
      disposed = true;
      cleanup();
    };
  }, []);

  const toggleMotion = () => {
    const next = !motion;
    setMotion(next);
    ctl.current?.setMotion(next);
  };

  return (
    <div className="field" ref={wrap}>
      <div className="hud" aria-hidden="true">
        <span>
          good <b>{sha(0)}</b> → bad <b>{sha(N - 1)}</b>
        </span>
        <span>
          candidates <b>{hud.candidates}</b>
        </span>
        <span>
          probe <b>{hud.probe}</b> <b className="hud-dim">{hud.commit}</b>
        </span>
        <span>
          verdict <b className={hud.verdict === "identified" ? "hud-hit" : undefined}>{hud.verdict}</b>
        </span>
      </div>
      <p className="sr-only">
        Illustration of a bisect across 33 commits. Each probe tests one commit and keeps the half
        that still contains the break; eliminated commits fall into the dark core. One commit
        cannot be built and is skipped. After five probes, one commit is identified: its parent
        passed twice and it failed twice.
      </p>
      {ready && (
        <div className="field-note">
          <span>Illustration, not a real run</span>
          {done && (
            <button type="button" className="text-btn" onClick={() => ctl.current?.replay()}>
              Replay
              <span className="sr-only"> the bisect</span>
            </button>
          )}
          <button type="button" className="text-btn" onClick={toggleMotion}>
            {motion ? "Pause motion" : "Play motion"}
          </button>
        </div>
      )}
    </div>
  );
}
