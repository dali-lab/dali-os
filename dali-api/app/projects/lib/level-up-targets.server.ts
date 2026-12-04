import { prisma } from "~/lib/db.server";
import type { SlotBinding } from "~/projects/lib/form-slots";
import type { Level } from "~/lib/level";

// Parses a level string to Level enum. Accepts "P1"/"P2"/"P3" and their full
// names "Learner"/"Doer"/"Mentor" (case-insensitive).
function parseLevel(raw: string): Level | null {
  const s = raw.trim().toLowerCase();
  if (s === "p1" || s === "learner") return "P1";
  if (s === "p2" || s === "doer") return "P2";
  if (s === "p3" || s === "mentor") return "P3";
  return null;
}

export type TargetPromotion = {
  domainId: string;
  domainName: string;
  targetLevel: Level;
  alreadyPromoted: boolean;
} | null;

// Resolves target domain + level for each user from their raw form submission.
// Returns null for rows where the mapping doesn't have target-domain /
// target-level, or the answers can't be resolved.
export async function resolveTargetPromotions(
  userIds: string[],
  cycleIds: string[],
  binding: Pick<NonNullable<SlotBinding>, "mapping"> | null,
): Promise<Map<string, TargetPromotion>> {
  const result = new Map<string, TargetPromotion>();
  if (!binding?.mapping || userIds.length === 0) return result;

  const domainEntry = binding.mapping.entries.find(
    (e) => e.role === "target-domain" && e.source === "question",
  );
  const levelEntry = binding.mapping.entries.find(
    (e) => e.role === "target-level" && e.source === "question",
  );
  if (!domainEntry || !levelEntry) return result;

  const domainKey =
    domainEntry.source === "question" ? domainEntry.questionKey : null;
  const levelKey =
    levelEntry.source === "question" ? levelEntry.questionKey : null;
  if (!domainKey || !levelKey) return result;

  const subs = await prisma.formSubmission.findMany({
    where: {
      staffingCycleId: { in: cycleIds },
      slot: "level-up",
      userId: { in: userIds },
    },
    orderBy: { createdAt: "desc" },
    select: { userId: true, answers: true },
  });

  // Most recent submission per user.
  const seen = new Set<string>();
  const rawByUser = new Map<string, Record<string, unknown>>();
  for (const s of subs) {
    if (!s.userId || seen.has(s.userId)) continue;
    seen.add(s.userId);
    rawByUser.set(s.userId, (s.answers as Record<string, unknown>) ?? {});
  }

  // Batch-resolve domain ids + names. We try treating the raw answer as a
  // domain ID first; if that misses we fall back to displayName matching.
  const rawDomainAnswers = [...rawByUser.values()]
    .map((a) => a[domainKey])
    .filter((v): v is string => typeof v === "string" && v.length > 0);
  const uniqueAnswers = [...new Set(rawDomainAnswers)];

  const byId = await prisma.domain.findMany({
    where: { id: { in: uniqueAnswers } },
    select: { id: true, displayName: true },
  });
  const byName = await prisma.domain.findMany({
    where: {
      displayName: {
        in: uniqueAnswers.filter((a) => !byId.find((d) => d.id === a)),
        mode: "insensitive",
      },
    },
    select: { id: true, displayName: true },
  });
  const domainLookup = new Map<string, { id: string; displayName: string }>();
  for (const d of [...byId, ...byName]) {
    domainLookup.set(d.id, d);
    domainLookup.set(d.displayName.toLowerCase(), d);
  }

  // Current eligibility levels per user so we can flag already-promoted rows.
  const eligibilities = await prisma.domainEligibility.findMany({
    where: { userId: { in: userIds } },
    select: { userId: true, domainId: true, level: true },
  });
  type EligKey = `${string}:${string}`;
  const currentLevel = new Map<EligKey, Level>();
  for (const e of eligibilities) {
    currentLevel.set(`${e.userId}:${e.domainId}`, e.level);
  }

  const LEVEL_ORDER: Record<Level, number> = { P1: 1, P2: 2, P3: 3 };

  for (const userId of userIds) {
    const answers = rawByUser.get(userId);
    if (!answers) {
      result.set(userId, null);
      continue;
    }
    const rawDomain = answers[domainKey];
    const rawLevel = answers[levelKey];
    if (typeof rawDomain !== "string" || typeof rawLevel !== "string") {
      result.set(userId, null);
      continue;
    }
    const domain =
      domainLookup.get(rawDomain) ??
      domainLookup.get(rawDomain.toLowerCase());
    const targetLevel = parseLevel(rawLevel);
    if (!domain || !targetLevel) {
      result.set(userId, null);
      continue;
    }
    const existing = currentLevel.get(`${userId}:${domain.id}`);
    const alreadyPromoted = Boolean(
      existing && LEVEL_ORDER[existing] >= LEVEL_ORDER[targetLevel],
    );
    result.set(userId, {
      domainId: domain.id,
      domainName: domain.displayName,
      targetLevel,
      alreadyPromoted,
    });
  }

  return result;
}

