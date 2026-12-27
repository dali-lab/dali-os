import { BadRequestError } from "~/lib/http-error";
import { normalizeEmailAddress } from "~/lib/user-email.server";
import {
  QUEST_FIELDS,
  birthdayFromParts,
  choiceLabel,
  confirmLabel,
  isRecordConfirmKey,
  nextQuestField,
  renderQuestion,
  type ChoiceFieldKey,
  type QuestField,
  type QuestProfile,
  type QuestionContext,
  type RolesRound,
  questWrapUp,
} from "~/alumni/lib/quest";
import { DIETARY_OPTIONS } from "~/alumni/lib/alumni-onboarding";
import { prisma } from "~/lib/db.server";
import { confirmQuestField, loadQuestState, questProgress } from "~/alumni/lib/alumni-game.server";
import { saveBasedIn, saveHometown } from "~/alumni/lib/alumni-onboarding.server";
import {
  listRoleOptions,
  saveOverallRoles,
  setLegacyRole,
  skipRole,
} from "~/members/lib/legacy-roles.server";
import { ROLES_OVERALL_QUESTION, reviewHistory } from "~/alumni/lib/quest-roles.server";
import { chooseContactEmail, confirmContactEmail } from "~/members/lib/contact-email.server";
import { openToPatch, type OpenToChoices } from "~/members/lib/open-to";
import { updateProfileFields, ProfileConflictError } from "~/members/lib/profile-update.server";

export type ChooseOutcome =
  | {
      ok: true;
      profile: QuestProfile;
      percent: number;
      say: string;
      savedField: ChoiceFieldKey | null;
      awaitingCode?: string;
      rolesRound: RolesRound | null;
    }
  | { ok: false; error: string };

const MAX_PLACE_LABEL = 200;
const MAX_DIETARY_ITEMS = 8;
const MAX_DIETARY_LENGTH = 60;
const OPEN_TO_KEYS = ["coffeeChats", "resumeReviews", "mentoring", "speaking"] as const;

type Step = {
  label: string;
  saved: ChoiceFieldKey | null;
  doneLine?: string;
  say?: string | ((ctx: QuestionContext) => string);
  awaitingCode?: string;
};

const asRecord = (value: unknown): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new BadRequestError("Invalid answer.");
  return value as Record<string, unknown>;
};

function scriptedLine(asked: QuestField, profile: QuestProfile, ctx: QuestionContext, doneLine?: string): string {
  const next = nextQuestField(profile);
  if (next) return `${doneLine ?? asked.done}  ${renderQuestion(next, ctx, profile)}`;
  return questWrapUp(ctx);
}

async function saveTimLine(userId: string, you: string, tim: string) {
  await prisma.alumniChatMessage.createMany({
    data: [
      { userId, from: "you", text: you },
      { userId, from: "tim", text: tim },
    ],
  });
}

async function chooseEmail(userId: string, value: Record<string, unknown>, request: Request): Promise<Step> {
  const address = typeof value.address === "string" ? normalizeEmailAddress(value.address) : "";
  const { ctx } = await loadQuestState(userId);
  if (!ctx.emails?.some((e) => normalizeEmailAddress(e) === address)) {
    throw new BadRequestError("Pick one of the addresses on file.");
  }
  const { status } = await chooseContactEmail({ userId, address, request });
  if (status === "code_sent") {
    return {
      label: address,
      saved: null,
      awaitingCode: address,
      say: `a code is on its way to ${address}, so check your inbox!  type the 6 digits below`,
    };
  }
  return { label: address, saved: "email" };
}

function projectQuestion(round: RolesRound | null, lead: string): string {
  if (!round || round.phase !== "project") return lead;
  const position = round.total - round.projects.length + 1;
  return `${lead}  what did you do on ${round.projects[0].name}?  (${position} of ${round.total})`;
}

