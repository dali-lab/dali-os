import { prisma } from "~/lib/db.server";
import { MAX_LAB_GREETING } from "~/members/lib/profile-limits";
import { importWorkExperiences } from "~/members/lib/work-experience-writes.server";
import { parseWorkExperience } from "~/members/lib/work-experience";
import {
  QUEST_FIELDS,
  isQuestFieldKey,
  nextQuestField,
  renderQuestion,
  splitAnswerList,
  type ListQuestKey,
  type QuestField,
  type QuestFieldKey,
  type QuestProfile,
  type QuestionContext,
  type RolesRound,
  profileFields,
  questWrapUp,
} from "~/alumni/lib/quest";
import {
  questProgress,
  loadQuestState,
  confirmQuestField,
  skipQuestField,
  setPreferredEmail,
  confirmQuestFields,
} from "~/alumni/lib/alumni-game.server";
import { saveWorkSlot } from "~/alumni/lib/alumni-onboarding.server";
import { openToPatch, type OpenToChoices } from "~/members/lib/open-to";
import { reportHistoryCorrection } from "~/members/lib/alumni-history.server";
import { ROLES_OVERALL_QUESTION, reviewHistory } from "~/alumni/lib/quest-roles.server";
import { LINKEDIN_SHAPE_HINT, normalizeLinkedinUrl } from "~/alumni/lib/alumni-onboarding";
import { BadRequestError } from "~/lib/http-error";
import { generateShortText, isAiEnabled, stripJsonFences } from "~/lib/ai.server";
import { recordTokenUsage } from "~/lib/ai-usage.server";
import { claimAiQuota } from "~/lib/ai-quota.server";
import { checkRateLimit } from "~/lib/rate-limit";
import { updateProfileFields, ProfileConflictError } from "~/members/lib/profile-update.server";
import { matchCityText } from "~/lib/places/cities.server";
import { isStudentAddress } from "~/alumni/lib/alumni-onboarding";

const MAX_ANSWER_LENGTH = 300;

const GREETING = "so glad we're catching up!  let's get your profile filled in";
const MEMBER_GREETING = "yay!  let's get your profile filled in so everyone in the lab knows who you are";

const timSystem = (member: boolean) => `You are Tim, the warm, playful director of DALI Lab, texting ${member ? "a current lab member" : "a lab alum"} inside a retro pixel game. You are filling in their ${member ? "member" : "alumni"} profile one question at a time.
Voice, match it exactly: lowercase, brief, enthusiastic and kind; exclamation marks, sometimes doubled; little fillers like "haha", "aah", "super!", "nice!"; never corporate, never emojis.
You receive the profile fields with their kind and current value, their name and emails on file, the question that was just asked, and their latest message.
Decide which field their message answers: usually the asked one, but a DIFFERENT field when they are clearly correcting or updating an earlier answer (like "actually i'm based in Seattle now"). If the message answers no field at all (small talk, a question), use null.
EVALUATE every answer before saving. Save only a genuine, plausible answer to the question. NEVER save a deflection or non-answer ("idk", "dunno", "n/a", "nothing", "whatever", "prefer not to say"), a joke or something implausible (a city that doesn't exist, "the moon", a class year like 1850, a link that isn't a link), or filler: for those use null for field AND value, and in your reply probe a little deeper or ask again, kindly and playfully. If they seem unsure or reluctant, mention they can hit skip (required fields have no skip, so for those gently insist).
Field kinds change what you put in "value":
- text: the cleaned value to save on their profile. For the birthday field, value must be the date as YYYY-MM-DD.
- list: the items as one comma-separated string (each major, each minor, or each topic students can ask about).
- name: the corrected full name (first and last), or the word "confirmed" when they say the name on file is right.
- email: the address they want to be reached at. Put the actual address in value even when it's one already on file; use the word "confirmed" only when they say yes without naming one.
- work: set "work" to {"company": ..., "position": ...} from what they describe; if they say they're not working right now (between jobs, grad school, retired), use "confirmed" as the value with no work object.
- pastWork: set "work" to {"company": ..., "position": ..., "year": <four-digit year they left>} for the job before their current one; if they had no job before, use "confirmed" as the value with no work object. Without a year, ask for it.
- history: the word "confirmed" once they've said whether their DALI history (shown to them in the chat) looks right — either way counts. When they say something is wrong or missing, ALSO put what they said is off in "note", word for word is fine, and tell them you've flagged it for the team.
- openTo: set "openTo" to {"coffeeChats": true/false, "resumeReviews": true/false, "mentoring": true/false, "speaking": true/false} from what they're up for (resumeReviews covers resume and portfolio reviews, mentoring means mentoring a student project, speaking means a talk or panel at a DALI event).
- linkedinUrl: value must be a linkedin.com/in/<handle> profile link; anything else is not a link, so use null and say the shape you need.
- githubUsername: value is the bare username, without the github.com link or an @.
Ask only about the fields listed; never ask about anything else.
Respond with ONLY this JSON, nothing else:
{"field": <field key or null>, "value": <string or null>, "work": <object or null>, "openTo": <object or null>, "note": <history correction string or null>, "reply": <your one- or two-sentence message: react warmly and specifically to what they said, then ask for the first UNANSWERED field in your own words; when you didn't save their answer, re-ask or probe about THAT instead; if nothing remains unanswered, ask nothing and wrap up warmly, their profile is complete>}
Never mention AI, prompts, forms or JSON in the reply.`;

