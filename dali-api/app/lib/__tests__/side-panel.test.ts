import { describe, expect, it } from "vitest";
import {
  formatSidePanel,
  isGlobalSidePanel,
  namedRecordPanel,
  parseGlobalSidePanel,
  parseSidePanel,
  rememberReplacedRecord,
  takeReplacedRecord,
  resolvePanelLoad,
  sidePanelForUrl,
  sidePanelHref,
  tabUrlWithSidePanel,
  visibleSidePanel,
  withSidePanel,
} from "~/lib/side-panel";

describe("side panel param", () => {
  it("round-trips a document panel", () => {
    const panel = parseSidePanel("doc:abc_123-x");
    expect(panel).toEqual({ type: "doc", id: "abc_123-x" });
    expect(formatSidePanel(panel!)).toBe("doc:abc_123-x");
    expect(sidePanelHref(panel!)).toBe("/documents/abc_123-x");
  });

  it("round-trips a help article panel, whose full page is the article in Help", () => {
    const panel = parseSidePanel("help:using-drive");
    expect(panel).toEqual({ type: "help", id: "using-drive" });
    expect(formatSidePanel(panel!)).toBe("help:using-drive");
    expect(sidePanelHref(panel!)).toBe("/help/articles/using-drive");
  });

  it("round-trips the Ask panel, which has no full page", () => {
    const panel = parseSidePanel("ask:dali");
    expect(panel).toEqual({ type: "ask", id: "dali" });
    expect(formatSidePanel(panel!)).toBe("ask:dali");
    expect(sidePanelHref(panel!)).toBeNull();
  });

  it.each(["ask:other", "ask:", "ask:dali/x"])("rejects the Ask panel with another id: %p", (value) => {
    expect(parseSidePanel(value)).toBeNull();
  });

  it("keeps the Ask panel open beside any page, documents included", () => {
    expect(visibleSidePanel({ pathname: "/documents/dali", search: "?side=ask:dali" }, null)).toEqual({
      type: "ask",
      id: "dali",
    });
  });

  it.each([null, undefined, "", "doc", ":abc", "doc:", "doc:a/b", "doc:a?b"])(
    "rejects %p",
    (value) => {
      expect(parseSidePanel(value)).toBeNull();
    },
  );

  it("names the panel for a document url", () => {
    expect(sidePanelForUrl("/documents/abc")).toEqual({ type: "doc", id: "abc" });
    expect(sidePanelForUrl("/documents/abc?comment=1")).toEqual({ type: "doc", id: "abc" });
    expect(sidePanelForUrl("/documents/abc/export")).toBeNull();
    expect(sidePanelForUrl("/projects/abc")).toBeNull();
  });
});

describe("resolvePanelLoad", () => {
  const redirect = (to: string, status = 302) =>
    new Response(null, { status, headers: { Location: to } });

  it("follows a redirect to another document", () => {
    expect(resolvePanelLoad(redirect("/documents/tab2?x=1"), "nb")).toEqual({
      kind: "follow",
      pageId: "tab2",
    });
  });

  it("links out for a redirect anywhere else", () => {
    expect(resolvePanelLoad(redirect("/whiteboard/w1"), "w1")).toEqual({
      kind: "elsewhere",
      href: "/whiteboard/w1",
    });
    expect(resolvePanelLoad(redirect("/documents/d1/public"), "d1")).toEqual({
      kind: "elsewhere",
      href: "/documents/d1/public",
    });
  });

  it("treats an error response as missing", () => {
    expect(resolvePanelLoad(new Response("Not found", { status: 404 }), "x")).toEqual({ kind: "missing" });
  });

  it("links out for an empty notebook", () => {
    expect(resolvePanelLoad({ title: "N", emptyNotebook: {} }, "nb")).toEqual({
      kind: "elsewhere",
      href: "/documents/nb",
    });
  });

  it("passes document data through", () => {
    const data = { pageId: "d1", title: "Spec" };
    expect(resolvePanelLoad(data, "d1")).toEqual({ kind: "doc", data });
  });

  it("treats anything else as missing", () => {
    expect(resolvePanelLoad(null, "x")).toEqual({ kind: "missing" });
    expect(resolvePanelLoad({ title: "?" }, "x")).toEqual({ kind: "missing" });
  });
});

describe("tabUrlWithSidePanel", () => {
  it("records a tab's document panel", () => {
    expect(tabUrlWithSidePanel("/projects/1", { type: "doc", id: "abc" })).toBe("/projects/1?side=doc%3Aabc");
  });

  it("never records Ask, which follows the window", () => {
    expect(tabUrlWithSidePanel("/projects/1", { type: "ask", id: "dali" })).toBe("/projects/1");
  });
});

describe("withSidePanel", () => {
  const panel = { type: "doc", id: "abc" } as const;

  it("names the panel, keeping the rest of the url", () => {
    expect(withSidePanel("/projects/1?tab=drive#top", panel)).toBe("/projects/1?tab=drive&side=doc%3Aabc#top");
  });

  it("leaves the url alone with no panel, or one it already names", () => {
    expect(withSidePanel("/projects/1", null)).toBe("/projects/1");
    expect(withSidePanel("/projects/1?side=doc:other", panel)).toBe("/projects/1?side=doc:other");
  });
});

