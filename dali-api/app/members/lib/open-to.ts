import type { AuthTile } from "~/components/auth/auth-tiles";

export type OpenToChoices = {
  coffeeChats: boolean;
  resumeReviews: boolean;
  mentoring: boolean;
  speaking: boolean;
};

export const OPEN_TO_CHOICES = [
  { key: "coffeeChats", title: "Coffee chats", subtitle: "A 20 minute call with a student", bg: "#E68FBE", fg: "#FFF3B5", motif: "dot" },
  { key: "resumeReviews", title: "Resume reviews", subtitle: "Comments on a resume or portfolio", bg: "#FFCF88", fg: "#0C4876", motif: "ring" },
  { key: "mentoring", title: "Mentor a project", subtitle: "An hour every other week for a term", bg: "#24B1B1", fg: "#FFFFFF", motif: "flower" },
  { key: "speaking", title: "Speak at a lab event", subtitle: "A talk or a panel, in person or remote", bg: "#0C4876", fg: "#FFF3B5", motif: "quarter" },
] as const satisfies readonly {
  key: keyof OpenToChoices;
  title: string;
  subtitle: string;
  bg: string;
  fg: string;
  motif: AuthTile["motif"];
}[];

export function parseJsonList(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((t): t is string => typeof t === "string") : [];
  } catch {
    return [];
  }
}

export function openToPatch(choices: OpenToChoices) {
  return {
    coffeeChats: choices.coffeeChats,
    resumeReviews: choices.resumeReviews,
    portfolioReviews: choices.resumeReviews,
    mentoring: choices.mentoring,
    speaking: choices.speaking,
  };
}

export const NOTHING_OPEN: OpenToChoices = { coffeeChats: false, resumeReviews: false, mentoring: false, speaking: false };

export function onboardingOpenTo(
  user: {
    openToCoffeeChats: boolean;
    openToResumeReviews: boolean;
    openToPortfolioReviews: boolean;
    openToMentoring: boolean;
    openToSpeaking: boolean;
    alumniConfirmedFields: readonly string[];
  },
): OpenToChoices {
  if (!user.alumniConfirmedFields.includes("openTo")) return NOTHING_OPEN;
  return {
    coffeeChats: user.openToCoffeeChats,
    resumeReviews: user.openToResumeReviews || user.openToPortfolioReviews,
    mentoring: user.openToMentoring,
    speaking: user.openToSpeaking,
  };
}

export function openToLine(choices: OpenToChoices): string | null {
  const nouns: Record<keyof OpenToChoices, string> = {
    coffeeChats: "coffee chats",
    resumeReviews: "resume reviews",
    mentoring: "mentoring",
    speaking: "talks at lab events",
  };
  const on = OPEN_TO_CHOICES.filter((c) => choices[c.key]).map((c) => nouns[c.key]);
  if (on.length === 0) return null;
  const joined = on.length === 1 ? on[0] : `${on.slice(0, -1).join(", ")} and ${on[on.length - 1]}`;
  return joined.charAt(0).toUpperCase() + joined.slice(1);
}
