// Tim's onboarding quest, mirroring the real alumni onboarding checklist.
// Client-safe: the server route maps keys onto profile writes.
// Every field counts as done only once its key is confirmed or skipped, even
// when the record already has a value.

import { MONTH_NAMES, isoToBirthdayText } from "~/lib/birthday";
import type { LegacyProject, RoleOption } from "~/members/lib/legacy-roles.server";

export const QUEST_FIELDS = [
  {
    key: "name",
    kind: "name",
    required: true,
    label: "Name",
    question: "first things first!  I have your name down as {name}.  still right?",
    done: "super!",
    placeholder: "Yep! / First Last",
  },
  {
    key: "pronouns",
    audience: "member",
    kind: "text",
    required: false,
    label: "Pronouns",
    question: "what are your pronouns?",
    done: "thanks!",
    placeholder: "she/her, they/them",
  },
  {
    key: "email",
    audience: "alumni",
    kind: "email",
    required: true,
    label: "Preferred email",
    question:
      "what's the best email to reach you at these days?  here's what I have:\n{emails}",
    done: "got it, that's where we'll reach you!",
    placeholder: "you@example.com",
  },
  {
    key: "classYear",
    kind: "text",
    required: false,
    label: "Class year",
    question: "what class year are you?  four digits, like 2019",
    memberQuestion: "what class year are you?  four digits, like 2028",
    known: "I have you down as class of {value}.  still right?",
    done: "a fine vintage haha.",
    placeholder: "2019",
  },
  {
    key: "currentLocation",
    kind: "text",
    required: false,
    label: "Based in",
    question: "where in the world are you based these days?",
    memberQuestion: "where are you based this term?",
    known: "last I heard you were in {value}.  still there?",
    done: "super!  pinned you on the community map.",
    placeholder: "City, state or country",
  },
  {
    key: "work",
    audience: "alumni",
    kind: "work",
    required: false,
    label: "Work",
    question:
      "what are you up to for work?  something like 'designer at google' works, or I can read all your jobs from a resume or linkedin pdf",
    known: "I have your current work down as {value}.  still right?",
    done: "aah that's awesome!!",
    placeholder: "Role at company",
  },
  {
    key: "pastWork",
    audience: "alumni",
    kind: "pastWork",
    required: false,
    label: "Before that",
    question: "and before that?  where were you, and roughly when did you leave?",
    questionAfterSkip: "any past jobs?  where were you, and roughly when did you leave?",
    known: "before that, I have {value} down.  still right?",
    done: "love that path!",
    placeholder: "Role at company, 2023",
  },
  {
    key: "history",
    audience: "alumni",
    kind: "history",
    required: false,
    label: "DALI history",
    question:
      "here's what I have from your DALI days:\n{history}\ndoes that look right?  if anything's off, say so and I'll flag it for the team",
    done: "haha those were good times!",
    placeholder: "Looks right! / what's off",
  },
  {
    key: "funFact",
    audience: "alumni",
    kind: "text",
    required: false,
    label: "Fun fact",
    question: "give me a fun fact about you!",
    known: "here's the fun fact I have: {value}.  still the one?",
    done: "haha I love that!!",
    placeholder: "Fun fact",
  },
  {
    key: "askMeAbout",
    audience: "alumni",
    kind: "list",
    required: false,
    label: "Ask me about",
    question:
      "what could students ask you about?  the chips are common topics, and your own work too.",
    done: "super, students are gonna love that!",
    placeholder: "e.g. product design, grad school",
  },
  {
    key: "outsideOfWork",
    audience: "alumni",
    kind: "text",
    required: false,
    label: "Outside of work",
    question: "and outside of work?  what are you into these days?",
    known: "outside of work, I have you down for {value}.  still right?",
    done: "haha amazing!",
    placeholder: "Climbing, film photography",
  },
  {
    key: "majors",
    kind: "list",
    required: false,
    label: "Majors",
    question: "what did you major in?  if you double majored, tell me both!",
    memberQuestion: "what are you majoring in?  if you're not sure yet, tell me what you're thinking!",
    known: "I have your major down as {value}.  still right?",
    done: "aah interesting!",
    placeholder: "Major",
  },
  {
    key: "minors",
    kind: "list",
    required: false,
    label: "Minors",
    question: "any minors?",
    known: "I have your minor down as {value}.  still right?",
    done: "nice!",
    placeholder: "Minor(s)",
  },
  {
    key: "hometown",
    kind: "text",
    required: false,
    label: "Hometown",
    question: "and where's home originally?",
    known: "I have your hometown as {value}.  still right?",
    done: "nice!",
    placeholder: "Hometown",
  },
  {
    key: "birthday",
    kind: "text",
    required: false,
    label: "Birthday",
    question: "when's your birthday?  so we can celebrate you",
    done: "noted!!",
    placeholder: "June 5, 2001",
  },
  {
    key: "dietaryRestrictions",
    kind: "text",
    required: false,
    label: "Dietary restrictions",
    question: "any dietary restrictions?  for when we feed you at alumni events haha",
    memberQuestion: "any dietary restrictions?  for when we feed you at lab events haha",
    done: "noted, thanks!",
    placeholder: "e.g. vegetarian",
  },
  {
    key: "linkedinUrl",
    kind: "text",
    required: false,
    label: "LinkedIn",
    question: "can you drop your linkedin so people can find you?",
    known: "I have your linkedin as {value}.  still right?",
    done: "super!",
    placeholder: "linkedin.com/in/your-name",
  },
  {
    key: "githubUsername",
    audience: "member",
    kind: "text",
    required: false,
    label: "GitHub",
    question: "what's your github username?  so your teammates can add you to repos",
    done: "super!",
    placeholder: "your-username",
  },
  {
    key: "phoneNumber",
    audience: "member",
    kind: "text",
    required: false,
    label: "Phone",
    question: "what's a good phone number for you?  only the lab team sees it",
    done: "got it!",
    placeholder: "(603) 555-0100",
  },
  {
    key: "personalSite",
    kind: "text",
    required: false,
    label: "Personal site",
    question: "got a personal site or portfolio?  would love to see it",
    known: "I have your site as {value}.  still right?",
    done: "nice, added it!",
    placeholder: "https://...",
  },
  {
    key: "labGreeting",
    kind: "text",
    required: false,
    label: "Lab greeting",
    question: "ooh fun one!  when other alumni come say hi to you here in the lab, what should you say back?",
    memberQuestion: "ooh fun one!  when people come say hi to you here in the lab, what should you say back?",
    known: "when people say hi in the lab, you say: {value}.  still good?",
    done: "haha perfect, everyone's gonna hear that!",
    placeholder: "Hey! Good to see you",
  },
  {
    key: "openTo",
    audience: "alumni",
    kind: "openTo",
    required: false,
    label: "Open to",
    question:
      "last one!  what are you up for?  coffee chats, resume or portfolio reviews, mentoring a student project, or speaking at a DALI event.  any or all, or none for now!",
    done: "that's everything!  thanks for all your efforts!!",
    placeholder: "e.g. coffee chats and mentoring",
  },
] as const;

