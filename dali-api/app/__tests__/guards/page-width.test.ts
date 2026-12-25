import { describe, expect, it } from "vitest";
import { APP_CSS } from "./lib/contrast";

describe("page width", () => {
  it("has one reading width, 720px", () => {
    expect(APP_CSS).toMatch(/--container-reading: 720px;/);
  });
});
