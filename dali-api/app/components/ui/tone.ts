/** What a colored ground says. The words or an icon beside it say it too. */
export type Tone = "good" | "warning" | "danger";

const WASH: Record<Tone, string> = {
  good: "os-tone os-tone--good",
  warning: "os-tone os-tone--warning",
  danger: "os-tone os-tone--danger",
};

/** The wash and its line. Only the parts that take a `tone` use it. */
export const toneClass = (tone: Tone) => WASH[tone];
