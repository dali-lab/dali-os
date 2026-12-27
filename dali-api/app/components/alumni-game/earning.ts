export type EarnReason =
  | "workshop"
  | "story"
  | "resume_review"
  | "coffee_chat"
  | "workshop_session"
  | "job_post"
  | "photo"
  | "journey_step";

export type EarningRule = {
  reason: EarnReason;
  label: string;
  coins: number;
  how: string;
  href?: string;
};

export const EARNING: readonly EarningRule[] = [
  {
    reason: "workshop",
    label: "Finish a workshop or miniseries",
    coins: 200,
    how: "Paid when the workshop closes and you get your certificate.",
    href: "/education/offerings",
  },
  {
    reason: "story",
    label: "Get a story published",
    coins: 150,
    how: "Write a story and submit it. Paid once it's published.",
    href: "/stories",
  },
  {
    reason: "resume_review",
    label: "Accept a resume review",
    coins: 100,
    how: "When someone asks you to review their resume, accept it.",
  },
  {
    reason: "coffee_chat",
    label: "Accept a coffee chat",
    coins: 60,
    how: "When someone asks you for a coffee chat, accept it.",
  },
  {
    reason: "workshop_session",
    label: "Attend a workshop session",
    coins: 30,
    how: "Check in at the session, or get marked present.",
    href: "/education/offerings",
  },
  {
    reason: "job_post",
    label: "Share a job opening",
    coins: 30,
    how: "Post a job in Opportunities.",
    href: "/community/opportunities",
  },
  {
    reason: "photo",
    label: "Post a photo to the gallery",
    coins: 15,
    how: "Share a photo in the gallery.",
    href: "/community/gallery",
  },
  {
    reason: "journey_step",
    label: "Finish a journey step",
    coins: 10,
    how: "Complete a module in a journey.",
    href: "/journeys",
  },
];

export function earningFor(reason: EarnReason) {
  const rule = EARNING.find((r) => r.reason === reason);
  if (!rule) throw new Error(`No earning rule for ${reason}`);
  return rule;
}
