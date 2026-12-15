import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NoRoomsState } from "./NoRoomsState";

describe("NoRoomsState", () => {
  it("draws the door art with its title", () => {
    const html = renderToStaticMarkup(<NoRoomsState />);
    expect(html).toContain('data-empty-state-art="door"');
    expect(html).toContain("No rooms to book yet");
  });
});
