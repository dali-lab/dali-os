import type { Tone } from "~/components/ui/tone";

// Shared vibe vocabulary for mentor notes. The stored enum values remain
// stable while the user-facing labels live here for the editor and browse grid.
export type Vibe = "Good" | "Ok" | "Bad";

export const VIBES: Vibe[] = ["Good", "Ok", "Bad"];

export const VIBE_META: Record<
  Vibe,
  {
    label: string;
    // Solid swatch for a filled grid cell.
    dot: string;
    tone: Tone;
  }
> = {
  Good: {
    label: "Excellent",
    dot: "bg-os-green",
    tone: "good",
  },
  Ok: {
    label: "Room for improvement",
    dot: "bg-os-amber",
    tone: "warning",
  },
  Bad: {
    label: "Concerning",
    dot: "bg-destructive",
    tone: "danger",
  },
};
