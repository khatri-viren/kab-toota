/*
 * Stands in for what jsdom lacks: a WebGL renderer, layout, observers, media queries and a frame
 * clock. Everything else is real, including three's scene graph and the anime.js engine.
 *
 * Import this before any component. anime.js keeps the frame functions it finds when it loads.
 */
import { act, cleanup } from "@testing-library/react";
import type { Camera, Scene } from "three";
import { afterEach, beforeEach, vi } from "vitest";

// ---------- Frame clock ----------
let now = 1000;
let nextFrame = 1;
const frames = new Map<number, FrameRequestCallback>();
const requestFrame = (callback: FrameRequestCallback) => {
  frames.set(nextFrame, callback);
  return nextFrame++;
};
const cancelFrame = (id: number) => {
  frames.delete(id);
};
for (const target of [globalThis, window]) {
  target.requestAnimationFrame = requestFrame;
  target.cancelAnimationFrame = cancelFrame;
}
Object.defineProperty(performance, "now", { configurable: true, value: () => now });

/** Runs animation frames, 16 ms apart, for the given time. */
export async function advance(ms: number) {
  await act(async () => {
    for (let elapsed = 0; elapsed < ms; elapsed += 16) {
      now += 16;
      for (const id of [...frames.keys()]) {
        const callback = frames.get(id);
        frames.delete(id);
        callback?.(now);
      }
    }
  });
}

// ---------- Media queries and layout ----------
const media = { reducedMotion: false, finePointer: true };
export const prefer = (next: Partial<typeof media>) => Object.assign(media, next);
window.matchMedia = (query: string) =>
  ({
    matches: query.includes("prefers-reduced-motion") ? media.reducedMotion : media.finePointer,
    media: query,
  }) as MediaQueryList;

export const VIEW = { width: 1200, height: 800 };
Object.defineProperty(window, "innerWidth", { configurable: true, value: VIEW.width });
Object.defineProperty(window, "innerHeight", { configurable: true, value: VIEW.height });
Object.defineProperty(document.documentElement, "clientWidth", {
  configurable: true,
  value: VIEW.width,
});

let rects = new WeakMap<Element, DOMRect>();
/** Gives an element a position and size. Everything else fills the viewport. */
export const place = (el: Element, top: number, width: number, height: number) =>
  rects.set(el, new DOMRect(0, top, width, height));
Element.prototype.getBoundingClientRect = function () {
  return rects.get(this) ?? new DOMRect(0, 0, VIEW.width, VIEW.height);
};

export const setScrollY = (value: number) =>
  Object.defineProperty(window, "scrollY", { configurable: true, value });

export const movePointer = (clientX: number, clientY: number, pointerType = "mouse") =>
  window.dispatchEvent(new PointerEvent("pointermove", { clientX, clientY, pointerType }));

// ---------- Observers ----------
class FakeObserver {
  static all: FakeObserver[] = [];
  targets = new Set<Element>();
  constructor(readonly callback: (entries: unknown[], observer: unknown) => void) {
    FakeObserver.all.push(this);
  }
  observe(el: Element) {
    this.targets.add(el);
  }
  unobserve(el: Element) {
    this.targets.delete(el);
  }
  disconnect() {
    this.targets.clear();
  }
  takeRecords() {
    return [];
  }
}
class FakeIntersectionObserver extends FakeObserver {}
class FakeResizeObserver extends FakeObserver {}
vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
vi.stubGlobal("ResizeObserver", FakeResizeObserver);

const notify = (kind: typeof FakeObserver, target: Element, entry: object) =>
  act(async () => {
    const watching = FakeObserver.all.filter((o) => o instanceof kind && o.targets.has(target));
    if (watching.length === 0) throw new Error("Nothing observes this element");
    for (const o of watching) o.callback([{ target, ...entry }], o);
  });
export const showOnScreen = (el: Element, isIntersecting: boolean) =>
  notify(FakeIntersectionObserver, el, { isIntersecting });
export const resizeTo = (el: Element, width: number, height: number) => {
  place(el, 0, width, height);
  return notify(FakeResizeObserver, el, {});
};
export const isObserved = (el: Element) => FakeObserver.all.some((o) => o.targets.has(el));

