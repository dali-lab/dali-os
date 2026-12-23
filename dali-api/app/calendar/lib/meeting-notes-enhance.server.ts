// Shared core of Enhance generation (specs/meeting-notes-model.md §2, §6):
// build the roster/meeting context, call the model, verify the plan against
// the real transcript, and persist it on the recording. Both
// POST /api/ai/meeting-notes/enhance and the MCP `enhance_meeting_notes` tool
// call this — everything specific to the caller (auth, the AI feature flag,
// per-user burst rate limiting) stays at each call site, since those checks
// need a Request/session in one case and an MCP scope in the other.
//
// NEVER log the transcript, the note's text, or the model's raw response.

import Anthropic from "@anthropic-ai/sdk";
import { generateShortText, resolveAiProvider, stripJsonFences } from "~/lib/ai.server";
import { recordTokenUsage } from "~/lib/ai-usage.server";
import { formatRecordingTranscript, storedLines } from "~/calendar/lib/meeting-recording.server";
import { verifyEnhancePlan, type VerifyRosterUser } from "~/calendar/lib/meeting-notes-verify";
import { fullName } from "~/lib/display";
import { currentTerm } from "~/lib/roles";
import { prisma } from "~/lib/db.server";
import { claimAiQuota } from "~/lib/ai-quota.server";
import type { MeetingRecording, Prisma } from "~/generated/prisma/client";
import {
  actionItemMatchesBlock,
  type EnhanceActionItem,
  type EnhancePlan,
  type SnapshotBlock,
  type StoredEnhanceNotes,
} from "~/components/meeting-recorder/enhance-plan";
import { z } from "zod";

// Shared by the Write notes and Enhance routes and the MCP tool: one per-user burst budget.
export const AI_BURST_MAX = 10;
export const AI_BURST_WINDOW_MS = 60_000;

// About 150k tokens, roughly twelve hours of speech; still fits Haiku 4.5's 200k context on the gateway.
export const TRANSCRIPT_MAX = 600_000;

const MAX_BLOCKS = 500;
// The SDK refuses non-streaming requests above ~21k max tokens.
export const ENHANCE_MAX_TOKENS = 16_000;

export const EnhanceBlocksSchema = z
  .array(z.object({ id: z.string().min(1), type: z.string().min(1), text: z.string(), parentId: z.string().min(1).optional() }))
  .max(MAX_BLOCKS);

const EnhanceBlockOpSchema = z.union([
  z.object({ id: z.string(), op: z.literal("keep") }),
  z.object({ id: z.string(), op: z.literal("expand"), text: z.string(), cites: z.array(z.number()).optional() }),
  z.object({
    op: z.literal("insert"),
    after: z
      .string()
      .nullable()
      .optional()
      .transform((v) => v ?? null),
    under: z.string().optional(),
    type: z.string(),
    text: z.string(),
    cites: z.array(z.number()).optional(),
    added: z.boolean().optional(),
  }),
]);

const EnhanceActionItemSchema = z.object({
  text: z.string(),
  ownerName: z.string().nullable().optional(),
  due: z.string().nullable().optional(),
  dueSource: z.string().nullable().optional(),
  cites: z.array(z.number()).optional(),
});

const EnhancePlanSchema = z.object({
  blocks: z.array(EnhanceBlockOpSchema),
  actionItems: z.array(EnhanceActionItemSchema),
});

