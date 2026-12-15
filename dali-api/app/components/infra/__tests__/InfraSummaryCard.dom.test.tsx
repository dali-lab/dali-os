// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { createElement } from "react";
import { InfraSummaryCard, combinedCost } from "../InfraSummaryCard";
import type { InfraCardData } from "~/lib/infra/infra-page-types";
import { mountInRouter, text, unmount } from "./page-fixture";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(unmount);

const card = (over: Partial<InfraCardData> = {}): InfraCardData => ({
  level: "watch",
  headline: "Everything is running",
  watch: 1,
  neon: { thisMonth: 3.08, lastMonth: 90.57 },
  fly: { thisMonth: 14.2, lastMonth: 31.8 },
  access: { text: "Fly 5 of 6 · Vaultwarden 4 of 6 have access", complete: false },
  ...over,
});

const mount = (props: Parameters<typeof InfraSummaryCard>[0]) => mountInRouter(createElement(InfraSummaryCard, props));

describe("InfraSummaryCard", () => {
  it("shows status, combined cost, access and a link to the page", async () => {
    await mount({ projectId: "p1", card: card() });
    expect(text()).toContain("Infrastructure");
    expect(text()).toContain("Everything is running");
    expect(text()).toContain("· 1 to watch");
    expect(text()).toContain("$17.28 this month · $122.37 last month");
    expect(text()).toContain("Fly 5 of 6 · Vaultwarden 4 of 6 have access");
    expect(document.body.querySelector("a")?.getAttribute("href")).toBe("/projects/p1/infrastructure");
    expect(document.body.querySelector("a")?.textContent).toBe("View →");
  });

  it("leaves out the access line and cost a member or a database-only project doesn't have", async () => {
    await mount({ projectId: "p1", card: card({ access: null, fly: null, neon: null, watch: 0 }) });
    expect(text()).not.toContain("have access");
    expect(text()).not.toContain("this month");
    expect(text()).not.toContain("to watch");
  });

  it("shows nothing for a project with no infrastructure", async () => {
    await mount({ projectId: "p1", card: null });
    expect(text()).toBe("");
  });

  it("still shows setup errors with no card", async () => {
    await mount({ projectId: "p1", card: null, setupErrors: ["Fly app wasn't created"] });
    expect(text()).toContain("Some starting infrastructure wasn't created:");
    expect(text()).toContain("Fly app wasn't created");
  });

  it("doesn't repeat the watch count on a stopped project", async () => {
    await mount({ projectId: "p1", card: card({ level: "stopped", headline: "The Trails database is stopped", watch: 2 }) });
    expect(text()).not.toContain("to watch");
  });
});

describe("combinedCost", () => {
  it("adds Fly and Neon, and has no last month until one has it", () => {
    expect(combinedCost({ neon: { thisMonth: 1, lastMonth: null }, fly: { thisMonth: 2, lastMonth: null } })).toEqual({ thisMonth: 3, lastMonth: null });
    expect(combinedCost({ neon: { thisMonth: 1, lastMonth: 5 }, fly: { thisMonth: 2, lastMonth: null } })).toEqual({ thisMonth: 3, lastMonth: 5 });
    expect(combinedCost({ neon: null, fly: null })).toBeNull();
  });
});