export type QuestField = (typeof QUEST_FIELDS)[number];
export type QuestFieldKey = QuestField["key"];
export type QuestFieldKind = QuestField["kind"];

export type QuestProfile = Partial<Record<QuestFieldKey, string | null>>;

export function questFieldsFor(member: boolean): QuestField[] {
  return QUEST_FIELDS.filter((f) => !("audience" in f) || f.audience === (member ? "member" : "alumni"));
}

export function profileFields(profile: QuestProfile): QuestField[] {
  return QUEST_FIELDS.filter((f) => f.key in profile);
}

export type RolesRound =
  | { phase: "overall"; options: RoleOption[]; selected: string[]; fixed: string[]; core: boolean; projects: LegacyProject[] }
  | {
      phase: "project";
      options: RoleOption[];
      allOptions: RoleOption[];
      selected: string[];
      core: boolean;
      projects: LegacyProject[];
      total: number;
    };

export type QuestionContext = {
  fullName?: string | null;
  emails?: string[];
  emailOptions?: { address: string; current: boolean }[];
  pendingEmailCode?: string | null;
  historyLines?: string[];
  record?: Partial<Record<QuestFieldKey, string>>;
  placeOnRecord?: boolean;
  rolesRound?: RolesRound | null;
  openTo?: Partial<Record<string, boolean>>;
  jobs?: { company: string; startMonth: string }[];
  member?: boolean;
};

export const RECORD_CONFIRM_KEYS = [
  "classYear",
  "currentLocation",
  "hometown",
  "majors",
  "minors",
  "birthday",
  "dietaryRestrictions",
  "askMeAbout",
  "funFact",
  "outsideOfWork",
  "labGreeting",
  "linkedinUrl",
  "personalSite",
  "work",
  "pastWork",
] as const satisfies readonly QuestFieldKey[];
export type RecordConfirmKey = (typeof RECORD_CONFIRM_KEYS)[number];

export function isRecordConfirmKey(value: unknown): value is RecordConfirmKey {
  return (RECORD_CONFIRM_KEYS as readonly unknown[]).includes(value);
}

export function isQuestFieldKey(value: unknown): value is QuestFieldKey {
  return QUEST_FIELDS.some((f) => f.key === value);
}

export const CONFIRM_LABEL_MAX = 60;

export function confirmLabel(value: string): string {
  return `yep, ${value.length > CONFIRM_LABEL_MAX ? `${value.slice(0, CONFIRM_LABEL_MAX - 3)}...` : value}`;
}