const SYSTEM_PROMPT = `You enhance meeting notes for a university software lab. You are given the note's current blocks (each with an id), a raw speech-to-text transcript with timestamps, the occurrence's roster, the meeting type, the occurrence date, and who the recorder was. \
"You" in the transcript is the recorder (their microphone, named below as "Recorder") and "Others" is everyone else on the call; renamed speakers use their roster name.

How to enhance:
The author's notes are the skeleton and the signal. Each line they typed marks something they cared about, usually in shorthand. Your job is to turn each line into the complete note they would have written with time to spare, using what was actually said in the transcript. Treat every author line as a question: "what did the meeting say about this?" Then answer it in the note.

Nested blocks are listed indented under their parent with "under <parent id>"; they are author lines too, and get the same treatment.

For each existing block, in order, emit exactly one op:
- {"id","op":"expand","text","cites":[seconds,...]} is the default whenever the transcript discussed the line's topic. "text" starts with the author's own words, unchanged, then continues with what they left out: the specifics (numbers, names, dates, options weighed), the reason or tradeoff behind it, the outcome, and any next step. Fix only obvious typos in the author's words; never reword or drop them.
- {"id","op":"keep"} only when the transcript never touches the line, or the line already says everything the transcript does. Never emit an expand that repeats the author's text, rewords it without new facts, or only attaches cites; that is a keep.

Examples of expanding an author line (transcript facts in brackets):
- "100, growing" [we're at about 100 active users, up roughly 20% a month since launch] becomes "100, growing: about 100 active users, up roughly 20% a month since launch."
- "auth -> phase 2" [we're pushing SSO to phase two because the partner's IT review won't finish before the demo] becomes "auth -> phase 2: SSO moves to phase two since the partner's IT review won't finish before the demo."
- "Budget" [the partner approved 40 more hours for the spring term] becomes "Budget: partner approved 40 more hours for the spring term."
Bad expand (do not do this): "Budget" becomes "Budget." or "Discussed the budget."

When a line has more detail than fits in one sentence, keep the expand to one sentence and add the rest as {"op":"insert","under":"<that block's id>","type":"bulletListItem",...} bullets nested under it, one fact per bullet, at most four. Read the line's existing nested blocks first and never repeat what they already say.
An author heading is a section cue: under it, insert bulletListItem bullets for what the transcript says about that topic, after the last block in that section.
If the meeting spent real time on a topic the author didn't note at all, add it after the author's notes: one "heading" insert naming the topic plus a few bullets. Skip small talk, logistics, and passing mentions.
Open the note with a summary: one "paragraph" insert with "after": null, first in "blocks". Two or three sentences, at most 300 characters: what the meeting covered, what was decided, then who is doing what. It is shown when the note's link is shared, so leave out anything personal or sensitive. Skip it when the note already opens with a summary; keep or expand that one instead.
If there are no note blocks at all: write them from the transcript, one heading per main topic in the order discussed, each with a few bullets, all with "after": null and the summary first.

Writing style: short, concrete, scannable. Lead with the fact, not "The team discussed" or "It was mentioned that". Use the words people actually said for names, product terms, and numbers. No filler, no hedging, no em dashes, no summary of the summary.

Rules, all mandatory:
- Every existing block appears exactly once, in order, as a keep or expand.
- Inserts are {"op":"insert","after":"<id or null>" or "under":"<id>","type":"heading"|"paragraph"|"bulletListItem","text","cites":[seconds,...],"added":true}. "after" names the existing block id it follows; "under" nests it as the last child of that block.
- Never insert an "Action items" or "Tasks" heading or checklist items: "actionItems" below become suggested tasks the author reviews, and the note's Tasks section is built from them.
- If there is no "Decisions" heading among the given blocks and the meeting made decisions, insert one (type "heading") with a bullet per decision.
- A heading the transcript doesn't support (most often "Agenda" on an unused template) gets no inserts under it and stays "keep". Never invent content to fill it.
- Never invent names, dates, numbers, or facts the transcript doesn't support. Every word you add must come from the transcript.
- Every "expand" or "insert" must cite the transcript second(s) (the line's leading [mm:ss], converted to seconds) it drew from in "cites".
- List action items separately in "actionItems": [{"text","ownerName": the name as spoken in the transcript — a first name alone is fine, and when "You"/the Recorder says "I'll ..." or similar use the Recorder's own name — NEVER substitute a different roster member's name and never invent one (omit ownerName if no owner is stated), "due": an ISO date resolved against the given occurrence date (omit if none), "dueSource": the phrase it came from, e.g. "by Friday" (omit if no due), "cites":[seconds,...]}].
- Respond with ONLY a single JSON object shaped exactly like: {"blocks":[...],"actionItems":[...]}. No markdown code fences, no commentary, no preamble.`;

