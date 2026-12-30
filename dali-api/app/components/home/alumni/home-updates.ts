export type HomeUpdate = {
  id: string;
  kind: "story" | "project";
  /** When it was published, ISO. */
  at: string;
  title: string;
  source: string;
  href: string;
  imageUrl: string | null;
};
