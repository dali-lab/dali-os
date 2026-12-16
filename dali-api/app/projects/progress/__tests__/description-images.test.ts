import { describe, expect, it } from "vitest";
import { imageFor, joinDescription, splitDescription } from "../description-images";

const image = { alt: "shot.png", src: "/api/upload/raw?key=uploads%2Fdoc-images%2Fa.png" };
const line = `![${image.alt}](${image.src})`;

describe("description images", () => {
  it.each(["", "Notes", "Notes\n", "Two\n\nparagraphs\n\n"])("round-trips %j with images", (text) => {
    const joined = joinDescription(text, [image, image]);
    expect(splitDescription(joined)).toEqual({ text, images: [image, image] });
  });

  it("stores only the text when there are no images, and only the image when there is no text", () => {
    expect(joinDescription("Notes", [])).toBe("Notes");
    expect(joinDescription("", [image])).toBe(line);
  });

  it("leaves images written mid-text or hosted elsewhere in the text", () => {
    for (const value of [`${line}\n\nAfter`, `See ${line}`, "![a](https://example.com/a.png)"]) {
      expect(splitDescription(value)).toEqual({ text: value, images: [] });
    }
  });

  it("strips brackets from the name and escapes parentheses in the link", () => {
    const made = imageFor("a[1].png", "/api/upload/raw?key=uploads%2Fdoc-images%2Fa(1).png");
    expect(made).toEqual({ alt: "a 1 .png", src: "/api/upload/raw?key=uploads%2Fdoc-images%2Fa%281%29.png" });
    expect(splitDescription(joinDescription("x", [made])).images).toEqual([made]);
  });
});