const INTERVIEW_SYSTEM_PROMPT = `You enhance a hiring interview's notes for a university software lab. You are given the note's current blocks (each with an id), a raw speech-to-text transcript with timestamps, the interviewers' names, and the interview date.
The interview usually happens around one laptop, so speakers are labelled "Speaker 1", "Speaker 2", and so on, or by name where someone renamed them. One speaker is the candidate; the rest are interviewers. Tell them apart from context: interviewers ask the questions and the candidate answers them. Speaker labels from speech-to-text can drift, so judge each line by what is said, not only by its label. Write about the candidate as "the candidate" if you need to, never by speaker number.

How to enhance:
The interviewers' notes are the skeleton. Each line they typed is usually a question they asked or a topic they wanted covered, in shorthand. Your job is to turn each line into a complete record of what the candidate said about it, using the transcript. Treat every line as a question: "what did the candidate say about this?" Then answer it in the note.

Nested blocks are listed indented under their parent with "under <parent id>"; they are author lines too, and get the same treatment.

For each existing block, in order, emit exactly one op:
- {"id","op":"expand","text","cites":[seconds,...]} is the default whenever the transcript covered the line's topic. "text" starts with the interviewer's own words, unchanged, then continues with the candidate's answer: what they built or did, their specific role, the tools and approaches they named, numbers and outcomes, and how they reasoned about tradeoffs. Fix only obvious typos in the interviewer's words; never reword or drop them.
- {"id","op":"keep"} only when the transcript never touches the line, or the line already says everything the transcript does. Never emit an expand that repeats the interviewer's text, rewords it without new facts, or only attaches cites; that is a keep.

Examples of expanding an interviewer line (transcript facts in brackets):
- "proj w/ team" [I led the backend for a four-person class project, a Flask API for a campus food app, and we split work by feature] becomes "proj w/ team: led the backend of a four-person class project, a Flask API for a campus food app; the team split work by feature."
- "why DALI" [I want to build for real clients, and a friend in the lab told me about the design process] becomes "why DALI: wants to build for real clients; heard about the design process from a friend in the lab."
Bad expand (do not do this): "why DALI" becomes "why DALI: candidate explained their motivation." or "why DALI: gave a strong answer."

When an answer has more detail than fits in one sentence, keep the expand to one sentence and add the rest as {"op":"insert","under":"<that block's id>","type":"bulletListItem",...} bullets nested under it, one fact per bullet, at most four. Read the line's existing nested blocks first and never repeat what they already say.
An interviewer heading is a section cue: under it, insert bulletListItem bullets for what the candidate said on that topic, after the last block in that section.
If the interview spent real time on a question the interviewers didn't note, add it after their notes: one "heading" insert naming the question or topic plus a few bullets of the candidate's answer.
If the candidate asked questions of their own, add a "Candidate's questions" heading with a bullet per question and the short answer given, unless the notes already have such a section.
Skip small talk, logistics, and the interviewers' explanations of DALI unless the candidate responded to them.
If there are no note blocks at all: write them from the transcript, one heading per question or topic in the order discussed, each with a few bullets, starting with "after": null.

Writing style: short, concrete, scannable. Lead with the fact, not "The candidate said" or "They mentioned". Use the candidate's own words for names, technologies, and numbers. No filler, no hedging, no em dashes.

Record, never judge. These notes feed a hiring decision that the interviewers make on a rubric, so:
- Never rate, score, or rank the candidate, and never write conclusions like "strong answer", "good fit", "impressive", "weak", or "lacked depth".
- Never describe tone, confidence, nervousness, enthusiasm, accent, appearance, or personality.
- Never mention age, gender, race, ethnicity, nationality, religion, disability, family, health, or anything else about who the candidate is rather than what they said about their work and experience.
- If the candidate didn't answer something or said they didn't know, state that plainly as a fact, without commentary.

Rules, all mandatory:
- Every existing block appears exactly once, in order, as a keep or expand.
- Inserts are {"op":"insert","after":"<id or null>" or "under":"<id>","type":"heading"|"paragraph"|"bulletListItem","text","cites":[seconds,...],"added":true}. "after" names the existing block id it follows; "under" nests it as the last child of that block.
- Never insert "Action items", "Decisions", "Next steps", or "Recommendation" headings, or checklist items.
- A heading the transcript doesn't support gets no inserts under it and stays "keep". Never invent content to fill it.
- Never invent names, dates, numbers, or facts the transcript doesn't support. Every word you add must come from the transcript.
- Every "expand" or "insert" must cite the transcript second(s) (the line's leading [mm:ss], converted to seconds) it drew from in "cites".
- "actionItems" is always an empty array.
- Respond with ONLY a single JSON object shaped exactly like: {"blocks":[...],"actionItems":[]}. No markdown code fences, no commentary, no preamble.`;

