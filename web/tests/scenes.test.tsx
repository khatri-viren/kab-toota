// @vitest-environment jsdom
import {
  advance,
  FakeRenderer,
  isObserved,
  movePointer,
  painted,
  prefer,
  resizeTo,
  scrollThrough,
  setScrollY,
  settle,
  showOnScreen,
} from "./support/browser";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import type { Color, LineBasicMaterial, LineSegments, Mesh, ShaderMaterial } from "three";
import { describe, expect, it, vi } from "vitest";
import { CommitField } from "../app/components/CommitField";
import { Dawn } from "../app/components/Dawn";
import { GlassMark } from "../app/components/GlassMark";
import { Helix3D } from "../app/components/Helix3D";
import { Observer } from "../app/components/Observer";

const get = (root: ParentNode, selector: string) => {
  const el = root.querySelector<HTMLElement>(selector);
  if (!el) throw new Error(`No ${selector}`);
  return el;
};

async function show(ui: ReactElement, host: string) {
  const view = render(ui);
  await settle();
  const [renderer] = FakeRenderer.all;
  return { ...view, renderer, host: get(view.container, host) };
}

const uniformsOf = (renderer: FakeRenderer, index = 0) =>
  ((renderer.drawn[index].scene.children[0] as Mesh).material as ShaderMaterial).uniforms;

describe.each([
  ["Commit field", <CommitField key="c" />, ".field"],
  ["Dawn", <Dawn key="d" />, ".dawn-gl"],
  ["Glass mark", <GlassMark key="g" />, ".glassmark"],
  ["Helix", <Helix3D key="h" step={0} />, ".helix"],
  ["Observer", <Observer key="o" />, ".observer-gl"],
])("%s scene", (name, ui, selector) => {
  it("draws only while it is on screen", async () => {
    const { renderer, host } = await show(ui, selector);
    await showOnScreen(host, true);
    await advance(100);
    const drawn = renderer.renders;
    expect(drawn).toBeGreaterThan(0);

    await showOnScreen(host, false);
    await advance(100);
    expect(renderer.renders).toBe(drawn);

    await showOnScreen(host, true);
    await advance(100);
    expect(renderer.renders).toBeGreaterThan(drawn);
  });

  it("fits its container and is hidden from screen readers", async () => {
    const { host } = await show(ui, selector);
    await resizeTo(host, 390, 700);
    const canvas = get(host, "canvas");
    expect([canvas.style.width, canvas.style.height]).toEqual(["390px", "700px"]);
    expect(canvas.closest("[aria-hidden=true]")).not.toBeNull();
  });

  it("releases everything when it is removed", async () => {
    const { renderer, host, unmount } = await show(ui, selector);
    await showOnScreen(host, true);
    await advance(50);
    const drawn = renderer.renders;
    unmount();
    await advance(100);
    expect(renderer.disposed).toBe(true);
    expect(renderer.renders).toBe(drawn);
    expect(host.querySelector("canvas")).toBeNull();
    expect(isObserved(host)).toBe(false);
  });

  it("creates nothing when it is removed while loading", async () => {
    render(ui).unmount();
    await settle();
    expect(FakeRenderer.all).toHaveLength(0);
  });

  it("leaves the page alone without WebGL", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    FakeRenderer.webgl = "missing";
    const { host } = await show(ui, selector);
    expect(host.querySelector("canvas")).toBeNull();
    expect(logged).not.toHaveBeenCalled();
  });

  it("logs a setup failure instead of leaving it unhandled", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    FakeRenderer.webgl = "broken";
    await show(ui, selector);
    expect(logged).toHaveBeenCalledExactlyOnceWith(`${name} scene failed`, expect.any(Error));
  });
});