async function chooseHistory(userId: string, value: Record<string, unknown>): Promise<Step> {
  const action = value.action;
  if (action === "looks-right") {
    const { done } = await reviewHistory(userId);
    return done ? { label: "looks right", saved: "history" } : { label: "looks right", saved: null, say: ROLES_OVERALL_QUESTION };
  }
  const options = await listRoleOptions();
  if (action === "roles-overall") {
    const ids = Array.isArray(value.domainIds) ? value.domainIds.filter((i): i is string => typeof i === "string") : [];
    const view = await saveOverallRoles(userId, ids);
    const label = view.options.filter((o) => view.selected.includes(o.id)).map((o) => o.label).join(", ") || "not sure";
    const { ctx } = await loadQuestState(userId);
    if (!ctx.rolesRound) {
      const settled = view.selected.length === 1 ? view.options.find((o) => o.id === view.selected[0])?.label : null;
      return {
        label,
        saved: "history",
        doneLine: settled ? `that settles it, so I put ${settled} on every project.` : undefined,
      };
    }
    return { label, saved: null, say: (c) => projectQuestion(c.rolesRound ?? null, "got it!") };
  }
  if (typeof value.projectId !== "string") throw new BadRequestError("Invalid answer.");
  let label: string;
  if (action === "role") {
    if (typeof value.domainId !== "string") throw new BadRequestError("Invalid answer.");
    await setLegacyRole(userId, value.projectId, value.domainId);
    label = options.find((o) => o.id === value.domainId)?.label ?? "";
  } else if (action === "role-skip") {
    if (!(await skipRole(userId, value.projectId))) throw new BadRequestError("Create your avatar first.");
    label = choiceLabel("history", value);
  } else {
    throw new BadRequestError("Invalid answer.");
  }
  const { ctx } = await loadQuestState(userId);
  if (!ctx.rolesRound) return { label, saved: "history" };
  return { label, saved: null, say: (c) => projectQuestion(c.rolesRound ?? null, "got it!") };
}

async function confirmRecord(userId: string, field: ChoiceFieldKey): Promise<Step> {
  if (!isRecordConfirmKey(field)) throw new BadRequestError("Invalid answer.");
  const { ctx } = await loadQuestState(userId);
  if (!ctx.record?.[field]) throw new BadRequestError("Nothing on record to confirm.");
  if (field === "currentLocation" && !ctx.placeOnRecord) throw new BadRequestError("Pick a city from the list.");
  return { label: confirmLabel(ctx.record[field]), saved: field };
}

function dietaryItems(value: unknown): string[] {
  const raw = (Array.isArray(value) ? value : [])
    .filter((i): i is string => typeof i === "string")
    .map((i) => i.trim().replace(/\s+/g, " "))
    .filter(Boolean);
  if (raw.length === 0) throw new BadRequestError("Pick at least one option.");
  if (raw.length > MAX_DIETARY_ITEMS || raw.some((i) => i.length > MAX_DIETARY_LENGTH)) {
    throw new BadRequestError("Keep each answer short.");
  }
  const none = DIETARY_OPTIONS[0];
  return raw.includes(none) ? [none] : [...new Set(raw)];
}

