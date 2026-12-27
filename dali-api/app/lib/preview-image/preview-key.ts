export type PreviewKind = "booking" | "booking-strip" | "document" | "offering";

export const previewImageKey = (kind: PreviewKind, id: string): string => `link-previews/${kind}/${id}.png`;