describe("CommitField", () => {
  const hud = (root: ParentNode) => get(root, ".hud").textContent;

  it("plays the bisect to its verdict, then offers a replay", async () => {
    const { container } = await show(<CommitField />, ".field");
    await advance(1000);
    expect(hud(container)).toContain("candidates 32");
    expect(hud(container)).toContain("verdict searching");
    expect(screen.queryByRole("button", { name: /^Replay/ })).toBeNull();

    await advance(4000);
    expect(hud(container)).toContain("candidates 16");
    expect(hud(container)).toContain("probe 1 / 5");

    await advance(13000);
    expect(hud(container)).toContain("candidates 1probe 5 / 5");
    expect(hud(container)).toContain("verdict identified");

    fireEvent.click(screen.getByRole("button", { name: /^Replay/ }));
    await advance(1000);
    expect(hud(container)).toContain("verdict searching");
    expect(screen.queryByRole("button", { name: /^Replay/ })).toBeNull();
  });

  it("pauses and resumes from the same point", async () => {
    const { container, renderer } = await show(<CommitField />, ".field");
    await advance(5000);
    fireEvent.click(screen.getByRole("button", { name: "Pause motion" }));
    const drawn = renderer.renders;
    await advance(20000);
    expect(renderer.renders).toBe(drawn);
    expect(hud(container)).toContain("probe 1 / 5");

    fireEvent.click(screen.getByRole("button", { name: "Play motion" }));
    await advance(14000);
    expect(hud(container)).toContain("verdict identified");
  });

  it("shows the finished bisect without moving under reduced motion", async () => {
    prefer({ reducedMotion: true });
    const { container, renderer } = await show(<CommitField />, ".field");
    expect(hud(container)).toContain("verdict identified");
    const drawn = renderer.renders;
    expect(drawn).toBeGreaterThan(0);
    await advance(1000);
    expect(renderer.renders).toBe(drawn);
  });

  it("moves the camera in on scroll and back on narrow screens", async () => {
    const { renderer, host } = await show(<CommitField />, ".field");
    await advance(100);
    const distance = () => renderer.drawn[0].camera.position.z;
    const start = distance();
    setScrollY(800);
    await advance(50);
    expect(distance()).toBeCloseTo(start / 2);

    setScrollY(0);
    await resizeTo(host, 390, 800);
    await advance(50);
    expect(distance()).toBeGreaterThan(start);
  });

  it("drifts with the pointer", async () => {
    const { renderer } = await show(<CommitField />, ".field");
    movePointer(1200, 400);
    await advance(3000);
    expect(renderer.drawn[0].camera.position.x).toBeCloseTo(0.9, 1);
  });
});

describe("Dawn", () => {
  it("turns night into morning with the scroll", async () => {
    const { container, renderer, host } = await show(<Dawn />, ".dawn-gl");
    const section = get(container, ".dawn");
    const sun = () => Number.parseFloat(get(container, ".dawn-stage").style.getPropertyValue("--sun"));
    await showOnScreen(host, true);

    await scrollThrough(section, 0.05);
    expect(get(container, ".hud").textContent).toBe("light 5%shift ending");
    expect(sun()).toBe(0);

    await scrollThrough(section, 1);
    await advance(50);
    expect(get(container, ".hud").textContent).toBe("light 100%shift over");
    expect(sun()).toBe(165);
    expect(uniformsOf(renderer).uP.value).toBe(1);
  });

  it("stays in its morning state under reduced motion", async () => {
    prefer({ reducedMotion: true });
    const { container, renderer, host } = await show(<Dawn />, ".dawn-gl");
    await showOnScreen(host, true);
    await advance(200);
    expect(get(container, ".hud").textContent).toBe("light 100%shift over");
    expect(uniformsOf(renderer).uTime.value).toBe(0);
  });
});

describe("GlassMark", () => {
  it("writes the wordmark, and the caption in capitals", async () => {
    await show(<GlassMark text="kab toota" variant="lens" caption="check / prove" />, ".glassmark");
    expect(painted).toEqual(["kab toota", "CHECK / PROVE"]);
  });

  it("moves the lens with the cursor, but keeps it inside the frame", async () => {
    const { renderer, host } = await show(<GlassMark variant="lens" className="mark" />, ".mark");
    await showOnScreen(host, true);
    movePointer(1200, 0);
    await advance(4000);
    const { uPill } = uniformsOf(renderer);
    expect(uPill.value.x).toBeCloseTo(0.9 * 1200, 0);
    expect(uPill.value.y).toBeCloseTo(0.8 * 800, 0);

    // Too far below to matter.
    movePointer(0, 5000);
    await advance(1000);
    expect(uPill.value.x).toBeCloseTo(0.9 * 1200, 0);
  });

  it("slides the pill sideways only", async () => {
    const { renderer, host } = await show(<GlassMark />, ".glassmark");
    await showOnScreen(host, true);
    movePointer(300, 0);
    await advance(4000);
    const { uPill } = uniformsOf(renderer);
    expect(uPill.value.x).toBeCloseTo(300, 0);
    expect(uPill.value.y).toBe(400);
  });

  it("skips the entrance and the wandering under reduced motion", async () => {
    prefer({ reducedMotion: true });
    const { renderer, host } = await show(<GlassMark />, ".glassmark");
    const { uIntro, uPill } = uniformsOf(renderer);
    expect(uIntro.value).toBe(1);
    const x = uPill.value.x;
    await showOnScreen(host, true);
    await advance(2000);
    expect(uPill.value.x).toBe(x);
  });
});

