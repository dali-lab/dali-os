import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/s3.server", () => ({ putObject: vi.fn() }));

import {
  googleSlidesDeckId,
  importSlidesFromLink,
  MAX_LINK_SLIDES,
  parseGooglePresentPages,
  SlideImportError,
} from "../google-slides.server";

const DECK = "1mC5OehKtEuyABOjxYGF-dxwVq6gNeboVSs6dYNdtDkg";
const PNG = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
const STORED = /^\/api\/upload\/raw\?key=uploads%2Fdoc-images%2Fslides%2F[0-9a-f-]{36}-/;

const fetchMock = vi.fn();
const putObject = vi.fn();
const deps = { fetch: fetchMock, putObject, resolveHost: async () => ["142.250.80.46"] };

const slideSection = (pageId: string, text: string) =>
  `<div class="slide"><section class="slide-content" aria-label="Slide" style="background-image: url(https://docs.google.com/presentation/d/${DECK}/viewpage?pageid=${pageId}&amp;rev=1&amp;w=960);"><div class="shape"><p style="x">${text}</p></div></section></div>`;
const presentHtml = (...slides: [string, string][]) => `<html><body>${slides.map(([id, t]) => slideSection(id, t)).join("")}</body></html>`;
const png = () => new Response(PNG, { status: 200, headers: { "content-type": "image/png" } });

beforeEach(() => {
  vi.resetAllMocks();
  putObject.mockResolvedValue(undefined);
});

describe("googleSlidesDeckId", () => {
  it("reads the deck id from edit, present and account links", () => {
    expect(googleSlidesDeckId(`https://docs.google.com/presentation/d/${DECK}/edit?usp=sharing`)).toBe(DECK);
    expect(googleSlidesDeckId(`https://docs.google.com/presentation/u/1/d/${DECK}/present`)).toBe(DECK);
    expect(googleSlidesDeckId(` https://docs.google.com/presentation/d/${DECK} `)).toBe(DECK);
  });

  it("rejects anything that is not a Slides deck link", () => {
    expect(googleSlidesDeckId(`http://docs.google.com/presentation/d/${DECK}/edit`)).toBeNull();
    expect(googleSlidesDeckId(`https://docs.google.com/document/d/${DECK}/edit`)).toBeNull();
    expect(googleSlidesDeckId(`https://evil.example/presentation/d/${DECK}/edit`)).toBeNull();
    expect(googleSlidesDeckId(`https://docs.google.com/presentation/d/${DECK}/export/png?pageid=p1`)).toBeNull();
    expect(googleSlidesDeckId("not a link")).toBeNull();
  });
});

describe("parseGooglePresentPages", () => {
  it("lists slides in order with their text, once each", () => {
    const html = presentHtml(["g1_0_0", "Intro to UI/UX &amp; <b>research</b>"], ["g1_0_5", ""], ["g1_0_0", "dupe"]);
    expect(parseGooglePresentPages(html)).toEqual([
      { pageId: "g1_0_0", text: "Intro to UI/UX & research" },
      { pageId: "g1_0_5", text: "" },
    ]);
  });

  it("keeps slide text as plain text, with no tags or angle brackets", () => {
    const html = presentHtml(
      ["g1", "&lt;script&gt;alert(1)&lt;/script&gt; Hi"],
      ["g2", "<scr<b>ipt>bad()</scr</b>ipt> a &amp;lt;b&amp;gt; b"],
      ["g3", "&lt;img src=x onerror=alert(1)&gt;"],
    );
    const texts = parseGooglePresentPages(html).map((p) => p.text);
    expect(texts).toEqual(["scriptalert(1)/script Hi", "iptbad()ipt a &lt;b&gt; b", "img src=x onerror=alert(1)"]);
    for (const text of texts) expect(text).not.toMatch(/[<>]/);
  });

  it("finds nothing on a sign-in page", () => {
    expect(parseGooglePresentPages("<html><body>Sign in to continue</body></html>")).toEqual([]);
  });
});