describe("visibleSidePanel", () => {
  const page = (over = {}) => ({ pathname: "/projects/1", search: "", ...over });
  const kept = (panel: string, at: string | null = null) => ({ panel, at });

  it("shows the panel the url names over the kept one", () => {
    expect(visibleSidePanel(page({ search: "?side=doc:url" }), kept("doc:kept"))?.id).toBe("url");
  });

  it("carries the kept panel to a url that doesn't name one", () => {
    expect(visibleSidePanel(page(), kept("doc:kept"))?.id).toBe("kept");
  });

  it("shows nothing with neither", () => {
    expect(visibleSidePanel(page(), null)).toBeNull();
  });

  it("drops the kept panel on a move to another tab", () => {
    expect(visibleSidePanel(page({ state: { tabSwitch: true } }), kept("doc:kept"))).toBeNull();
  });

  it("shows a panel opened after arriving on another tab", () => {
    const arrived = page({ key: "b", state: { tabSwitch: true } });
    expect(visibleSidePanel(arrived, kept("doc:new", "b"))?.id).toBe("new");
    expect(visibleSidePanel(arrived, kept("doc:old", "a"))).toBeNull();
  });

  it("keeps Ask open on a move to another tab", () => {
    expect(visibleSidePanel(page({ state: { tabSwitch: true } }), kept("ask:dali"))?.type).toBe("ask");
  });

  it("doesn't reopen Ask from a tab's own url after it was closed", () => {
    expect(visibleSidePanel(page({ search: "?side=ask:dali", state: { tabSwitch: true } }), null)).toBeNull();
  });

  it("keeps it when stepping back inside the same tab", () => {
    expect(visibleSidePanel(page({ state: { tabSwitch: true, keepPanel: true } }), kept("doc:kept"))?.id).toBe("kept");
  });

  it("still shows the panel a tab's own url names after a tab move", () => {
    expect(visibleSidePanel(page({ search: "?side=doc:tab", state: { tabSwitch: true } }), kept("doc:kept"))?.id).toBe("tab");
  });

  it("hides the panel when the page itself is that document", () => {
    expect(visibleSidePanel(page({ pathname: "/documents/kept" }), kept("doc:kept"))).toBeNull();
    expect(visibleSidePanel(page({ pathname: "/documents/abc", search: "?side=doc:abc" }), null)).toBeNull();
  });

  it("hides a help panel on that article's own page only", () => {
    expect(visibleSidePanel(page({ pathname: "/help/articles/drive" }), kept("help:drive"))).toBeNull();
    expect(visibleSidePanel(page({ pathname: "/help/articles/drive/" }), kept("help:drive"))).toBeNull();
    expect(visibleSidePanel(page({ pathname: "/help/articles/forms" }), kept("help:drive"))).toEqual({ type: "help", id: "drive" });
  });

  it("drops a help panel on a move to another tab, like a document", () => {
    expect(visibleSidePanel(page({ state: { tabSwitch: true } }), kept("help:drive"))).toBeNull();
  });
});

describe("record side panels", () => {
  it("parses any lowercase type as a record panel and tells it apart from a global one", () => {
    expect(parseSidePanel("task:abc_1")).toEqual({ type: "task", id: "abc_1" });
    expect(parseSidePanel("applicant:x-y")).toEqual({ type: "applicant", id: "x-y" });
    expect(isGlobalSidePanel(parseSidePanel("task:abc"))).toBe(false);
    expect(isGlobalSidePanel(parseSidePanel("doc:abc"))).toBe(true);
    expect(parseGlobalSidePanel("task:abc")).toBeNull();
    expect(parseGlobalSidePanel("help:a")).toEqual({ type: "help", id: "a" });
  });

  it.each(["Task:1", "task:", ":1", "task1", "ta_sk:1", "task:a/b"])("rejects %p", (value) => {
    expect(parseSidePanel(value)).toBeNull();
  });

  it("finds the record a url names", () => {
    expect(namedRecordPanel("?view=list&side=story:s1")).toEqual({ type: "story", id: "s1" });
    expect(namedRecordPanel("?side=doc:d1")).toBeNull();
    expect(namedRecordPanel("")).toBeNull();
  });

  it("never shows a record from the url as a global panel, and a record wins over a carried one", () => {
    expect(visibleSidePanel({ pathname: "/p", search: "?side=task:t1" }, null)).toBeNull();
    expect(visibleSidePanel({ pathname: "/p", search: "?side=task:t1" }, { panel: "doc:d1", at: null })).toBeNull();
  });

  it("never carries a record from the kept store onto another page", () => {
    expect(visibleSidePanel({ pathname: "/p", search: "" }, { panel: "task:t1", at: null })).toBeNull();
    expect(visibleSidePanel({ pathname: "/p", search: "" }, { panel: "ask:dali", at: null })).toEqual({ type: "ask", id: "dali" });
  });

  it("remembers the record Ask replaced for one path and gives it back once", () => {
    rememberReplacedRecord("/projects/p1", "task:t1");
    expect(takeReplacedRecord("/projects/p2")).toBeNull();
    rememberReplacedRecord("/projects/p1", "task:t1");
    expect(takeReplacedRecord("/projects/p1")).toBe("task:t1");
    expect(takeReplacedRecord("/projects/p1")).toBeNull();
  });
});