// ---------- WebGL ----------
export class FakeRenderer {
  static all: FakeRenderer[] = [];
  /** "missing": the browser has no WebGL. "broken": setup fails after the context exists. */
  static webgl: "works" | "missing" | "broken" = "works";
  domElement = document.createElement("canvas");
  shadowMap = { enabled: false, type: 0 };
  renders = 0;
  /** What has been drawn since the last clear. */
  drawn: { scene: Scene; camera: Camera }[] = [];
  disposed = false;
  constructor() {
    if (FakeRenderer.webgl === "missing") throw new Error("Error creating WebGL context.");
    FakeRenderer.all.push(this);
  }
  setPixelRatio() {
    if (FakeRenderer.webgl === "broken") throw new Error("context lost");
  }
  setClearColor() {}
  setSize(width: number, height: number) {
    this.domElement.width = width;
    this.domElement.height = height;
  }
  clear() {
    this.drawn = [];
  }
  render(scene: Scene, camera: Camera) {
    this.renders++;
    this.drawn = [...this.drawn.filter((d) => d.scene !== scene), { scene, camera }];
  }
  dispose() {
    this.disposed = true;
  }
}
vi.mock("three", async (importOriginal) => ({
  ...(await importOriginal<typeof import("three")>()),
  WebGLRenderer: FakeRenderer,
}));

/** Lets a scene finish loading three.js and set itself up. */
export const settle = () =>
  act(async () => {
    await import("three");
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

// ---------- 2D canvas ----------
export const painted: string[] = [];
export const mirrored: unknown[] = [];
HTMLCanvasElement.prototype.getContext = function () {
  return {
    fillRect() {},
    clearRect() {},
    fillText: (text: string) => painted.push(text),
    drawImage: (source: unknown) => mirrored.push(source),
    measureText: (text: string) => ({
      width: text.length * 50,
      actualBoundingBoxAscent: 70,
      actualBoundingBoxDescent: 10,
    }),
  };
} as unknown as typeof HTMLCanvasElement.prototype.getContext;
Object.defineProperty(document, "fonts", {
  configurable: true,
  value: { ready: Promise.resolve() },
});

// ---------- anime.js scroll observers ----------
type Linked = { duration: number; seek: (time: number) => void; play: () => void };
type ScrollParams = { target: Element; onUpdate?: (self: { progress: number }) => void };
class FakeScroll {
  static all: FakeScroll[] = [];
  linked: Linked | null = null;
  constructor(readonly params: ScrollParams) {
    FakeScroll.all.push(this);
  }
  link(animation: Linked) {
    this.linked = animation;
    return this;
  }
  revert() {
    FakeScroll.all = FakeScroll.all.filter((s) => s !== this);
    return this;
  }
}
vi.mock("animejs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("animejs")>()),
  onScroll: (params: ScrollParams) => new FakeScroll(params),
}));

const scrollsOf = (target: Element) => {
  const found = FakeScroll.all.filter((s) => s.params.target === target);
  if (found.length === 0) throw new Error("Nothing scrolls with this element");
  return found;
};
export const followsScroll = (target: Element) =>
  FakeScroll.all.some((s) => s.params.target === target);
/** Scrolls a pinned or synced element to a point between 0 and 1. */
export const scrollThrough = (target: Element, progress: number) =>
  act(async () => {
    for (const s of scrollsOf(target)) {
      s.linked?.seek(progress * s.linked.duration);
      s.params.onUpdate?.({ progress });
    }
  });
/** Scrolls an element into view, which starts its one-off animation. */
export const scrollIntoView = (target: Element) =>
  act(async () => {
    for (const s of scrollsOf(target)) s.linked?.play();
  });

beforeEach(() => {
  prefer({ reducedMotion: false, finePointer: true });
  setScrollY(0);
  FakeRenderer.webgl = "works";
  FakeRenderer.all = [];
  FakeObserver.all = [];
  rects = new WeakMap();
  painted.length = 0;
  mirrored.length = 0;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
