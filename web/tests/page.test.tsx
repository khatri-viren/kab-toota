// @vitest-environment jsdom
import {
  advance,
  followsScroll,
  isObserved,
  mirrored,
  movePointer,
  place,
  prefer,
  scrollIntoView,
  scrollThrough,
  settle,
  showOnScreen,
  VIEW,
} from "./support/browser";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CopyCommand } from "../app/components/CopyCommand";
import { HeroLens } from "../app/components/HeroLens";
import { Manifesto } from "../app/components/Manifesto";
import { NightShift } from "../app/components/NightShift";
import { Reveal } from "../app/components/Reveal";
import { Stats } from "../app/components/Stats";
import { VerdictStage } from "../app/components/VerdictStage";
import Home from "../app/page";

const get = (root: ParentNode, selector: string) => {
  const el = root.querySelector<HTMLElement>(selector);
  if (!el) throw new Error(`No ${selector}`);
  return el;
};

describe("landing page", () => {
  it("has a target for every in-page link", async () => {
    const { container } = render(<Home />);
    await settle();
    const links = [...container.querySelectorAll('a[href^="#"]')].map((a) => a.getAttribute("href"));
    expect(links).toContain("#main");
    for (const href of links) expect(container.querySelector(href ?? "")).not.toBeNull();
  });

  it("lets keyboard users into the scrolling cases table through its links", async () => {
    render(<Home />);
    await settle();
    const links = within(screen.getByRole("table")).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      "https://github.com/nodeca/js-yaml",
      "https://github.com/janl/mustache.js",
      "https://github.com/jashkenas/underscore",
    ]);
  });
});

describe("CopyCommand", () => {
  const setClipboard = (writeText: (text: string) => Promise<void>) =>
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });

  it("copies every line and confirms for a moment", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const writeText = vi.fn(async () => {});
      setClipboard(writeText);
      render(<CopyCommand lines={["npm ci", "npm test"]} />);
      await act(async () => fireEvent.click(screen.getByRole("button")));
      expect(writeText).toHaveBeenCalledExactlyOnceWith("npm ci\nnpm test");
      expect(screen.getByRole("button").textContent).toBe("Copied");
      await act(async () => {
        vi.advanceTimersByTime(1800);
      });
      expect(screen.getByRole("button").textContent).toBe("Copy commands");
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not claim success when the browser refuses", async () => {
    setClipboard(async () => {
      throw new Error("denied");
    });
    render(<CopyCommand lines={["npm ci"]} />);
    await act(async () => fireEvent.click(screen.getByRole("button")));
    expect(screen.getByRole("button").textContent).toBe("Copy commands");
  });
});

describe("Stats", () => {
  const items = [
    { value: 247, label: "Commits" },
    { value: 54, decimals: 1, suffix: "s", label: "Time" },
  ];

  it("counts up once in view and ends on the exact figures", async () => {
    const { container } = render(<Stats items={items} />);
    const figures = () => [...container.querySelectorAll("[data-value]")].map((n) => n.textContent);
    expect(figures()).toEqual(["0", "0.0"]);
    await scrollIntoView(get(container, ".stats"));
    await advance(300);
    expect(Number(figures()[0])).toBeGreaterThan(0);
    expect(Number(figures()[0])).toBeLessThan(247);
    await advance(2000);
    expect(figures()).toEqual(["247", "54.0"]);
  });

  it("shows the figures straight away under reduced motion", () => {
    prefer({ reducedMotion: true });
    const { container } = render(<Stats items={items} />);
    expect(get(container, "dl").textContent).toBe("Commits247Time54.0s");
  });
});

describe("Manifesto", () => {
  const opacities = (root: ParentNode) =>
    [...root.querySelectorAll<HTMLElement>(".w")].map((w) => w.style.opacity);

  it("lights its words in reading order", async () => {
    const { container, unmount } = render(<Manifesto text="one two three" dimFrom={2} />);
    const text = get(container, "p");
    expect(container.querySelectorAll(".w-dim")).toHaveLength(1);
    await scrollThrough(text, 0.5);
    const [first, , last] = opacities(container).map(Number);
    expect(first).toBeGreaterThan(last);
    await scrollThrough(text, 1);
    expect(opacities(container)).toEqual(["1", "1", "1"]);
    unmount();
    expect(followsScroll(text)).toBe(false);
  });

  it("leaves its words to the hero lens when driven", () => {
    const { container } = render(<Manifesto text="one two" driven />);
    expect(followsScroll(get(container, "p"))).toBe(false);
    expect(opacities(container)).toEqual(["", ""]);
  });
});

describe("Reveal", () => {
  const group = (
    <div data-reveal>
      <p>one</p>
      <p>two</p>
    </div>
  );
  const page = (
    <>
      {group}
      <Reveal />
    </>
  );

  it("fades a group in when it scrolls into view", async () => {
    const { container } = render(page);
    const items = [...container.querySelectorAll("p")];
    expect(items.map((p) => p.style.opacity)).toEqual(["0", "0"]);
    await scrollIntoView(get(container, "[data-reveal]"));
    await advance(1500);
    expect(items.map((p) => p.style.opacity)).toEqual(["1", "1"]);
  });

  it("hides nothing under reduced motion", () => {
    prefer({ reducedMotion: true });
    const { container } = render(page);
    expect(get(container, "p").style.opacity).toBe("");
  });
});