async function runChoice(
  userId: string,
  field: ChoiceFieldKey,
  value: Record<string, unknown>,
  request: Request,
): Promise<Step> {
  if (value.confirm === true && field !== "history" && field !== "name" && field !== "email") {
    return confirmRecord(userId, field);
  }
  switch (field) {
    case "name":
      if (value.confirmed !== true) throw new BadRequestError("Invalid answer.");
      return { label: choiceLabel(field, value), saved: "name" };
    case "email":
      return chooseEmail(userId, value, request);
    case "classYear": {
      if (typeof value.year !== "number" || !Number.isInteger(value.year)) {
        throw new BadRequestError("Pick a class year.");
      }
      await updateProfileFields(userId, { classYear: value.year }, { allowNetId: false });
      return { label: choiceLabel(field, value), saved: "classYear" };
    }
    case "currentLocation": {
      const id = value.geonameId;
      const label = typeof value.label === "string" ? value.label.trim().slice(0, MAX_PLACE_LABEL) : "";
      if (typeof id !== "number" || !Number.isInteger(id) || id <= 0 || label === "") {
        throw new BadRequestError("Pick a city from the list.");
      }
      await saveBasedIn(userId, { currentLocation: label, currentLocationGeonameId: String(id) });
      return { label, saved: "currentLocation" };
    }
    case "hometown": {
      const label = typeof value.label === "string" ? value.label.trim().slice(0, MAX_PLACE_LABEL) : "";
      if (label === "") throw new BadRequestError("Pick a city from the list.");
      await saveHometown(userId, label);
      return { label, saved: "hometown" };
    }
    case "history":
      return chooseHistory(userId, value);
    case "askMeAbout": {
      const items = [
        ...new Set(
          (Array.isArray(value.items) ? value.items : [])
            .filter((i): i is string => typeof i === "string")
            .map((i) => i.trim())
            .filter(Boolean),
        ),
      ];
      if (items.length === 0) throw new BadRequestError("Pick at least one topic.");
      await updateProfileFields(userId, { askMeAbout: items }, { allowNetId: false });
      return { label: choiceLabel(field, { items }), saved: "askMeAbout" };
    }
    case "birthday": {
      const date = birthdayFromParts(Number(value.month), Number(value.day), Number(value.year));
      if (!date) throw new BadRequestError("That isn't a real date.");
      await updateProfileFields(userId, { birthday: date }, { allowNetId: false });
      return {
        label: choiceLabel(field, { month: value.month, day: value.day, year: value.year }),
        saved: "birthday",
      };
    }
    case "dietaryRestrictions": {
      const items = dietaryItems(value.items);
      await updateProfileFields(
        userId,
        { dietaryRestrictions: items[0] === DIETARY_OPTIONS[0] ? "" : items.join(", ") },
        { allowNetId: false },
      );
      return { label: choiceLabel(field, { items }), saved: "dietaryRestrictions" };
    }
    case "openTo": {
      if (!OPEN_TO_KEYS.every((k) => typeof value[k] === "boolean")) throw new BadRequestError("Invalid answer.");
      const choices = Object.fromEntries(OPEN_TO_KEYS.map((k) => [k, value[k] as boolean])) as OpenToChoices;
      await updateProfileFields(userId, { openTo: openToPatch(choices) }, { allowNetId: false });
      return { label: choiceLabel(field, choices), saved: "openTo" };
    }
    default:
      throw new BadRequestError("Invalid answer.");
  }
}

async function finish(userId: string, field: ChoiceFieldKey | "email", step: Step): Promise<ChooseOutcome> {
  const asked = QUEST_FIELDS.find((f) => f.key === field)!;
  if (step.saved) await confirmQuestField(userId, step.saved);
  const { profile, ctx, percent } = await questProgress(userId);
  const say =
    typeof step.say === "function" ? step.say(ctx) : (step.say ?? scriptedLine(asked, profile, ctx, step.doneLine));
  await saveTimLine(userId, step.label, say);
  return {
    ok: true,
    profile,
    percent,
    say,
    savedField: step.saved,
    rolesRound: ctx.rolesRound ?? null,
    ...(step.awaitingCode ? { awaitingCode: step.awaitingCode } : {}),
  };
}

function failure(e: unknown): ChooseOutcome {
  if (e instanceof BadRequestError || e instanceof ProfileConflictError) return { ok: false, error: e.message };
  throw e;
}

export async function chooseQuest(opts: {
  request: Request;
  userId: string;
  field: ChoiceFieldKey;
  value: unknown;
}): Promise<ChooseOutcome> {
  try {
    if (!(opts.field in (await loadQuestState(opts.userId)).profile)) throw new BadRequestError("Tim doesn't need that one from you");
    const step = await runChoice(opts.userId, opts.field, asRecord(opts.value), opts.request);
    return await finish(opts.userId, opts.field, step);
  } catch (e) {
    return failure(e);
  }
}

export async function confirmQuestEmail(opts: {
  request: Request;
  userId: string;
  address: unknown;
  code: unknown;
}): Promise<ChooseOutcome> {
  try {
    if (typeof opts.address !== "string" || typeof opts.code !== "string") throw new BadRequestError("Invalid answer.");
    await confirmContactEmail({ userId: opts.userId, address: opts.address, code: opts.code, request: opts.request });
    return await finish(opts.userId, "email", {
      label: "code entered",
      saved: "email",
      doneLine: "got it, that's where we'll reach you!",
    });
  } catch (e) {
    return failure(e);
  }
}
