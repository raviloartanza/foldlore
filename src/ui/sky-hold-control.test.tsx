// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SkyHoldControl } from "./sky-hold-control";
import { setSkyStill, SKY_STILL_KEY, skyStillScript } from "./sky-still";

const root = document.documentElement;
const held = () => root.hasAttribute("data-sky-still");
/** What the browser does with the inline script in <head>. */
const loadPage = () => new Function(skyStillScript())();

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  root.removeAttribute("data-sky-still");
});
afterEach(cleanup);

describe("a sky held still", () => {
  it("moves at a first visit", () => {
    loadPage();
    expect(held()).toBe(false);
  });

  it("is still before the first paint where it was held on the last visit", () => {
    setSkyStill(true);
    expect(localStorage.getItem(SKY_STILL_KEY)).not.toBeNull();
    root.removeAttribute("data-sky-still");
    loadPage();
    expect(held()).toBe(true);
    setSkyStill(false);
    loadPage();
    expect(held()).toBe(false);
  });

  it("is held for the visit all the same where the browser keeps nothing", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("refused");
    });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("refused");
    });
    expect(loadPage).not.toThrow();
    setSkyStill(true);
    expect(held()).toBe(true);
  });
});

describe("the button that holds it", () => {
  const button = () => screen.getByRole("button");

  it("says what a press will do, and does it", async () => {
    render(<SkyHoldControl />);
    expect(button().getAttribute("aria-label")).toBe("Hold the sky still");
    await act(async () => fireEvent.click(button()));
    expect(held()).toBe(true);
    expect(button().getAttribute("aria-label")).toBe("Let the sky move");
    await act(async () => fireEvent.click(button()));
    expect(held()).toBe(false);
    expect(button().getAttribute("aria-label")).toBe("Hold the sky still");
  });

  it("starts from what was remembered", () => {
    localStorage.setItem(SKY_STILL_KEY, "1");
    loadPage();
    render(<SkyHoldControl />);
    expect(button().getAttribute("aria-label")).toBe("Let the sky move");
  });

  it("is a line of words in the menu, and tells the one in the corner", async () => {
    render(
      <>
        <SkyHoldControl />
        <SkyHoldControl inMenu />
      </>,
    );
    const [round, line] = screen.getAllByRole("button");
    expect(line.textContent).toBe("Hold the sky still");
    await act(async () => fireEvent.click(line));
    expect(round.getAttribute("aria-label")).toBe("Let the sky move");
  });
});
