import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { renderEventsReference, renderToolsReference } from "../scripts/lib/docs-reference";

const reference = (file: string) => readFileSync(path.resolve(__dirname, "../app/docs/pages/reference", file), "utf8");

describe("developer docs reference", () => {
  it("tools.md matches the tool registry (run npm run docs:reference)", () => {
    expect(reference("tools.md")).toBe(renderToolsReference());
  });

  it("events.md matches the event registry (run npm run docs:reference)", () => {
    expect(reference("events.md")).toBe(renderEventsReference());
  });

  it("renders the same bytes on every run", () => {
    expect(renderToolsReference()).toBe(renderToolsReference());
    expect(renderEventsReference()).toBe(renderEventsReference());
  });
});