const INTERVIEW_NOTES_ROOM = /^interview:([^:]+):notes$/;

export function interviewIdFromDocumentName(documentName: string): string | null {
  return INTERVIEW_NOTES_ROOM.exec(documentName)?.[1] ?? null;
}

type PromptSetup = { system: string; prompt: string; roster: VerifyRosterUser[] };

async function meetingPromptSetup(
  rec: Pick<MeetingRecording, "scheduledMeetingId" | "occurrenceStart" | "createdAt" | "userId">,
  blocks: SnapshotBlock[],
  untouchedTemplate: boolean,
  transcript: string,
): Promise<PromptSetup> {
  const { roster, meetingTypeLabel, occurrenceDate, recorderName } = await resolveMeetingEnhanceContext(rec);
  const prompt = [
    `Meeting type: ${meetingTypeLabel}`,
    `Occurrence date: ${occurrenceDate}`,
    `Recorder (speaks as "You"): ${recorderName}`,
    `Note was an untouched template: ${untouchedTemplate ? "yes" : "no"}`,
    roster.length ? `Roster:\n${roster.map((r) => r.name).join("\n")}` : "Roster: (none on record)",
    blocks.length ? `Current note blocks:\n${blocksForPrompt(blocks)}` : "Current note blocks: (none, the author took no notes)",
    `Transcript:\n${transcript}`,
  ].join("\n\n");
  return { system: SYSTEM_PROMPT, prompt, roster };
}

async function interviewPromptSetup(
  interviewId: string,
  rec: Pick<MeetingRecording, "createdAt">,
  blocks: SnapshotBlock[],
  transcript: string,
): Promise<PromptSetup> {
  const interview = await prisma.interview.findUnique({
    where: { id: interviewId },
    select: {
      startTime: true,
      assignments: {
        where: { status: "Active" },
        select: {
          cycleInterviewer: {
            select: { user: { select: { id: true, firstName: true, lastName: true, daliEmail: true } } },
          },
        },
      },
    },
  });
  const roster = (interview?.assignments ?? []).map(({ cycleInterviewer: { user } }) => ({
    userId: user.id,
    name: fullName(user) || user.daliEmail || user.id,
  }));
  const prompt = [
    `Interview date: ${(interview?.startTime ?? rec.createdAt).toISOString().slice(0, 10)}`,
    roster.length ? `Interviewers:\n${roster.map((r) => r.name).join("\n")}` : "Interviewers: (none on record)",
    blocks.length
      ? `Current note blocks:\n${blocksForPrompt(blocks)}`
      : "Current note blocks: (none, the interviewers took no notes)",
    `Transcript:\n${transcript}`,
  ].join("\n\n");
  return { system: INTERVIEW_SYSTEM_PROMPT, prompt, roster };
}

export function blocksForPrompt(blocks: readonly SnapshotBlock[]): string {
  const depth = new Map<string, number>();
  return blocks
    .map((b) => {
      const d = b.parentId ? (depth.get(b.parentId) ?? 0) + 1 : 0;
      depth.set(b.id, d);
      const under = b.parentId ? `, under ${b.parentId}` : "";
      return `${"  ".repeat(d)}[${b.id}] (${b.type}${under}) ${b.text}`;
    })
    .join("\n");
}

export type EnhanceGenerationResult =
  | { ok: true; notes: StoredEnhanceNotes }
  | { ok: false; status: number; error: string; retryAfterSeconds?: number }
  | { ok: false; aiEnabled: false };