describe("importSlidesFromLink", () => {
  it("copies every slide of a deck into DALI, in order, with its text as alt", async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url.endsWith("/htmlpresent") ? new Response(presentHtml(["g1", "First"], ["g2", "Second"])) : png(),
    );
    const result = await importSlidesFromLink(`https://docs.google.com/presentation/d/${DECK}/edit`, deps);
    expect(fetchMock.mock.calls[0]![0]).toBe(`https://docs.google.com/presentation/d/${DECK}/htmlpresent`);
    const imageUrls = fetchMock.mock.calls.slice(1).map((c) => c[0]);
    expect(imageUrls).toEqual([
      `https://docs.google.com/presentation/d/${DECK}/export/png?pageid=g1`,
      `https://docs.google.com/presentation/d/${DECK}/export/png?pageid=g2`,
    ]);
    expect(result.failed).toBe(0);
    expect(result.truncated).toBe(false);
    expect(result.images.map((i) => i.alt)).toEqual(["First", "Second"]);
    for (const i of result.images) expect(i.src).toMatch(STORED);
    expect(putObject).toHaveBeenCalledTimes(2);
  });

  it("follows Google's redirect to the image host", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.endsWith("/htmlpresent")) return new Response(presentHtml(["g1", "Only"]));
      if (url.includes("export/png")) return new Response(null, { status: 307, headers: { location: "https://doc-0c.googleusercontent.com/x.png" } });
      return png();
    });
    const result = await importSlidesFromLink(`https://docs.google.com/presentation/d/${DECK}/edit`, deps);
    expect(result.images).toHaveLength(1);
    expect(fetchMock.mock.calls.at(-1)![0]).toBe("https://doc-0c.googleusercontent.com/x.png");
  });

  it("counts slides that could not be copied and keeps the rest", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.endsWith("/htmlpresent")) return new Response(presentHtml(["g1", "A"], ["g2", "B"]));
      return url.endsWith("g2") ? new Response("nope", { status: 500 }) : png();
    });
    const result = await importSlidesFromLink(`https://docs.google.com/presentation/d/${DECK}/edit`, deps);
    expect(result.images.map((i) => i.alt)).toEqual(["A"]);
    expect(result.failed).toBe(1);
  });

  it("stops at the slide limit and says so", async () => {
    const many = Array.from({ length: MAX_LINK_SLIDES + 2 }, (_, i) => [`g${i}`, `S${i}`] as [string, string]);
    fetchMock.mockImplementation(async (url: string) => (url.endsWith("/htmlpresent") ? new Response(presentHtml(...many)) : png()));
    const result = await importSlidesFromLink(`https://docs.google.com/presentation/d/${DECK}/edit`, deps);
    expect(result.images).toHaveLength(MAX_LINK_SLIDES);
    expect(result.truncated).toBe(true);
  });

  it("asks for link sharing when the deck can't be opened", async () => {
    fetchMock.mockResolvedValue(new Response("<html>Sign in</html>"));
    await expect(importSlidesFromLink(`https://docs.google.com/presentation/d/${DECK}/edit`, deps)).rejects.toThrow(
      /anyone with the link can view/,
    );
    expect(putObject).not.toHaveBeenCalled();
  });

  it("copies a plain image link as one slide", async () => {
    fetchMock.mockResolvedValue(png());
    const result = await importSlidesFromLink("https://example.com/diagram.png", deps);
    expect(result.images).toEqual([{ src: expect.stringMatching(STORED), alt: "" }]);
  });

  it("refuses a link that is neither a deck nor a copyable image", async () => {
    fetchMock.mockResolvedValue(new Response("<html></html>", { headers: { "content-type": "text/html" } }));
    await expect(importSlidesFromLink("https://example.com/page", deps)).rejects.toBeInstanceOf(SlideImportError);
    await expect(importSlidesFromLink("http://10.0.0.1/a.png", { ...deps, resolveHost: async () => ["10.0.0.1"] })).rejects.toBeInstanceOf(
      SlideImportError,
    );
  });
});
