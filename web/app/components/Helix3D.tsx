"use client";

import type { BufferGeometry } from "three";
import { useEffect, useRef } from "react";

/*
 * Git history as a wireframe helix inside a faint wireframe sphere (three.js).
 * Each agent step reshapes it:
 *   0 check   both ends lit and caged
 *   1 search  only the remaining range stays bright, a ring marks it
 *   2 repair  the suspect turns red, a wireframe shell forms around it
 *   3 prove   the shell becomes a cube: tested before and after
 *   4 report  the helix folds flat into lines of a page
 * Monochrome; red only for the broken commit.
 */

const K = 17;
const CULPRIT = 11;
const RED = [1, 0.29, 0.22] as const;

export function Helix3D({ step }: { step: number }) {
  const host = useRef<HTMLDivElement>(null);
  const stepRef = useRef(step);
  stepRef.current = step;

  useEffect(() => {
    const el = host.current;
    if (!el) return;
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
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setClearColor(0x000000, 0);
      renderer.domElement.setAttribute("aria-hidden", "true");
      el.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
      camera.position.set(0, 0.4, 11);
      camera.lookAt(0, 0, 0);
      const root = new THREE.Group();
      scene.add(root);

      const disposables: { dispose: () => void }[] = [];
      const lineMat = (opacity: number, color = 0xededed) => {
        const m = new THREE.LineBasicMaterial({ color, transparent: true, opacity });
        disposables.push(m);
        return m;
      };
      const wire = (geo: BufferGeometry, opacity: number) => {
        const g = new THREE.WireframeGeometry(geo);
        geo.dispose();
        disposables.push(g);
        return new THREE.LineSegments(g, lineMat(opacity));
      };

      // Faint outer sphere.
      const sphere = wire(new THREE.SphereGeometry(3.4, 20, 14), 0.2);
      root.add(sphere);

      // Helix layout and the flat "page" layout for step 4.
      const helixPos = (k: number) =>
        new THREE.Vector3(Math.cos(k * 0.62) * 1.7, (k - (K - 1) / 2) * 0.34, Math.sin(k * 0.62) * 1.7);
      const pagePos = (k: number) => new THREE.Vector3(0, ((K - 1) / 2 - k) * 0.2, 0);

      // Nodes: small wireframe icosahedra.
      const nodeGeo = new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(0.13, 0));
      disposables.push(nodeGeo);
      const nodes = Array.from({ length: K }, (_, k) => {
        const m = lineMat(0.4);
        const n = new THREE.LineSegments(nodeGeo, m);
        n.position.copy(helixPos(k));
        root.add(n);
        return { mesh: n, mat: m, scale: 1, opacity: 0.4, color: new THREE.Color(0xededed) };
      });

      // The history line through every node; positions are rewritten each frame.
      const pathGeo = new THREE.BufferGeometry();
      const pathArr = new Float32Array(K * 3);
      pathGeo.setAttribute("position", new THREE.BufferAttribute(pathArr, 3));
      disposables.push(pathGeo);
      const pathMat = lineMat(0.35);
      const path = new THREE.Line(pathGeo, pathMat);
      root.add(path);

      // "Page" rules for step 4: one short horizontal line per node.
      const ruleGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-1.1, 0, 0),
        new THREE.Vector3(1.1, 0, 0),
      ]);
      disposables.push(ruleGeo);
      const rules = Array.from({ length: K }, (_, k) => {
        const m = lineMat(0);
        const l = new THREE.Line(ruleGeo, m);
        l.position.copy(pagePos(k));
        l.scale.x = k % 4 === 3 ? 0.55 : 1;
        root.add(l);
        return m;
      });

      // Step props.
      const cages = [0, K - 1].map((k) => {
        const c = wire(new THREE.SphereGeometry(0.42, 10, 8), 0);
        c.position.copy(helixPos(k));
        root.add(c);
        return c;
      });
      const rangeRing = wire(new THREE.TorusGeometry(0.75, 0.01, 4, 48), 0);
      rangeRing.rotation.x = Math.PI / 2;
      root.add(rangeRing);
      const shell = wire(new THREE.IcosahedronGeometry(0.62, 1), 0);
      root.add(shell);
      const cube = wire(new THREE.BoxGeometry(0.95, 0.95, 0.95), 0);
      root.add(cube);

      const resize = () => {
        const r = el.getBoundingClientRect();
        const w = Math.max(1, r.width);
        const h = Math.max(1, r.height);
        renderer.setSize(w, h, false);
        renderer.domElement.style.width = `${w}px`;
        renderer.domElement.style.height = `${h}px`;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        if (!loopOn) draw(performance.now(), true);
      };

      const white = new THREE.Color(0xededed);
      const red = new THREE.Color(...RED);
      const tmp = new THREE.Vector3();
      const ease = (cur: number, to: number, k: number) => cur + (to - cur) * k;
      let t = 0;
      let spin = 0.5;
      let last = performance.now();

      const draw = (now: number, snap = false) => {
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        if (!reduced) t += dt;
        const k = snap || reduced ? 1 : 1 - (1 - 0.09) ** (dt * 60);
        const s = stepRef.current;
        const flat = s === 4 ? 1 : 0;

        // Spin slowly; on the report step, settle face-on so the "page" reads flat.
        if (flat) {
          const target = Math.round(spin / (Math.PI * 2)) * Math.PI * 2;
          spin = ease(spin, target, k * 0.6);
        } else if (!reduced) {
          spin += dt * 0.22;
        }
        root.rotation.y = spin;
        root.rotation.x = 0.12;

        for (let i = 0; i < K; i++) {
          const n = nodes[i];
          const isEnd = i === 0 || i === K - 1;
          const inRange = i >= 10 && i <= 12;
          let op = 0.6;
          let sc = 1;
          let col = white;
          if (s === 0) {
            op = isEnd ? 1 : 0.6;
            sc = isEnd ? 1.8 : 1;
            if (i === K - 1) col = red;
          } else if (s === 1) {
            op = inRange || isEnd ? 1 : 0.22;
            sc = inRange ? 1.4 : 1;
            if (i === K - 1) col = red;
          } else if (s === 2) {
            op = i === CULPRIT ? 1 : i === CULPRIT - 1 ? 0.8 : 0.2;
            sc = i === CULPRIT ? 2.4 : 1;
            if (i === CULPRIT) col = red;
          } else if (s === 3) {
            op = i === CULPRIT ? 1 : 0.28;
            sc = i === CULPRIT ? 2 : 1;
          } else {
            op = i === CULPRIT ? 1 : 0.7;
            sc = i === CULPRIT ? 1.3 : 0.7;
            if (i === CULPRIT) col = red;
          }
          n.opacity = ease(n.opacity, op, k);
          n.scale = ease(n.scale, sc, k);
          n.color.lerp(col, k);
          n.mat.opacity = n.opacity;
          n.mat.color.copy(n.color);
          tmp.copy(helixPos(i)).lerp(pagePos(i), flat);
          n.mesh.position.lerp(tmp, k);
          n.mesh.scale.setScalar(n.scale);
          n.mesh.rotation.set(t * 0.6 + i, t * 0.4, 0);
          pathArr[i * 3] = n.mesh.position.x;
          pathArr[i * 3 + 1] = n.mesh.position.y;
          pathArr[i * 3 + 2] = n.mesh.position.z;
          rules[i].opacity = ease(rules[i].opacity, flat * (i === CULPRIT ? 0 : 0.35), k);
        }
        pathGeo.attributes.position.needsUpdate = true;
        pathMat.opacity = ease(pathMat.opacity, s === 4 ? 0.2 : 0.6, k);

        const fade = (o: { material: unknown }, on: boolean, max: number) => {
          const m = o.material as { opacity: number };
          m.opacity = ease(m.opacity, on ? max : 0, k);
        };
        for (const c of cages) {
          fade(c, s === 0, 0.5);
          c.rotation.y = t * 0.5;
        }
        const ringCenter = helixPos(11);
        rangeRing.position.set(0, ringCenter.y, 0);
        rangeRing.scale.setScalar(2.3);
        fade(rangeRing, s === 1, 0.45);
        const c = nodes[CULPRIT].mesh.position;
        shell.position.copy(c);
        shell.rotation.set(t * 0.3, t * 0.5, 0);
        fade(shell, s === 2, 0.5);
        cube.position.copy(c);
        cube.rotation.set(t * 0.25, t * 0.35, 0);
        fade(cube, s === 3, 0.6);
        (sphere.material as { opacity: number }).opacity = ease(
          (sphere.material as { opacity: number }).opacity,
          s === 4 ? 0.1 : 0.2,
          k,
        );

        renderer.render(scene, camera);
      };

      let loopOn = false;
      let raf = 0;
      const frame = (now: number) => {
        draw(now);
        raf = requestAnimationFrame(frame);
      };
      const io = new IntersectionObserver(([e]) => {
        if (e.isIntersecting && !loopOn) {
          loopOn = true;
          last = performance.now();
          raf = requestAnimationFrame(frame);
        } else if (!e.isIntersecting && loopOn) {
          loopOn = false;
          cancelAnimationFrame(raf);
        }
      });
      io.observe(el);
      const ro = new ResizeObserver(resize);
      ro.observe(el);
      resize();

      cleanup = () => {
        loopOn = false;
        cancelAnimationFrame(raf);
        io.disconnect();
        ro.disconnect();
        for (const d of disposables) d.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      };
      if (disposed) cleanup();
    })().catch((error: unknown) => console.error("Helix scene failed", error));

    return () => {
      disposed = true;
      cleanup();
    };
  }, []);

  return <div className="helix" ref={host} />;
}