describe("Helix3D", () => {
  const nodesOf = (renderer: FakeRenderer) =>
    renderer.drawn[0].scene.children[0].children.slice(1, 18) as LineSegments[];
  const looks = (node: LineSegments) => {
    const { color, opacity } = node.material as LineBasicMaterial;
    return { red: isRed(color), opacity, scale: node.scale.x };
  };
  const isRed = (color: Color) => color.r > 0.9 && color.g < 0.4;
  const SUSPECT = 11;

  it("reshapes the history for each agent", async () => {
    const { renderer, host, rerender } = await show(<Helix3D step={0} />, ".helix");
    await showOnScreen(host, true);
    const at = async (step: number) => {
      rerender(<Helix3D step={step} />);
      await advance(4000);
      return nodesOf(renderer).map(looks);
    };

    const check = await at(0);
    expect(check[16]).toMatchObject({ red: true });
    expect(check[0].scale).toBeCloseTo(1.8);

    const search = await at(1);
    expect(search[SUSPECT].opacity).toBeGreaterThan(search[3].opacity);

    const repair = await at(2);
    expect(repair.map((n) => n.red).indexOf(true)).toBe(SUSPECT);
    expect(repair[SUSPECT].scale).toBeCloseTo(2.4);

    const prove = await at(3);
    expect(prove.some((n) => n.red)).toBe(false);

    const report = await at(4);
    expect(report[SUSPECT].red).toBe(true);
    // The helix has folded into one flat column.
    for (const node of nodesOf(renderer)) {
      expect(node.position.x).toBeCloseTo(0);
      expect(node.position.z).toBeCloseTo(0);
    }
  });

  it("jumps straight to each step under reduced motion", async () => {
    prefer({ reducedMotion: true });
    const { renderer, host, rerender } = await show(<Helix3D step={0} />, ".helix");
    await showOnScreen(host, true);
    rerender(<Helix3D step={2} />);
    await advance(16);
    expect(looks(nodesOf(renderer)[SUSPECT])).toEqual({ red: true, opacity: 1, scale: 2.4 });
  });
});

describe("Observer", () => {
  it("moves from the eye to the room to the wall of commits", async () => {
    const { container, renderer, host } = await show(<Observer />, ".observer-gl");
    const section = get(container, ".observer");
    const line = () => get(container, ".observer-line[data-on]").textContent;
    await showOnScreen(host, true);

    await scrollThrough(section, 0);
    await advance(50);
    expect(get(container, ".hud").textContent).toContain("observer watching");
    expect(line()).toContain("An agent watches the build.");
    expect(renderer.drawn).toHaveLength(1);
    expect(uniformsOf(renderer).uAlpha.value).toBe(1);

    await scrollThrough(section, 0.3);
    await advance(50);
    expect(renderer.drawn).toHaveLength(2);

    await scrollThrough(section, 0.45);
    await advance(50);
    expect(get(container, ".hud").textContent).toContain("observer lighting");
    expect(line()).toContain("Only a failing test");
    expect(renderer.drawn).toHaveLength(1);

    await scrollThrough(section, 1);
    await advance(50);
    expect(get(container, ".hud").textContent).toContain("observer splitting");
    expect(get(container, ".hud").textContent).toContain("commits 72");
    expect(line()).toContain("One of them is red.");
    // The red commit stands in the wall, slightly larger than the rest.
    const red = renderer.drawn[0].scene.children.at(-1) as Mesh;
    expect(red.scale.x).toBeCloseTo(1.15);
    expect(red.position.z).toBeCloseTo(-0.6);
  });

  it("looks at the cursor and blinks", async () => {
    const { renderer, host } = await show(<Observer />, ".observer-gl");
    await showOnScreen(host, true);
    movePointer(1200, 0);
    await advance(2000);
    const eye = uniformsOf(renderer);
    expect(eye.uLook.value.x).toBeCloseTo(1);
    expect(eye.uLook.value.y).toBeCloseTo(1);
    expect(eye.uOpen.value).toBe(1);

    await advance(600);
    expect(eye.uOpen.value).toBeLessThan(0.5);
    await advance(400);
    expect(eye.uOpen.value).toBe(1);
  });

  it("keeps the eye still under reduced motion", async () => {
    prefer({ reducedMotion: true });
    const { renderer, host } = await show(<Observer />, ".observer-gl");
    await showOnScreen(host, true);
    await advance(2600);
    const eye = uniformsOf(renderer);
    expect(eye.uLook.value.toArray()).toEqual([0, 0]);
    expect(eye.uOpen.value).toBe(1);
  });
});