describe("NightShift", () => {
  it("steps through the agents, and stays on the last one at the end", async () => {
    const steps = ["check", "search"].map((tag) => ({ tag, name: tag, body: "", meta: "" }));
    const { container } = render(<NightShift steps={steps} />);
    await settle();
    const active = () => get(container, ".step[data-active] h3").textContent;
    expect(active()).toBe("check");
    await scrollThrough(get(container, ".shift"), 0.5);
    expect(active()).toBe("search");
    await scrollThrough(get(container, ".shift"), 1);
    expect(active()).toBe("search");
    expect(get(container, "figcaption").textContent).toContain("step 2 of 2");
  });
});

describe("VerdictStage", () => {
  it("fills one tab after another", async () => {
    const items = ["identified", "flaky"].map((id) => ({ id, title: id, body: "", signals: ["x"] }));
    const { container } = render(<VerdictStage items={items} />);
    const bars = () =>
      [...container.querySelectorAll<HTMLElement>(".vstage-bar")].map((b) => b.style.transform);
    await scrollThrough(get(container, ".vstage"), 0.25);
    expect(get(container, ".glass-card[data-on] h3").textContent).toBe("identified");
    expect(bars()).toEqual(["scaleX(0.5)", "scaleX(0)"]);
    await scrollThrough(get(container, ".vstage"), 1);
    expect(get(container, ".glass-card[data-on] h3").textContent).toBe("flaky");
    expect(bars()).toEqual(["scaleX(1)", "scaleX(1)"]);
  });
});

describe("HeroLens", () => {
  const PINNED = VIEW.height * 3;

  async function showHero() {
    const view = render(
      <div className="hero-pin">
        <section className="hero">
          <div className="field">
            <canvas width={300} height={200} />
          </div>
          <HeroLens caption="check / prove" />
          <div className="hero-copy">
            <h1 id="hero-title">when did this break?</h1>
          </div>
        </section>
        <section className="lens-stage">
          <span className="w">a</span>
          <span className="w">b</span>
        </section>
      </div>,
    );
    const pin = get(view.container, ".hero-pin");
    /** Scrolls the pinned hero: 0 at its top, 1 when the page moves on. */
    const scrollTo = (progress: number) =>
      place(pin, -progress * (PINNED - VIEW.height), VIEW.width, PINNED);
    scrollTo(0);
    return {
      ...view,
      pin,
      scrollTo,
      lens: get(view.container, ".hero-lens"),
      stage: get(view.container, ".lens-stage"),
    };
  }

  it("magnifies the hero under the cursor", async () => {
    const { container, pin, lens, stage } = await showHero();
    await showOnScreen(pin, true);
    await advance(100);
    expect(lens.style.visibility).toBe("hidden");
    expect(stage.style.clipPath).toBe("inset(50% 50% 50% 50%)");

    movePointer(600, 400, "touch");
    await advance(500);
    expect(lens.style.visibility).toBe("hidden");

    movePointer(600, 400);
    await advance(3000);
    expect(lens.style.visibility).toBe("visible");
    expect([lens.style.width, lens.style.height]).toEqual(["260px", "230px"]);
    expect(mirrored.at(-1)).toBe(get(container, ".field canvas"));

    // The magnified copy must not duplicate ids or take focus.
    expect(container.querySelectorAll("#hero-title")).toHaveLength(1);
    expect(get(lens, ".hero-copy").hasAttribute("inert")).toBe(true);
  });

  it("opens onto the next section, then lights its words", async () => {
    const { pin, lens, stage, scrollTo } = await showHero();
    const words = () =>
      [...stage.querySelectorAll<HTMLElement>(".w")].map((w) => Number(w.style.opacity));
    await showOnScreen(pin, true);
    scrollTo(0.36);
    await advance(100);
    expect([lens.style.width, lens.style.height]).toEqual(["1200px", "800px"]);
    expect(lens.style.visibility).toBe("hidden");
    expect(stage.style.clipPath).toBe("inset(0.0px 0.0px 0.0px 0.0px round 0.0px)");
    expect(words()).toEqual([0.16, 0.16]);
    scrollTo(1);
    await advance(50);
    expect(words()).toEqual([1, 1]);
  });

  it("stops off screen and puts the page back when removed", async () => {
    const { pin, lens, stage, scrollTo, unmount } = await showHero();
    await showOnScreen(pin, true);
    scrollTo(0.2);
    await advance(100);
    expect(lens.style.visibility).toBe("visible");
    await showOnScreen(pin, false);
    expect(lens.style.visibility).toBe("hidden");
    await advance(100);
    expect(lens.style.visibility).toBe("hidden");

    unmount();
    expect(pin.classList.contains("is-lens")).toBe(false);
    expect(stage.style.clipPath).toBe("");
    expect(get(stage, ".w").style.opacity).toBe("");
    expect(isObserved(pin)).toBe(false);
  });

  it("makes no copy for touch screens", async () => {
    prefer({ finePointer: false });
    const { lens } = await showHero();
    expect(lens.querySelector(".hero-copy")).toBeNull();
  });

  it("leaves the sections in place under reduced motion", async () => {
    prefer({ reducedMotion: true });
    const { pin, lens } = await showHero();
    expect(pin.classList.contains("is-lens")).toBe(false);
    expect(lens.querySelector(".hero-copy")).toBeNull();
  });
});
