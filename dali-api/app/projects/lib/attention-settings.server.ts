import { prisma } from "~/lib/db.server";
import { ATTENTION_JOB, resolveAttentionSettings, type AttentionSettings } from "./attention";

export async function attentionSettings(): Promise<AttentionSettings> {
  const row = await prisma.scheduledJob.findUnique({ where: { name: ATTENTION_JOB }, select: { settings: true } });
  return resolveAttentionSettings(row?.settings);
}