function knownQuestion(field: QuestField, ctx: QuestionContext): string | null {
  if (!("known" in field)) return null;
  const record = ctx.record?.[field.key];
  if (!record || (field.key === "currentLocation" && !ctx.placeOnRecord)) return null;
  return field.known.replace("{value}", () => record);
}

export function renderQuestion(field: QuestField, ctx: QuestionContext = {}, profile?: QuestProfile): string {
  const skippedWork = field.key === "pastWork" && profile?.work === SKIPPED_ANSWER;
  const base = ctx.member && "memberQuestion" in field ? field.memberQuestion : field.question;
  const template = knownQuestion(field, ctx) ?? (skippedWork && "questionAfterSkip" in field ? field.questionAfterSkip : base);
  return template
    .replace("{name}", ctx.fullName?.trim() || "what we have on file")
    .replace(
      "{emails}",
      ctx.emails && ctx.emails.length > 0 ? ctx.emails.map((e) => `• ${e}`).join("\n") : "• nothing on file yet",
    )
    .replace(
      "{history}",
      ctx.historyLines && ctx.historyLines.length > 0
        ? ctx.historyLines.map((l) => `• ${l}`).join("\n")
        : "• hmm, nothing on file yet",
    );
}

export const TEXT_QUEST_KEYS = QUEST_FIELDS.filter((f) => f.kind === "text").map((f) => f.key);

export const LIST_QUEST_KEYS = QUEST_FIELDS.filter((f) => f.kind === "list").map((f) => f.key);
export type ListQuestKey = (typeof LIST_QUEST_KEYS)[number];

