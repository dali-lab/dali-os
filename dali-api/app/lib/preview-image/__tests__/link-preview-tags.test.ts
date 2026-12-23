import { describe, expect, it } from "vitest";
import { linkPreviewTags } from "~/lib/preview-image/link-preview-tags";

describe("linkPreviewTags", () => {
  it("asks for a large card at the picture's size when there is one", () => {
    const tags = linkPreviewTags({ title: "Intro", image: { url: "https://x.test/p.png", alt: "Intro" } });
    expect(tags).toContainEqual({ property: "og:image", content: "https://x.test/p.png" });
    expect(tags).toContainEqual({ property: "og:image:width", content: "1200" });
    expect(tags).toContainEqual({ property: "og:image:height", content: "630" });
    expect(tags).toContainEqual({ property: "og:image:alt", content: "Intro" });
    expect(tags).toContainEqual({ name: "twitter:card", content: "summary_large_image" });
  });

  it("falls back to a small DALI OS card, leaving out what the page doesn't have", () => {
    expect(linkPreviewTags({ title: "Intro" })).toEqual([
      { title: "Intro" },
      { property: "og:site_name", content: "DALI OS" },
      { property: "og:title", content: "Intro" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ]);
  });

  it("keeps the tab title separate from the preview's, and hides from search only when asked", () => {
    const tags = linkPreviewTags({ title: "Notes", pageTitle: "Notes · DALI OS", description: "Short", noindex: true });
    expect(tags).toContainEqual({ title: "Notes · DALI OS" });
    expect(tags).toContainEqual({ property: "og:title", content: "Notes" });
    expect(tags).toContainEqual({ name: "description", content: "Short" });
    expect(tags).toContainEqual({ property: "og:description", content: "Short" });
    expect(tags).toContainEqual({ name: "robots", content: "noindex" });
  });
});
