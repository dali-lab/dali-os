import { prisma } from "~/lib/db.server";
import type { Question } from "~/types";
import { blindAnswers, identityMask, type IdentityMask } from "./blind-answers";
import { domainApplicationBlindLabel, domainApplicationBlindLabels } from "./anonymization.server";
import { seesAllCycleDomains } from "./cycle-access.server";

const IDENTITY_SELECT = {
  firstName: true,
  lastName: true,
  nameOnFile: true,
  netId: true,
  handle: true,
  githubUsername: true,
  phoneNumber: true,
} as const;

export async function applicantMask(applicantUserId: string): Promise<IdentityMask> {
  const user = await prisma.user.findUnique({ where: { id: applicantUserId }, select: IDENTITY_SELECT });
  return identityMask(user ?? {});
}

export type AnswerSource = "general" | { domainApplicationId: string; continuedInterest?: boolean };

export type BlindView = {
  mask: IdentityMask;
  answers: (source: AnswerSource, questions: Question[], answers: unknown) => ReturnType<typeof blindAnswers>;
};

function sourceParam(source: AnswerSource): string {
  if (source === "general") return "general";
  return `${source.continuedInterest ? "continued" : "domain"}~${source.domainApplicationId}`;
}

/**
 * `applicationId` is the application under review. `priorId` names the earlier application
 * of the same person that the answers come from, when it isn't that one.
 */
export async function loadBlindView(args: {
  applicantUserId: string;
  applicationId: string;
  priorId?: string;
  origin?: string;
}): Promise<BlindView> {
  const { applicationId, priorId, origin = "" } = args;
  const mask = await applicantMask(args.applicantUserId);
  return {
    mask,
    answers: (source, questions, answers) =>
      blindAnswers(questions, answers, {
        mask,
        href: ({ questionKey, index, name }) =>
          `${origin}/api/hiring/applications/${encodeURIComponent(applicationId)}/answer/` +
          [sourceParam(source), questionKey, String(index), name].map(encodeURIComponent).join("/") +
          (priorId ? `?prior=${encodeURIComponent(priorId)}` : ""),
      }),
  };
}

/** The mask for someone reading one domain application blind, or null when they see everything on it. */
export async function maskForViewer(args: {
  viewerId: string;
  cycleId: string;
  domainApplicationId: string;
  applicantUserId: string;
  request?: Request;
}): Promise<IdentityMask | null> {
  const { viewerId, cycleId, domainApplicationId, applicantUserId, request } = args;
  if (await seesAllCycleDomains(viewerId, cycleId, request)) return null;
  const label = await domainApplicationBlindLabel({ cycleId, domainApplicationId });
  return label ? applicantMask(applicantUserId) : null;
}

/**
 * Blind labels by application id for someone reading a list that spans the cycle. An applicant is
 * blind to them when the listed row is, or when any domain they review that person in still is.
 */
export async function applicationBlindLabelsForViewer(args: {
  viewerId: string;
  cycleId: string;
  rows: { id: string; applicationId: string }[];
  request?: Request;
}): Promise<Map<string, string>> {
  const { viewerId, cycleId, rows, request } = args;
  if (rows.length === 0 || (await seesAllCycleDomains(viewerId, cycleId, request))) return new Map();
  const reviewed = await prisma.domainApplication.findMany({
    where: {
      applicationId: { in: [...new Set(rows.map((r) => r.applicationId))] },
      selected: true,
      domain: { cycleReviewers: { some: { userId: viewerId, applicationCycleId: cycleId } } },
    },
    select: { id: true, applicationId: true },
  });
  const all = [...rows, ...reviewed];
  const labels = await domainApplicationBlindLabels({
    cycleId,
    domainApplicationIds: [...new Set(all.map((r) => r.id))],
  });
  return new Map(all.flatMap((r) => (labels.has(r.id) ? [[r.applicationId, labels.get(r.id)!] as const] : [])));
}