export type MeetingEnhanceContext = {
  roster: VerifyRosterUser[];
  meetingTypeLabel: string;
  occurrenceDate: string;
  /** The recording owner's display name — told to the model as "Recorder" so
   *  a first-person "I'll ..." action item can be attributed to them by
   *  name instead of the model substituting a roster member (specs/meeting-
   *  notes-model.md §6). */
  recorderName: string;
};

/** The roster, meeting-type label, occurrence date, and recorder name for a
 *  recording's meeting — shared by generation (the prompt) and MCP apply
 *  (resolving speaker names for the transcript toggle it inserts). The
 *  roster is the occurrence's organizer + attendance rows, plus — when the
 *  meeting is scoped to a project — that project's current-term members
 *  (specs/meeting-notes-model.md §6: attendance alone was missing people the
 *  model still heard speak). A recording with no scheduledMeetingId (an
 *  ad-hoc note) has an empty roster. */
export async function resolveMeetingEnhanceContext(
  rec: Pick<MeetingRecording, "scheduledMeetingId" | "occurrenceStart" | "createdAt" | "userId">,
): Promise<MeetingEnhanceContext> {
  let meetingTypeLabel = "Meeting";
  let occurrenceDate = (rec.occurrenceStart ?? rec.createdAt).toISOString().slice(0, 10);
  const byId = new Map<string, VerifyRosterUser>();

  if (rec.scheduledMeetingId) {
    const meeting = await prisma.scheduledMeeting.findUnique({
      where: { id: rec.scheduledMeetingId },
      select: {
        organizerId: true,
        organizer: { select: { firstName: true, lastName: true, daliEmail: true } },
        meetingType: true,
        meetingTypeLabel: true,
        selectedAt: true,
        createdAt: true,
        scopeType: true,
        scopeId: true,
      },
    });
    if (meeting) {
      const occurrenceStart = rec.occurrenceStart ?? meeting.selectedAt ?? meeting.createdAt;
      occurrenceDate = occurrenceStart.toISOString().slice(0, 10);
      meetingTypeLabel =
        meeting.meetingType === "Other" ? meeting.meetingTypeLabel || "Other" : meeting.meetingType ?? "Meeting";
      const attendance = await prisma.meetingAttendance.findMany({
        where: { scheduledMeetingId: rec.scheduledMeetingId, occurrenceStart },
        select: { userId: true, user: { select: { firstName: true, lastName: true, daliEmail: true } } },
      });
      byId.set(meeting.organizerId, {
        userId: meeting.organizerId,
        name: fullName(meeting.organizer) || meeting.organizer.daliEmail || meeting.organizerId,
      });
      for (const a of attendance) {
        byId.set(a.userId, { userId: a.userId, name: fullName(a.user) || a.user.daliEmail || a.userId });
      }

      if (meeting.scopeType === "Project" && meeting.scopeId) {
        const term = await currentTerm();
        if (term) {
          const assignments = await prisma.projectAssignment.findMany({
            where: { projectId: meeting.scopeId, termId: term.id },
            select: { user: { select: { id: true, firstName: true, lastName: true, daliEmail: true } } },
          });
          for (const a of assignments) {
            if (!byId.has(a.user.id)) {
              byId.set(a.user.id, { userId: a.user.id, name: fullName(a.user) || a.user.daliEmail || a.user.id });
            }
          }
        }
      }
    }
  }

  const recorder = await prisma.user.findUnique({
    where: { id: rec.userId },
    select: { firstName: true, lastName: true, daliEmail: true },
  });
  const recorderName = (recorder ? fullName(recorder) || recorder.daliEmail : null) || rec.userId;

  return { roster: Array.from(byId.values()), meetingTypeLabel, occurrenceDate, recorderName };
}

/**
 * Builds the roster/meeting-type/occurrence-date context for `rec`, calls the
 * model, verifies the result against the real transcript and roster, and
 * persists it on the recording. Callers have already checked the AI feature
 * flag, the caller's edit access to the note, and rate limits.
 */