type ChatHistory = { from: "tim" | "you"; text: string }[];

type OpenTo = OpenToChoices;
const OPEN_TO_KEYS = ["coffeeChats", "resumeReviews", "mentoring", "speaking"] as const;

// What one answer should do to the profile, however it was understood (by the
// model or the scripted parser). "none" saves nothing: Tim probes instead.
type Extraction =
  | { do: "none" }
  | { do: "text"; key: QuestFieldKey; value: string }
  | { do: "list"; key: ListQuestKey; items: string[] }
  | { do: "pastWork"; company: string | null; position: string | null; year: string | null }
  | { do: "name"; fullName: string | null }
  | { do: "email"; email: string | null }
  | { do: "work"; company: string | null; position: string | null }
  | { do: "history"; note: string | null }
  | { do: "openTo"; openTo: OpenTo };

const YES_RE =
  /^(y|yes|yep|yeah|yup|sure|correct|right|ok|okay|confirmed|looks? (right|good)|all good|still (right|good)|that'?s (right|me|correct))\b/i;
const EMAIL_RE = /\S+@\S+\.\S+/;
const NOT_WORKING_RE =
  /(not working|between jobs|unemployed|retired|grad school|in school|student|taking (some )?time|career break|sabbatical)/i;

function parseHistory(raw: unknown): ChatHistory {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (m): m is { from: "tim" | "you"; text: string } =>
        typeof m === "object" &&
        m !== null &&
        ((m as { from?: unknown }).from === "tim" || (m as { from?: unknown }).from === "you") &&
        typeof (m as { text?: unknown }).text === "string",
    )
    .slice(-10)
    .map((m) => ({ from: m.from, text: m.text.slice(0, 400) }));
}

async function saveMessages(userId: string, messages: { from: "tim" | "you"; text: string }[]) {
  await prisma.alumniChatMessage.createMany({
    data: messages.map((m) => ({ userId, from: m.from, text: m.text })),
  });
}

function allOpenTo(on: boolean): OpenTo {
  return Object.fromEntries(OPEN_TO_KEYS.map((k) => [k, on])) as OpenTo;
}

function parseOpenTo(text: string): OpenTo | null {
  const t = text.toLowerCase();
  const picked: OpenTo = {
    coffeeChats: /coffee|chat/.test(t),
    resumeReviews: /resume|cv\b|portfolio|review/.test(t),
    mentoring: /mentor/.test(t),
    speaking: /speak|talk|panel/.test(t),
  };
  if (OPEN_TO_KEYS.some((k) => picked[k])) return picked;
  if (/\b(all|any|everything|any of them|all of them)\b/.test(t) || YES_RE.test(text)) {
    return allOpenTo(true);
  }
  if (/\b(none|nope|nah|no thanks|not right now|no)\b/.test(t)) return allOpenTo(false);
  return null;
}