export function splitAnswerList(value: string): string[] {
  return value
    .split(/[,;\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export const SKIPPED_ANSWER = "skipped";

type QuestUser = {
  firstName: string;
  lastName: string;
  email: string | null;
  classYear: number | null;
  currentLocation: string | null;
  currentLocationGeonameId?: number | null;
  currentLocationCity?: string | null;
  currentLocationRegion?: string | null;
  hometown: string | null;
  birthday: string | null;
  majors: string[];
  minors: string[];
  askMeAbout: string[];
  funFact: string | null;
  outsideOfWork: string | null;
  labGreeting?: string | null;
  pronouns?: string | null;
  githubUsername?: string | null;
  phoneNumber?: string | null;
  dietaryRestrictions: string | null;
  linkedinUrl: string | null;
  personalSite: string | null;
};

export type QuestWork = { current: string | null; past: string | null };

const filled = (v: string | null | undefined): v is string => typeof v === "string" && v.trim() !== "";

export function questRecord(user: QuestUser, work: QuestWork): Partial<Record<QuestFieldKey, string>> {
  const record: Partial<Record<QuestFieldKey, string>> = {};
  const place = [user.currentLocationCity, user.currentLocationRegion].filter(Boolean).join(", ") || user.currentLocation;
  const set = (key: QuestFieldKey, value: string | null | undefined) => {
    if (filled(value)) record[key] = value.trim();
  };
  set("classYear", user.classYear === null ? null : String(user.classYear));
  set("currentLocation", place);
  set("hometown", user.hometown);
  set("majors", user.majors.join(", "));
  set("minors", user.minors.join(", "));
  set("askMeAbout", user.askMeAbout.join(", "));
  set("birthday", user.birthday ? isoToBirthdayText(user.birthday) : null);
  set("dietaryRestrictions", user.dietaryRestrictions);
  set("funFact", user.funFact);
  set("outsideOfWork", user.outsideOfWork);
  set("labGreeting", user.labGreeting);
  set("linkedinUrl", user.linkedinUrl);
  set("personalSite", user.personalSite);
  set("pronouns", user.pronouns);
  set("githubUsername", user.githubUsername);
  set("phoneNumber", user.phoneNumber);
  set("work", work.current);
  set("pastWork", work.past);
  return record;
}

// A field counts as answered only when its key was confirmed or skipped. A
// value already on record does not count until the alum confirms it.
export function toQuestProfile(input: {
  user: QuestUser;
  confirmed: readonly string[];
  skipped?: readonly string[];
  work?: QuestWork;
  member?: boolean;
}): QuestProfile {
  const { user, confirmed, skipped = [], member = false } = input;
  const record = questRecord(user, input.work ?? { current: null, past: null });
  const profile: QuestProfile = {};
  for (const f of questFieldsFor(member)) {
    const onFile = f.key === "name" ? user.firstName.trim() !== "" && user.lastName.trim() !== "" : f.key in record;
    const done = confirmed.includes(f.key) || (member && onFile);
    switch (f.key) {
      case "name":
        profile.name = done ? `${user.firstName} ${user.lastName}`.trim() : null;
        break;
      case "email":
        profile.email = done ? (user.email ?? "confirmed") : null;
        break;
      case "history":
      case "openTo":
        profile[f.key] = done ? "confirmed" : null;
        break;
      case "work":
      case "pastWork":
        profile[f.key] = done ? "on file" : null;
        break;
      default:
        profile[f.key] = done ? (record[f.key] ?? "none") : null;
    }
    if (profile[f.key] === null && !f.required && skipped.includes(f.key)) profile[f.key] = SKIPPED_ANSWER;
  }
  return profile;
}

export function filledCount(profile: QuestProfile): number {
  return profileFields(profile).filter((f) => {
    const v = profile[f.key];
    return typeof v === "string" && v.trim() !== "";
  }).length;
}

export function questPercent(profile: QuestProfile): number {
  const total = profileFields(profile).length;
  return total === 0 ? 100 : Math.round((filledCount(profile) / total) * 100);
}

// The next question Tim should ask: the first unfilled field. Stored skips
// already read as filled.
export function nextQuestField(profile: QuestProfile): QuestField | null {
  return (
    profileFields(profile).find((f) => {
      const v = profile[f.key];
      return !(typeof v === "string" && v.trim() !== "");
    }) ?? null
  );
}

export const CHOICE_FIELD_KEYS = [
  "name",
  "email",
  "classYear",
  "currentLocation",
  "hometown",
  "history",
  "askMeAbout",
  "birthday",
  "dietaryRestrictions",
  "openTo",
  "majors",
  "minors",
  "funFact",
  "outsideOfWork",
  "labGreeting",
  "linkedinUrl",
  "personalSite",
  "work",
  "pastWork",
] as const satisfies readonly QuestFieldKey[];
export type ChoiceFieldKey = (typeof CHOICE_FIELD_KEYS)[number];

export function isChoiceFieldKey(value: unknown): value is ChoiceFieldKey {
  return (CHOICE_FIELD_KEYS as readonly unknown[]).includes(value);
}

export { DIETARY_OPTIONS as DIETARY_CHOICES } from "~/alumni/lib/alumni-onboarding";

export { MONTH_NAMES, birthdayFromParts } from "~/lib/birthday";


export function classYearChoices(now: Date = new Date()): number[] {
  const last = now.getUTCFullYear() + 1;
  return Array.from({ length: last - 1990 + 1 }, (_, i) => last - i);
}


export const ROLE_SKIP_LABEL = "not sure, skip";

export function choiceLabel(
  field: ChoiceFieldKey,
  value: Record<string, unknown>,
  roleLabel?: string,
  recordValue?: string,
): string {
  if (value.confirm === true) return recordValue ? confirmLabel(recordValue) : "yep";
  switch (field) {
    case "name":
      return "yep";
    case "email":
      return String(value.address ?? "");
    case "classYear":
      return String(value.year ?? "");
    case "currentLocation":
    case "hometown":
      return String(value.label ?? "");
    case "history":
      if (value.action === "role") return roleLabel ?? "";
      if (value.action === "role-skip") return ROLE_SKIP_LABEL;
      if (value.action === "roles-overall") return roleLabel ?? "";
      return "looks right";
    case "askMeAbout":
      return Array.isArray(value.items) ? value.items.join(", ") : "";
    case "birthday": {
      const month = MONTH_NAMES[Number(value.month) - 1] ?? "";
      return [month, value.day, value.year].filter((p) => p !== undefined && p !== null && p !== "").join(" ");
    }
    case "dietaryRestrictions": {
      const items = Array.isArray(value.items) ? value.items.filter((i): i is string => typeof i === "string") : [];
      return items.length > 0 ? items.join(", ") : "none";
    }
    case "openTo": {
      const on = OPEN_TO_LABELS.filter(([k]) => value[k] === true).map(([, l]) => l);
      return on.length > 0 ? on.join(", ") : "none right now";
    }
    case "majors":
    case "minors":
    case "funFact":
    case "outsideOfWork":
    case "labGreeting":
    case "linkedinUrl":
    case "personalSite":
    case "work":
    case "pastWork":
      return "yep";
  }
}

export const OPEN_TO_LABELS = [
  ["coffeeChats", "coffee chats"],
  ["resumeReviews", "resume reviews"],
  ["mentoring", "mentoring"],
  ["speaking", "speaking"],
] as const;

export const TIM_WRAP_UP =
  "thanks for catching up! it was really good to hear what you're up to. here are a few things worth a look, based on your answers:";

export const MEMBER_WRAP_UP = "that's everything!  your profile is all set, so you're good to go!!";

export function questWrapUp(ctx: QuestionContext = {}): string {
  return ctx.member ? MEMBER_WRAP_UP : TIM_WRAP_UP;
}