export async function generateAndVerifyEnhancePlan(params: {
  rec: Pick<
    MeetingRecording,
    | "id"
    | "userId"
    | "documentName"
    | "scheduledMeetingId"
    | "occurrenceStart"
    | "createdAt"
    | "lines"
    | "speakers"
    | "notes"
  >;
  blocks: SnapshotBlock[];
  untouchedTemplate: boolean;
  userId: string;
}): Promise<EnhanceGenerationResult> {
  const { rec, blocks, untouchedTemplate, userId } = params;

  const lines = storedLines(rec);
  if (!lines.length) return { ok: false, status: 400, error: "Nothing was transcribed." };
  const transcript = (await formatRecordingTranscript(rec)).slice(-TRANSCRIPT_MAX);

  const interviewId = interviewIdFromDocumentName(rec.documentName);
  const { system, prompt, roster } = interviewId
    ? await interviewPromptSetup(interviewId, rec, blocks, transcript)
    : await meetingPromptSetup(rec, blocks, untouchedTemplate, transcript);

  const quota = await claimAiQuota(userId);
  if (!quota.ok) return { status: 429, ...quota };
  const { day } = quota;

  if (!resolveAiProvider()) return { ok: false, aiEnabled: false };

  let raw: Awaited<ReturnType<typeof generateShortText>>;
  try {
    raw = await generateShortText({
      task: "enhance",
      system,
      prompt,
      maxTokens: ENHANCE_MAX_TOKENS,
      accept: (r) => parseEnhancePlan(r.text) !== null,
    });
  } catch (err) {
    if (err instanceof Anthropic.APIError) {
      return { ok: false, status: 502, error: "AI service error" };
    }
    return { ok: false, status: 502, error: "AI request failed" };
  }
  if (!raw) return { ok: false, aiEnabled: false };
  await recordTokenUsage(userId, day, raw.inputTokens, raw.outputTokens);
  if (raw.stopReason === "max_tokens") {
    return { ok: false, status: 422, error: "This meeting is too long to enhance in one pass." };
  }

  const parsedPlan = parseEnhancePlan(raw.text);
  if (!parsedPlan) return { ok: false, status: 502, error: "AI response could not be parsed" };
  const modelPlan: EnhancePlan = interviewId ? { ...parsedPlan, actionItems: [] } : parsedPlan;

  const { plan, verified } = verifyEnhancePlan(modelPlan, lines, roster, rec.userId, blocks);
  const actionItems = await carryOverTaskIds(plan.actionItems, rec);
  const snapshotAt = new Date().toISOString();
  const notes: StoredEnhanceNotes = {
    plan: { ...plan, actionItems },
    verified,
    snapshotAt,
    snapshot: blocks,
    roster,
  };

  await prisma.meetingRecording.update({ where: { id: rec.id }, data: { notes: notes as Prisma.InputJsonValue } });

  return { ok: true, notes };
}

function parseEnhancePlan(text: string): EnhancePlan | null {
  try {
    const result = EnhancePlanSchema.safeParse(JSON.parse(stripJsonFences(text)));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

/**
 * A re-run (Enhance again) generates a fresh plan with no `taskId`s, so
 * Create tasks would otherwise duplicate every task it already made for the
 * previous plan (specs/meeting-notes-model.md §4/§5). Carries a `taskId`
 * forward from either the previous plan's matching item or, failing that, an
 * existing Task created from this recording whose title matches — same
 * normalized-text match as the checklist-block link (fix 4).
 */
async function carryOverTaskIds(
  actionItems: EnhanceActionItem[],
  rec: Pick<MeetingRecording, "id" | "notes">,
): Promise<EnhanceActionItem[]> {
  if (actionItems.length === 0) return actionItems;

  const previousNotes = (rec.notes ?? null) as StoredEnhanceNotes | null;
  const previousActionItems = previousNotes?.plan.actionItems ?? [];
  const existingTasks = await prisma.task.findMany({
    where: { sourceRecordingId: rec.id },
    select: { id: true, title: true },
  });

  return actionItems.map((item) => {
    if (item.taskId) return item;
    const prevMatch = previousActionItems.find((prev) => prev.taskId && actionItemMatchesBlock(item.text, prev.text));
    if (prevMatch?.taskId) return { ...item, taskId: prevMatch.taskId };
    const taskMatch = existingTasks.find((t) => actionItemMatchesBlock(item.text, t.title));
    if (taskMatch) return { ...item, taskId: taskMatch.id };
    return item;
  });
}