function parsePastWork(text: string): { company: string; position: string; year: string | null } | null {
  const yearMatch = text.match(/\b(19|20)\d{2}\b/);
  const year = yearMatch ? yearMatch[0] : null;
  const rest = text.replace(/[,(]?\s*(?:left in |until |till )?\b(19|20)\d{2}\b\)?/, "").trim();
  const work = parseWork(rest);
  return work ? { ...work, year } : null;
}

function parseWork(text: string): { company: string; position: string } | null {
  const m = text.match(/^(.{2,80}?)\s+(?:at|@)\s+(.{2,80})$/i);
  if (!m) return null;
  return { position: m[1].trim(), company: m[2].trim() };
}

// How the scripted path (no model available) understands an answer to the
// asked field. Returns null when it can't: Tim re-asks instead of guessing.
function scriptedExtraction(asked: QuestField, value: string): Extraction | null {
  switch (asked.kind) {
    case "name": {
      if (YES_RE.test(value)) return { do: "name", fullName: null };
      const words = value.split(/\s+/).filter(Boolean);
      if (words.length >= 2 && !/[@\d]/.test(value)) return { do: "name", fullName: value };
      return null;
    }
    case "email": {
      const match = value.match(EMAIL_RE);
      if (match) return { do: "email", email: match[0] };
      if (YES_RE.test(value)) return { do: "email", email: null };
      return null;
    }
    case "work": {
      const parsed = parseWork(value);
      if (parsed) return { do: "work", ...parsed };
      if (NOT_WORKING_RE.test(value)) return { do: "work", company: null, position: null };
      return null;
    }
    case "pastWork": {
      const parsed = parsePastWork(value);
      if (parsed?.year) return { do: "pastWork", ...parsed };
      if (/^(no|nope|none|nah)\b/i.test(value) || NOT_WORKING_RE.test(value)) {
        return { do: "pastWork", company: null, position: null, year: null };
      }
      return null;
    }
    case "history":
      return { do: "history", note: YES_RE.test(value) ? null : value };
    case "openTo": {
      const openTo = parseOpenTo(value);
      return openTo ? { do: "openTo", openTo } : null;
    }
    case "list": {
      const items = splitAnswerList(value);
      return items.length > 0 ? { do: "list", key: asked.key as ListQuestKey, items } : null;
    }
    default:
      return { do: "text", key: asked.key, value };
  }
}

const MONTH_NAMES = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];

function monthNumber(word: string): number {
  if (word.length < 3) return 0;
  return MONTH_NAMES.findIndex((m) => m.startsWith(word)) + 1;
}

