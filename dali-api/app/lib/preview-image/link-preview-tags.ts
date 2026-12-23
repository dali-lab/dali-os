export const LINK_PREVIEW_SIZE = { w: 1200, h: 630 } as const;

export type LinkPreviewTags = {
  title: string;
  /** The browser tab's title, when it differs from the preview's. */
  pageTitle?: string;
  description?: string | null;
  type?: "website" | "article";
  url?: string;
  /** Always LINK_PREVIEW_SIZE. */
  image?: { url: string; alt: string };
  noindex?: boolean;
};

/** The tags chat apps read to draw a link's preview, for a route's `meta`. */
export function linkPreviewTags(p: LinkPreviewTags) {
  return [
    { title: p.pageTitle ?? p.title },
    { property: "og:site_name", content: "DALI OS" },
    { property: "og:title", content: p.title },
    { property: "og:type", content: p.type ?? "website" },
    ...(p.description
      ? [
          { name: "description", content: p.description },
          { property: "og:description", content: p.description },
        ]
      : []),
    ...(p.url ? [{ property: "og:url", content: p.url }] : []),
    ...(p.image
      ? [
          { property: "og:image", content: p.image.url },
          { property: "og:image:width", content: String(LINK_PREVIEW_SIZE.w) },
          { property: "og:image:height", content: String(LINK_PREVIEW_SIZE.h) },
          { property: "og:image:alt", content: p.image.alt },
          { name: "twitter:card", content: "summary_large_image" },
        ]
      : [{ name: "twitter:card", content: "summary" }]),
    ...(p.noindex ? [{ name: "robots", content: "noindex" }] : []),
  ];
}
