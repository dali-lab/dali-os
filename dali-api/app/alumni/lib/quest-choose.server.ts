import { prisma } from "~/lib/db.server";
import { BadRequestError } from "~/lib/http-error";
import { normalizeEmailAddress } from "~/lib/user-email.server";
import {
  DIETARY_CHOICES,
  QUEST_FIELDS,
  birthdayFromParts,
  choiceLabel,
  nextQuestField,
  renderQuestion,
  type ChoiceFieldKey,
  type QuestField,
  type QuestProfile,
  type QuestionContext,
} from "~/alumni/lib/quest";
import { confirmQuestField, loadQuestState, questProgress } from "~/alumni/lib/alumni-game.server";
import { saveBasedIn } from "~/alumni/lib/alumni-onboarding.server";
import {
  listLegacyProjects,
  listRoleOptions,
  setLegacyRole,
  type LegacyProject,
  type RoleOption,
} from "~/alumni/lib/legacy-roles.server";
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
      roles?: { projects: LegacyProject[]; options: RoleOption[] };
    }
  | { ok: false; error: string };

const MAX_PLACE_LABEL = 200;
const MAX_SKIPPED = 50;
const OPEN_TO_KEYS = ["coffeeChats", "resumeReviews", "partnerReferrals", "mentoring", "speaking"] as const;

type Step = {
  label: string;
  saved: ChoiceFieldKey | null;
  doneLine?: string;
  say?: string;
  awaitingCode?: string;
  roles?: { projects: LegacyProject[]; options: RoleOption[] };
};

const asRecord = (value: unknown): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new BadRequestError("Invalid answer.");
  return value as Record<string, unknown>;
};

function scriptedLine(asked: QuestField, profile: QuestProfile, ctx: QuestionContext, doneLine?: string): string {
  const next = nextQuestField(profile);
  if (next) return `${doneLine ?? asked.done}  ${renderQuestion(next, ctx)}`;
  return "that's a complete profile!  you're officially settled in, welcome back to the lab!!";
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
  await confirmQuestField(userId, "email");
  return { label: address, saved: "email" };
}

async function chooseHistory(userId: string, value: Record<string, unknown>): Promise<Step> {
  const action = value.action;
  if (action !== "looks-right" && action !== "role" && action !== "role-skip") {
    throw new BadRequestError("Invalid answer.");
  }
  const skipped = new Set(
    (Array.isArray(value.skipped) ? value.skipped : [])
      .filter((id): id is string => typeof id === "string")
      .slice(0, MAX_SKIPPED),
  );
  let roleLabel = "";
  if (action === "role" || action === "role-skip") {
    if (typeof value.projectId !== "string") throw new BadRequestError("Invalid answer.");
    if (action === "role-skip") skipped.add(value.projectId);
    else {
      if (typeof value.domainId !== "string") throw new BadRequestError("Invalid answer.");
      await setLegacyRole(userId, value.projectId, value.domainId);
      roleLabel = (await listRoleOptions()).find((o) => o.id === value.domainId)?.label ?? "";
    }
  }
  const label = choiceLabel("history", value, roleLabel);
  const remaining = (await listLegacyProjects(userId)).filter((p) => !skipped.has(p.projectId));
  if (remaining.length === 0) {
    await confirmQuestField(userId, "history");
    return { label, saved: "history" };
  }
  const lead = action === "looks-right" ? "nice!  a few of those projects don't say what you did, so help me out!" : "got it!";
  return {
    label,
    saved: null,
    say: `${lead}  what did you do on ${remaining[0].name}?`,
    roles: { projects: remaining, options: await listRoleOptions() },
  };
}

async function runChoice(
  userId: string,
  field: ChoiceFieldKey,
  value: Record<string, unknown>,
  request: Request,
): Promise<Step> {
  switch (field) {
    case "name":
      if (value.confirmed !== true) throw new BadRequestError("Invalid answer.");
      await confirmQuestField(userId, "name");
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
      const year = value.year === undefined || value.year === null ? null : Number(value.year);
      const date = birthdayFromParts(Number(value.month), Number(value.day), year);
      if (!date) throw new BadRequestError("That isn't a real date.");
      await updateProfileFields(userId, { birthday: date }, { allowNetId: false });
      return {
        label: choiceLabel(field, { month: value.month, day: value.day, year: year ?? undefined }),
        saved: "birthday",
      };
    }
    case "dietaryRestrictions": {
      const option = DIETARY_CHOICES.find((c) => c === value.option);
      if (!option) throw new BadRequestError("Pick one of the options.");
      await updateProfileFields(userId, { dietaryRestrictions: option === "None" ? "" : option }, { allowNetId: false });
      if (option === "None") await confirmQuestField(userId, "dietaryRestrictions");
      return { label: option, saved: "dietaryRestrictions" };
    }
    case "openTo": {
      if (!OPEN_TO_KEYS.every((k) => typeof value[k] === "boolean")) throw new BadRequestError("Invalid answer.");
      const choices = Object.fromEntries(OPEN_TO_KEYS.map((k) => [k, value[k] as boolean])) as OpenToChoices;
      await updateProfileFields(userId, { openTo: openToPatch(choices) }, { allowNetId: false });
      await confirmQuestField(userId, "openTo");
      return { label: choiceLabel(field, choices), saved: "openTo" };
    }
  }
}

async function finish(userId: string, field: ChoiceFieldKey | "email", step: Step): Promise<ChooseOutcome> {
  const asked = QUEST_FIELDS.find((f) => f.key === field)!;
  const { profile, ctx, percent } = await questProgress(userId);
  const say = step.say ?? scriptedLine(asked, profile, ctx, step.doneLine);
  await saveTimLine(userId, step.label, say);
  return {
    ok: true,
    profile,
    percent,
    say,
    savedField: step.saved,
    ...(step.awaitingCode ? { awaitingCode: step.awaitingCode } : {}),
    ...(step.roles ? { roles: step.roles } : {}),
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
    await confirmQuestField(opts.userId, "email");
    return await finish(opts.userId, "email", { label: "code entered", saved: "email", doneLine: "got it, that's where we'll reach you!" });
  } catch (e) {
    return failure(e);
  }
}