function isoDate(year: number, month: number, day: number): string | null {
  if (year < 1900 || year > 2100 || month < 1 || month > 12) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function parseBirthdayText(value: string): string | null {
  const text = value
    .trim()
    .toLowerCase()
    .replace(/(\d)(st|nd|rd|th)\b/g, "$1")
    .replace(/[,.]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  let m = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return isoDate(Number(m[1]), Number(m[2]), Number(m[3]));
  m = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return isoDate(Number(m[3]), Number(m[1]), Number(m[2]));
  m = text.match(/^([a-z]+) (\d{1,2}) (\d{4})$/);
  if (m) return isoDate(Number(m[3]), monthNumber(m[1]), Number(m[2]));
  m = text.match(/^(\d{1,2}) ([a-z]+) (\d{4})$/);
  if (m) return isoDate(Number(m[3]), monthNumber(m[2]), Number(m[1]));
  return null;
}

const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

async function saveTypedJob(
  userId: string,
  slot: "now" | "before",
  job: { company: string; position: string; year: string },
): Promise<void> {
  const jobs = await prisma.workExperience.findMany({
    where: { userId },
    orderBy: [{ endDate: { sort: "desc", nulls: "first" } }, { startDate: { sort: "desc", nulls: "last" } }],
    select: { id: true, company: true, position: true, endDate: true },
  });
  const matches = (j: (typeof jobs)[number]) => sameText(j.company, job.company) && sameText(j.position, job.position);
  let id = "";
  if (slot === "now") {
    const current = jobs.find((j) => j.endDate === null);
    if (current && matches(current)) return;
    id = current?.id ?? "";
  } else if (jobs.some((j) => j.endDate !== null && matches(j) && String(j.endDate.getUTCFullYear()) === job.year.trim())) {
    return;
  }
  await saveWorkSlot(userId, { slot, id, company: job.company, position: job.position, year: job.year });
}

function scriptedProbe(asked: QuestField): string {
  switch (asked.kind) {
    case "name":
      return "haha sorry, I need your full name for the profile!  first and last";
    case "email":
      return "hmm I didn't catch an email in there, can you paste the address?";
    case "work":
      return "haha gotcha, try something like 'designer at google', or tell me if you're between things!";
    case "pastWork":
      return "haha gotcha, try something like 'design intern at etsy, 2023', or tell me if there wasn't one!";
    case "openTo":
      return "which ones are you up for?  coffee chats, resume or portfolio reviews, mentoring, speaking.  any, all, or none!";
    default:
      if (asked.key === "linkedinUrl") return `hmm that doesn't look like a linkedin profile!  ${LINKEDIN_SHAPE_HINT}`;
      return `hmm I didn't quite catch that!  ${asked.question}`;
  }
}

async function currentUsableEmail(userId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  return user?.email && !isStudentAddress(user.email) ? user.email : null;
}

// Applies one extraction. Returns the key that now counts as filled, or null.
async function applyExtraction(
  userId: string,
  ex: Extraction,
  request: Request,
  outcome: { notice?: string; awaitingCode?: string },
): Promise<QuestFieldKey | null> {
  switch (ex.do) {
    case "none":
      return null;
    case "text": {
      let value = ex.value;
      if (ex.key === "birthday") {
        const parsed = parseBirthdayText(value);
        if (!parsed) return null;
        value = parsed;
      }
      if (ex.key === "labGreeting") value = value.slice(0, MAX_LAB_GREETING);
      if (ex.key === "linkedinUrl") {
        const normalized = normalizeLinkedinUrl(value);
        if (!normalized) return null;
        value = normalized;
      }
      if (ex.key === "currentLocation") {
        const city = matchCityText(value);
        if (!city) return null;
        await updateProfileFields(
          userId,
          { currentLocation: value, currentLocationGeonameId: String(city.geonameId) },
          { allowNetId: false },
        );
        return ex.key;
      }
      await updateProfileFields(userId, { [ex.key]: value }, { allowNetId: false });
      return ex.key;
    }
    case "list":
      await updateProfileFields(userId, { [ex.key]: ex.items }, { allowNetId: false });
      return ex.key;
    case "pastWork": {
      if (ex.company && ex.position) {
        await saveTypedJob(userId, "before", { company: ex.company, position: ex.position, year: ex.year ?? "" });
      }
      await confirmQuestField(userId, "pastWork");
      return "pastWork";
    }
    case "name": {
      if (ex.fullName) {
        const words = ex.fullName.trim().split(/\s+/);
        await updateProfileFields(
          userId,
          { firstName: words[0], lastName: words.slice(1).join(" ") },
          { allowNetId: false },
        );
      }
      await confirmQuestField(userId, "name");
      return "name";
    }
    case "email": {
      const address = ex.email ?? (await currentUsableEmail(userId));
      if (!address) return null;
      if ((await setPreferredEmail(userId, address, request)) === "code_sent") {
        const normalized = address.trim().toLowerCase();
        outcome.awaitingCode = normalized;
        outcome.notice = `a code is on its way to ${normalized}, so check your inbox!  type the 6 digits below`;
        return null;
      }
      await confirmQuestField(userId, "email");
      return "email";
    }
    case "work": {
      if (ex.company && ex.position) {
        await saveTypedJob(userId, "now", { company: ex.company, position: ex.position, year: "" });
      }
      await confirmQuestField(userId, "work");
      return "work";
    }
    case "history": {
      if (ex.note) await reportHistoryCorrection(userId, ex.note);
      const { done } = await reviewHistory(userId);
      if (!done) return null;
      await confirmQuestField(userId, "history");
      return "history";
    }
    case "openTo": {
      await updateProfileFields(userId, { openTo: openToPatch(ex.openTo) }, { allowNetId: false });
      await confirmQuestField(userId, "openTo");
      return "openTo";
    }
  }
}

// Scripted reply: the asked field's done-line plus the next question, in one
// message, matching what Tim would have said before the model era.
function scriptedSay(
  asked: QuestField,
  profile: QuestProfile,
  ctx: QuestionContext,
  doneOverride?: string,
): string {
  const doneLine = doneOverride ?? asked.done;
  const next = nextQuestField(profile);
  if (next) return `${doneLine}  ${renderQuestion(next, ctx, profile)}`;
  return questWrapUp(ctx);
}

type Interpreted = { extraction: Extraction; reply: string } | null;

function modelExtraction(
  field: QuestFieldKey | null,
  value: string | null,
  work: { company?: unknown; position?: unknown; year?: unknown } | null,
  openTo: Partial<Record<keyof OpenTo, unknown>> | null,
  note: string | null,
  rawAnswer: string,
): Extraction {
  if (!field) return { do: "none" };
  const spec = QUEST_FIELDS.find((f) => f.key === field)!;
  const confirmed = value !== null && (value.toLowerCase() === "confirmed" || YES_RE.test(value));
  switch (spec.kind) {
    case "name":
      return { do: "name", fullName: confirmed || !value ? null : value };
    case "email":
      return { do: "email", email: value && EMAIL_RE.test(value) ? value : null };
    case "work": {
      if (
        work &&
        typeof work.company === "string" &&
        work.company.trim() !== "" &&
        typeof work.position === "string" &&
        work.position.trim() !== ""
      ) {
        return { do: "work", company: work.company.trim(), position: work.position.trim() };
      }
      return confirmed ? { do: "work", company: null, position: null } : { do: "none" };
    }
    case "pastWork": {
      const year =
        work && (typeof work.year === "string" || typeof work.year === "number") ? String(work.year) : null;
      if (
        work &&
        year &&
        typeof work.company === "string" &&
        work.company.trim() !== "" &&
        typeof work.position === "string" &&
        work.position.trim() !== ""
      ) {
        return { do: "pastWork", company: work.company.trim(), position: work.position.trim(), year };
      }
      return confirmed ? { do: "pastWork", company: null, position: null, year: null } : { do: "none" };
    }
    case "list": {
      const items = value ? splitAnswerList(value) : [];
      return items.length > 0 ? { do: "list", key: spec.key as ListQuestKey, items } : { do: "none" };
    }
    case "history":
      return { do: "history", note };
    case "openTo": {
      if (openTo && OPEN_TO_KEYS.every((k) => typeof openTo[k] === "boolean")) {
        return {
          do: "openTo",
          openTo: Object.fromEntries(OPEN_TO_KEYS.map((k) => [k, openTo[k] as boolean])) as OpenTo,
        };
      }
      const parsed = parseOpenTo(value ?? rawAnswer);
      return parsed ? { do: "openTo", openTo: parsed } : { do: "none" };
    }
    default:
      return value ? { do: "text", key: spec.key, value: value.slice(0, MAX_ANSWER_LENGTH) } : { do: "none" };
  }
}

// One model call interprets the message (which field it answers, if any) and
// writes Tim's reply. Any closed gate or failure returns null and the caller
// uses the scripted path.
async function interpret(opts: {
  request: Request;
  userId: string;
  firstName: string;
  asked: QuestField;
  value: string;
  profile: QuestProfile;
  ctx: QuestionContext;
  history: ChatHistory;
}): Promise<Interpreted> {
  if (!isAiEnabled()) return null;
  if (checkRateLimit(opts.request, { max: 20, windowMs: 60_000 }, `ai-alumni:${opts.userId}`)) {
    return null;
  }
  const quota = await claimAiQuota(opts.userId);
  if (!quota.ok) return null;
  const name = opts.firstName || "them";
  const fields = profileFields(opts.profile).map((f) => {
    const v = opts.profile[f.key];
    const state = typeof v === "string" && v.trim() ? v : "UNANSWERED";
    return `- ${f.key} ("${f.label}", kind ${f.kind}${f.required ? ", required" : ""}): ${state}`;
  }).join("\n");
  const transcript = opts.history
    .map((m) => `${m.from === "tim" ? "tim" : name}: ${m.text}`)
    .join("\n");
  const prompt = [
    `Chatting with ${name}.`,
    `Name on file: ${opts.ctx.fullName ?? "unknown"}`,
    `Emails on file: ${opts.ctx.emails?.join(", ") || "none"}`,
    `DALI history on file: ${opts.ctx.historyLines?.join("; ") || "nothing"}`,
    `Profile fields:\n${fields}`,
    transcript ? `Recent messages:\n${transcript}` : "This is the start of the conversation.",
    `Question just asked was about: ${opts.asked.key} ("${opts.asked.label}")`,
    `Their latest message: ${opts.value}`,
  ].join("\n\n");
  try {
    const result = await generateShortText({
      task: "alumniChat",
      system: timSystem(opts.ctx.member === true),
      prompt,
      maxTokens: 500,
    });
    if (!result?.text) return null;
    await recordTokenUsage(opts.userId, quota.day, result.inputTokens, result.outputTokens);
    const parsed = JSON.parse(stripJsonFences(result.text)) as {
      field?: unknown;
      value?: unknown;
      work?: unknown;
      openTo?: unknown;
      note?: unknown;
      reply?: unknown;
    };
    if (typeof parsed.reply !== "string" || parsed.reply.trim() === "") return null;
    const field = isQuestFieldKey(parsed.field) ? parsed.field : null;
    const value =
      typeof parsed.value === "string" && parsed.value.trim() !== ""
        ? parsed.value.trim().slice(0, MAX_ANSWER_LENGTH)
        : null;
    const work =
      typeof parsed.work === "object" && parsed.work !== null
        ? (parsed.work as { company?: unknown; position?: unknown; year?: unknown })
        : null;
    const openTo =
      typeof parsed.openTo === "object" && parsed.openTo !== null
        ? (parsed.openTo as Partial<Record<keyof OpenTo, unknown>>)
        : null;
    const note =
      typeof parsed.note === "string" && parsed.note.trim() !== ""
        ? parsed.note.trim().slice(0, 1000)
        : null;
    return {
      extraction: modelExtraction(field, value, work, openTo, note, opts.value),
      reply: parsed.reply.trim().slice(0, 600),
    };
  } catch {
    return null;
  }
}


type ChatMessage = { from: "tim" | "you"; text: string };

export async function acceptQuest(userId: string) {
  const avatar = await prisma.pixelAvatar.findUnique({
    where: { userId },
    select: { userId: true },
  });
  if (!avatar) return null;
  await prisma.pixelAvatar.updateMany({
    where: { userId, questAcceptedAt: null },
    data: { questAcceptedAt: new Date() },
  });
  const { profile, ctx, percent } = await questProgress(userId);
  const first = nextQuestField(profile);
  const messages: ChatMessage[] = [
    { from: "tim", text: ctx.member ? MEMBER_GREETING : GREETING },
    ...(first ? [{ from: "tim" as const, text: renderQuestion(first, ctx, profile) }] : []),
  ];
  await saveMessages(userId, messages);
  return { profile, percent, messages };
}

export async function answerQuest(opts: {
  request: Request;
  userId: string;
  firstName: string;
  field: QuestFieldKey;
  value: string;
  history: unknown;
}): Promise<
  | {
      ok: true;
      profile: QuestProfile;
      percent: number;
      say: string;
      savedField: QuestFieldKey | null;
      awaitingCode?: string;
      rolesRound: RolesRound | null;
    }
  | { ok: false; error: string }
> {
  const { request, userId } = opts;
  const value = opts.value.trim().slice(0, MAX_ANSWER_LENGTH);
  if (value === "") return { ok: false, error: "that answer looks empty, try again?" };
  const asked = QUEST_FIELDS.find((f) => f.key === opts.field)!;
  const history = parseHistory(opts.history);
  const state = await loadQuestState(userId);
  if (!(opts.field in state.profile)) return { ok: false, error: "Tim doesn't need that one from you" };

  const interpreted = await interpret({
    request,
    userId,
    firstName: opts.firstName,
    asked,
    value,
    profile: state.profile,
    ctx: state.ctx,
    history,
  });

  const understood = interpreted ? interpreted.extraction : scriptedExtraction(asked, value);
  let savedField: QuestFieldKey | null = null;
  const outcome: { notice?: string; awaitingCode?: string } = {};
  try {
    savedField = await applyExtraction(userId, understood ?? { do: "none" }, request, outcome);
  } catch (e) {
    if (e instanceof BadRequestError || e instanceof ProfileConflictError) {
      return { ok: false, error: e.message };
    }
    throw e;
  }
  if (savedField) await confirmQuestField(userId, savedField);
  const { profile, ctx, percent } = await questProgress(userId);
  const flagged =
    understood?.do === "history" && understood.note
      ? "got it, I've flagged that for the team to fix!"
      : undefined;
  const startedRoles = understood?.do === "history" && !savedField && ctx.rolesRound !== null;
  const refused = !savedField && understood !== null && understood.do !== "none" && understood.do !== "history";
  const say = outcome.notice
    ? outcome.notice
    : startedRoles
      ? `${flagged ? `${flagged}  ` : ""}${ROLES_OVERALL_QUESTION}`
      : refused
        ? scriptedProbe(asked)
        : (interpreted?.reply ??
          (savedField ? scriptedSay(asked, profile, ctx, flagged) : scriptedProbe(asked)));
  await saveMessages(userId, [
    { from: "you", text: value },
    { from: "tim", text: say },
  ]);
  return {
    ok: true,
    profile,
    percent,
    say,
    savedField,
    rolesRound: ctx.rolesRound ?? null,
    ...(outcome.awaitingCode ? { awaitingCode: outcome.awaitingCode } : {}),
  };
}

export async function skipQuest(userId: string, field: QuestFieldKey) {
  const asked = QUEST_FIELDS.find((f) => f.key === field)!;
  if (asked.required) return { ok: false as const, error: "that one can't be skipped" };
  if (!(field in (await loadQuestState(userId)).profile)) {
    return { ok: false as const, error: "Tim doesn't need that one from you" };
  }
  if (!(await skipQuestField(userId, field))) return { ok: false as const, error: "Create your avatar first" };
  const { profile, ctx, percent } = await questProgress(userId);
  const say = scriptedSay(asked, profile, ctx, "no worries!");
  await saveMessages(userId, [
    { from: "you", text: "Skip that one" },
    { from: "tim", text: say },
  ]);
  return { ok: true as const, profile, percent, say };
}

const MAX_QUEST_JOBS = 40;

export async function importQuestJobs(userId: string, jobs: unknown) {
  if (!Array.isArray(jobs) || jobs.length === 0) return { ok: false as const, error: "pick at least one job to add" };
  if (jobs.length > MAX_QUEST_JOBS) return { ok: false as const, error: "that's too many jobs to add at once" };
  const rows = [];
  for (const job of jobs) {
    const get = (field: string) => String((job as Record<string, unknown> | null)?.[field] ?? "");
    const parsed = parseWorkExperience(get, { startOptional: true });
    if (!parsed.ok) return { ok: false as const, error: parsed.error };
    rows.push({ ...parsed.value, userId });
  }
  await importWorkExperiences({ userId, rows });
  await confirmQuestFields(userId, ["work", "pastWork"]);
  const { profile, percent } = await questProgress(userId);
  return { ok: true as const, profile, percent, imported: rows.length };
}
