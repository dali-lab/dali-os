import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn().mockResolvedValue(undefined) }));
vi.mock("~/lib/collabAuth.server", () => ({ authorizeCollabDoc: vi.fn() }));
vi.mock("~/lib/transcription/chunks.server", () => ({ deletePrefix: vi.fn() }));
vi.mock("~/lib/transcription/provider", () => ({ getTranscriptionProvider: vi.fn() }));

import { logAuditEvent } from "~/lib/audit";
import { prisma, Prisma } from "~/lib/db.server";
import { MAX_EMIT_MANY, emit, emitMany } from "~/lib/events/emit.server";
import { authorizeCollabDoc } from "~/lib/collabAuth.server";
import { deletePrefix } from "~/lib/transcription/chunks.server";
import { getTranscriptionProvider } from "~/lib/transcription/provider";
import {
  MAX_ACTIVE_RECORDINGS,
  RETRY_PENDING_MARKER,
  activeRecordingFor,
  applyResult,
  canReadRecording,
  deleteRecordings,
  purgeExpiredRecordings,
  canRecordInto,
  claimRecording,
  createRecording,
  finalizeEmpty,
  finishRecording,
  formatRecordingTranscript,
  latestRecordingFor,
  ownRecording,
  parseSpeakerMap,
  recordChunk,
  recordingDeepLink,
  requestStop,
  resolveSpeakerNames,
  resumeRecording,
  setSpeakers,
  startProcessing,
} from "~/calendar/lib/meeting-recording.server";

const rec = (over: Record<string, unknown> = {}) =>
  ({
    id: "r1",
    documentName: "doc:p1:body",
    userId: "u1",
    status: "Recording",
    stopRequested: false,
    scheduledMeetingId: null,
    occurrenceStart: null,
    channels: ["mic"],
    segmentStarts: [0],
    chunkIndex: {},
    lastChunkAt: null,
    words: {},
    lines: [{ at: 1, text: "hi", source: "you" }],
    speakers: {},
    recordedSeconds: 0,
    error: null,
    insertedAt: null,
    finalizedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...over,
  }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.$transaction).mockImplementation((async (fn: (tx: unknown) => unknown) => fn(prisma)) as never);
  vi.mocked(prisma.meetingRecording.update).mockResolvedValue({ stopRequested: false } as never);
  vi.mocked(prisma.meetingRecording.findMany).mockResolvedValue([]);
  vi.mocked(prisma.meetingRecording.count).mockResolvedValue(0);
  vi.mocked(prisma.meetingRecording.deleteMany).mockResolvedValue({ count: 0 } as never);
  vi.mocked(prisma.meetingRecording.create).mockResolvedValue(rec());
  vi.mocked(deletePrefix).mockResolvedValue(undefined);
});

describe("recordingDeepLink", () => {
  it("points the desktop app at the recording", () => {
    expect(recordingDeepLink("abc123")).toBe("dalios://record?id=abc123");
  });
});

describe("canRecordInto", () => {
  it("allows a room the user can write to", async () => {
    vi.mocked(authorizeCollabDoc).mockResolvedValue({ allowed: true, readOnly: false });
    expect(await canRecordInto("u1", "interview:i1:notes")).toBe(true);
  });

  it("refuses a read-only viewer", async () => {
    vi.mocked(authorizeCollabDoc).mockResolvedValue({ allowed: true, readOnly: true });
    expect(await canRecordInto("u1", "doc:p1:body")).toBe(false);
  });

  it("never records into a presence room", async () => {
    expect(await canRecordInto("u1", "presence:p1")).toBe(false);
    expect(authorizeCollabDoc).not.toHaveBeenCalled();
  });
});

describe("canReadRecording", () => {
  it("is the owner", async () => {
    expect(await canReadRecording(rec({ userId: "u1" }), "u1")).toBe("owner");
    expect(authorizeCollabDoc).not.toHaveBeenCalled();
  });

  it("is a viewer when they can see the note", async () => {
    vi.mocked(authorizeCollabDoc).mockResolvedValue({ allowed: true, readOnly: true });
    expect(await canReadRecording(rec({ userId: "u2" }), "u1")).toBe("viewer");
  });

  it("is neither when the note is closed to them", async () => {
    vi.mocked(authorizeCollabDoc).mockResolvedValue({ allowed: false, readOnly: false });
    expect(await canReadRecording(rec({ userId: "u2" }), "u1")).toBeNull();
  });
});

describe("activeRecordingFor / latestRecordingFor", () => {
  it("activeRecordingFor only looks at the live statuses", async () => {
    vi.mocked(prisma.meetingRecording.findFirst).mockResolvedValueOnce(null);
    await activeRecordingFor("doc:p1:body");
    expect(prisma.meetingRecording.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { documentName: "doc:p1:body", status: { in: ["Pending", "Recording", "Stopped", "Processing"] } },
      }),
    );
  });

  it("latestRecordingFor looks at every status, newest first", async () => {
    vi.mocked(prisma.meetingRecording.findFirst).mockResolvedValueOnce(null);
    await latestRecordingFor("doc:p1:body");
    expect(prisma.meetingRecording.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { documentName: "doc:p1:body" },
        orderBy: { createdAt: "desc" },
      }),
    );
  });

  it("latestRecordingFor finds a Done row activeRecordingFor would miss", async () => {
    vi.mocked(prisma.meetingRecording.findFirst).mockResolvedValueOnce({
      id: "done1",
      userId: "u2",
      status: "Done",
      createdAt: new Date("2026-10-10T12:00:00Z"),
    } as never);
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ firstName: "Ada", lastName: "L", daliEmail: null } as never);

    expect(await latestRecordingFor("doc:p1:body")).toEqual(
      expect.objectContaining({ id: "done1", userId: "u2", status: "Done", ownerName: "Ada L" }),
    );
  });

  it("returns null when the document has never had a recording", async () => {
    vi.mocked(prisma.meetingRecording.findFirst).mockResolvedValueOnce(null);
    expect(await latestRecordingFor("doc:p1:body")).toBeNull();
  });
});

describe("resolveSpeakerNames", () => {
  it("resolves a cuid-shaped value to the user's name", async () => {
    const userId = "c" + "x".repeat(24);
    vi.mocked(prisma.user.findMany).mockResolvedValue([{ id: userId, firstName: "Alex", lastName: "Kim" }] as never);
    expect(await resolveSpeakerNames({ "mic:1": userId })).toEqual({ "mic:1": "Alex Kim" });
  });

  it("passes free text through unchanged", async () => {
    expect(await resolveSpeakerNames({ "mic:1": "A guest" })).toEqual({ "mic:1": "A guest" });
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it("falls back to the raw id when the user no longer exists", async () => {
    const userId = "c" + "y".repeat(24);
    vi.mocked(prisma.user.findMany).mockResolvedValue([]);
    expect(await resolveSpeakerNames({ "mic:1": userId })).toEqual({ "mic:1": userId });
  });

  it("returns an empty map for no assignments", async () => {
    expect(await resolveSpeakerNames({})).toEqual({});
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });
});

describe("ownRecording", () => {
  it("hides someone else's recording", async () => {
    vi.mocked(prisma.meetingRecording.findUnique).mockResolvedValue(rec({ userId: "u2" }));
    expect(await ownRecording("r1", "u1")).toBeNull();
  });
});

describe("createRecording", () => {
  it("sweeps a user's stale, never-finalized rows and their S3 prefixes", async () => {
    vi.mocked(prisma.meetingRecording.findMany).mockResolvedValue([
      { id: "old1", userId: "u1", scheduledMeetingId: null },
      { id: "old2", userId: "u1", scheduledMeetingId: "m9" },
    ] as never);

    await createRecording("u1", "doc:p1:body");

    expect(prisma.meetingRecording.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ userId: "u1", finalizedAt: null }) }),
    );
    expect(deletePrefix).toHaveBeenCalledWith("old1");
    expect(deletePrefix).toHaveBeenCalledWith("old2");
    expect(prisma.meetingRecording.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ["old1", "old2"] } },
    });
    expect(emitMany).toHaveBeenCalledExactlyOnceWith(prisma, [
      {
        type: "meeting_recording.expired",
        entityId: "old1",
        actor: { kind: "system" },
        data: { ownerId: "u1", scheduledMeetingId: null, reason: "stale" },
        request: undefined,
      },
      expect.objectContaining({ entityId: "old2", data: { ownerId: "u1", scheduledMeetingId: "m9", reason: "stale" } }),
    ]);
    expect(logAuditEvent).toHaveBeenCalledExactlyOnceWith({
      action: "recording.system_removal",
      metadata: { reason: "stale", count: 2 },
    });
  });

  it("reports the note's live recording instead of starting a second one", async () => {
    vi.mocked(prisma.meetingRecording.findFirst).mockResolvedValueOnce({
      id: "live1",
      userId: "u2",
      status: "Recording",
      createdAt: new Date("2026-10-10T12:00:00Z"),
    } as never);
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ firstName: "Ada", lastName: "L", daliEmail: null } as never);

    const result = await createRecording("u1", "doc:p1:body");

    expect(result).toEqual({
      busy: expect.objectContaining({ id: "live1", userId: "u2", ownerName: "Ada L", status: "Recording" }),
    });
    expect(prisma.meetingRecording.create).not.toHaveBeenCalled();
  });

  it("seeds segment 0 and carries the meeting link", async () => {
    const start = new Date("2026-10-09T15:00:00Z");
    await createRecording("u1", "doc:p1:body", { scheduledMeetingId: "m1", occurrenceStart: start });

    expect(prisma.meetingRecording.create).toHaveBeenCalledWith({
      data: {
        userId: "u1",
        documentName: "doc:p1:body",
        segmentStarts: [0],
        scheduledMeetingId: "m1",
        occurrenceStart: start,
      },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "meeting_recording.started",
      entityId: "r1",
      actor: { kind: "member", userId: "u1" },
      data: { scheduledMeetingId: "m1" },
      auditMetadata: { documentName: "doc:p1:body" },
      request: undefined,
    });
  });

  it("emits nothing when the insert throws or the note is already being recorded", async () => {
    vi.mocked(prisma.meetingRecording.create).mockRejectedValueOnce(new Error("down"));
    await expect(createRecording("u1", "doc:p1:body")).rejects.toThrow("down");
    expect(emit).not.toHaveBeenCalled();
  });

  it("refuses at the lab-wide active-recording cap", async () => {
    vi.mocked(prisma.meetingRecording.count).mockResolvedValue(MAX_ACTIVE_RECORDINGS);
    expect(await createRecording("u1", "doc:p1:body")).toBeNull();
    expect(prisma.meetingRecording.create).not.toHaveBeenCalled();
  });
});

describe("claimRecording", () => {
  it("claims a Pending recording and flips it to Recording", async () => {
    const result = await claimRecording(rec({ status: "Pending", segmentStarts: [0] }));
    expect(result).toEqual({ ok: true, offset: 0, segment: 0 });
    expect(prisma.meetingRecording.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: "Recording", sessionStartedAt: expect.any(Date) } }),
    );
  });

  it("stamps the session start at the moment of the claim", async () => {
    vi.useFakeTimers({ now: new Date("2026-10-26T15:00:00Z") });
    try {
      await claimRecording(rec({ status: "Pending" }));
    } finally {
      vi.useRealTimers();
    }
    const { data } = vi.mocked(prisma.meetingRecording.update).mock.calls[0][0] as unknown as {
      data: { sessionStartedAt: Date };
    };
    expect(data.sessionStartedAt).toEqual(new Date("2026-10-26T15:00:00Z"));
  });

  it("re-claims a Recording session without changing status", async () => {
    const result = await claimRecording(rec({ status: "Recording", segmentStarts: [0, 42] }));
    expect(result).toEqual({ ok: true, offset: 42, segment: 1 });
    expect(prisma.meetingRecording.update).not.toHaveBeenCalled();
  });

  it("refuses once the recording isn't live anymore", async () => {
    expect(await claimRecording(rec({ status: "Stopped" }))).toEqual({ ok: false });
  });
});

describe("recordChunk", () => {
  function lockedRow(row: {
    channels?: string[];
    voicedChannels?: string[] | null;
    chunkIndex?: Record<string, number[]>;
    status?: string;
  }) {
    vi.mocked(prisma.$transaction).mockImplementation(((fn: (tx: typeof prisma) => unknown) =>
      fn(prisma)) as never);
    vi.mocked(prisma.$queryRaw).mockResolvedValue([
      {
        channels: row.channels ?? ["mic"],
        voicedChannels: row.voicedChannels === undefined ? [] : row.voicedChannels,
        chunkIndex: row.chunkIndex ?? null,
        status: row.status ?? "Recording",
      },
    ] as never);
  }

  const voicedWritten = () =>
    (vi.mocked(prisma.meetingRecording.update).mock.calls[0][0] as unknown as { data: { voicedChannels: string[] } }).data
      .voicedChannels;

  it("marks a channel voiced on its first chunk with sound", async () => {
    lockedRow({ channels: ["mic"], voicedChannels: ["mic"] });
    await recordChunk(rec(), "call", 0, 0, true);
    expect(voicedWritten()).toEqual(["mic", "call"]);
  });

  it("does not mark a channel voiced from a silent chunk", async () => {
    lockedRow({ channels: ["mic"], voicedChannels: ["mic"] });
    await recordChunk(rec(), "call", 0, 0, false);
    expect(voicedWritten()).toEqual(["mic"]);
  });

  it("keeps a voiced channel voiced when a later chunk is silent", async () => {
    lockedRow({ channels: ["mic", "call"], voicedChannels: ["mic", "call"] });
    await recordChunk(rec(), "call", 0, 9, false);
    expect(voicedWritten()).toEqual(["mic", "call"]);
  });

  it("does not repeat a channel already voiced", async () => {
    lockedRow({ voicedChannels: ["mic"] });
    await recordChunk(rec(), "mic", 0, 4, true);
    expect(voicedWritten()).toEqual(["mic"]);
  });

  it("treats a null voicedChannels as empty", async () => {
    lockedRow({ voicedChannels: null });
    await recordChunk(rec(), "mic", 0, 0, true);
    expect(voicedWritten()).toEqual(["mic"]);
  });

  it("adds the channel, bumps the high-water seq, and starts a Pending row", async () => {
    lockedRow({ status: "Pending", channels: [], chunkIndex: { mic: [2] } });
    vi.mocked(prisma.meetingRecording.update).mockResolvedValue({ stopRequested: true } as never);

    const result = await recordChunk(rec({ status: "Pending", channels: [] }), "mic", 0, 5, true);

    expect(result).toEqual({ stopRequested: true });
    expect(prisma.meetingRecording.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          channels: ["mic"],
          chunkIndex: { mic: [5] },
          status: "Recording",
          sessionStartedAt: expect.any(Date),
        }),
      }),
    );
  });

  it("leaves the session start alone on a chunk into a session already Recording", async () => {
    lockedRow({ status: "Recording" });
    await recordChunk(rec(), "mic", 0, 6, true);
    const { data } = vi.mocked(prisma.meetingRecording.update).mock.calls[0][0] as unknown as {
      data: Record<string, unknown>;
    };
    expect(data).not.toHaveProperty("sessionStartedAt");
    expect(data).not.toHaveProperty("status");
  });

  it("never lowers the high-water seq on an out-of-order retry", async () => {
    lockedRow({ chunkIndex: { mic: [10] } });
    await recordChunk(rec(), "mic", 0, 3, true);
    expect(prisma.meetingRecording.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ chunkIndex: { mic: [10] } }) }),
    );
  });

  it("merges from the locked row, not the caller's copy, so a simultaneous mic chunk survives", async () => {
    // The caller read the row before the mic chunk on another machine wrote
    // to it; the locked read sees that write and the call chunk adds to it.
    lockedRow({ channels: ["mic"], chunkIndex: { mic: [1] } });
    await recordChunk(rec({ channels: [], chunkIndex: {} }), "call", 0, 1, true);
    expect(prisma.$queryRaw).toHaveBeenCalled();
    expect(prisma.meetingRecording.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ channels: ["mic", "call"], chunkIndex: { mic: [1], call: [1] } }),
      }),
    );
  });

  const chunkIndexWritten = () =>
    (vi.mocked(prisma.meetingRecording.update).mock.calls[0][0] as unknown as {
      data: { chunkIndex: Record<string, number[]> };
    }).data.chunkIndex;

  it("marks a skipped segment rather than leaving a hole Prisma rejects", async () => {
    lockedRow({ chunkIndex: { mic: [45] } });
    await recordChunk(rec(), "mic", 2, 0, true);
    expect(chunkIndexWritten()).toEqual({ mic: [45, -1, 0] });
  });

  it("marks earlier segments for a channel that first appears after a Continue", async () => {
    lockedRow({ chunkIndex: { mic: [45, 10] } });
    await recordChunk(rec(), "call", 1, 3, true);
    expect(chunkIndexWritten()).toEqual({ mic: [45, 10], call: [-1, 3] });
  });

  it("raises a segment previously marked as skipped", async () => {
    lockedRow({ chunkIndex: { mic: [45, -1, 0] } });
    await recordChunk(rec(), "mic", 1, 0, true);
    expect(chunkIndexWritten()).toEqual({ mic: [45, 0, 0] });
  });

  it("tells the client to stop when the row is gone", async () => {
    vi.mocked(prisma.$transaction).mockImplementation(((fn: (tx: typeof prisma) => unknown) =>
      fn(prisma)) as never);
    vi.mocked(prisma.$queryRaw).mockResolvedValue([] as never);
    expect(await recordChunk(rec(), "mic", 0, 0, true)).toEqual({ stopRequested: true });
    expect(prisma.meetingRecording.update).not.toHaveBeenCalled();
  });
});

const by = { actorId: "u1", final: true, byOwner: true };

describe("requestStop", () => {
  it("ends a recording the client never claimed", async () => {
    await requestStop(rec({ status: "Pending" }), by);
    expect(prisma.meetingRecording.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: "Stopped", stopRequested: true } }),
    );
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "meeting_recording.stopped",
      entityId: "r1",
      actor: { kind: "member", userId: "u1" },
      data: { final: true, byOwner: true },
      request: undefined,
    });
  });

  it("emits nothing when the stop write throws", async () => {
    vi.mocked(prisma.meetingRecording.update).mockRejectedValueOnce(new Error("down"));
    await expect(requestStop(rec(), by)).rejects.toThrow("down");
    expect(emit).not.toHaveBeenCalled();
  });

  it("only flags a live recording, so the client flushes before it stops", async () => {
    await requestStop(rec(), by);
    expect(prisma.meetingRecording.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { stopRequested: true } }),
    );
  });
});

describe("resumeRecording", () => {
  it("re-arms a stopped, not-yet-finalized recording", async () => {
    expect(await resumeRecording(rec({ status: "Stopped", finalizedAt: null, recordedSeconds: 90 }))).toBe(
      true,
    );
    expect(prisma.meetingRecording.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { segmentStarts: { push: 90 }, status: "Pending", stopRequested: false, error: null },
      }),
    );
  });

  it("refuses a finalized (zero-chunk) stop", async () => {
    expect(await resumeRecording(rec({ status: "Stopped", finalizedAt: new Date() }))).toBe(false);
    expect(prisma.meetingRecording.update).not.toHaveBeenCalled();
  });

  it("refuses once processing has started", async () => {
    expect(await resumeRecording(rec({ status: "Processing" }))).toBe(false);
  });
});

describe("finishRecording", () => {
  it("records why the client failed", async () => {
    await finishRecording(rec(), "Mic blocked", 12);
    expect(prisma.meetingRecording.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { status: "Failed", error: "Mic blocked", recordedSeconds: { increment: 12 } },
      }),
    );
  });

  it("adds the session's length so Continue picks up after it", async () => {
    await finishRecording(rec(), null, 61.5);
    expect(prisma.meetingRecording.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: "Stopped", recordedSeconds: { increment: 61.5 } } }),
    );
  });
});

describe("parseSpeakerMap", () => {
  it("accepts well-formed keys and values", () => {
    expect(parseSpeakerMap({ "mic:1": "Alex", "call:2": "u2" })).toEqual({ "mic:1": "Alex", "call:2": "u2" });
  });

  it("rejects a malformed key", () => {
    expect(parseSpeakerMap({ "mic1": "Alex" })).toBeNull();
  });

  it("rejects an empty or too-long value", () => {
    expect(parseSpeakerMap({ "mic:1": "" })).toBeNull();
    expect(parseSpeakerMap({ "mic:1": "x".repeat(81) })).toBeNull();
  });

  it("rejects a non-object", () => {
    expect(parseSpeakerMap(["mic:1"])).toBeNull();
    expect(parseSpeakerMap(null)).toBeNull();
  });
});

describe("setSpeakers", () => {
  it("merges into the existing map rather than replacing it", async () => {
    await setSpeakers(rec({ speakers: { "mic:1": "Alex" } }), { "call:1": "u2" });
    expect(prisma.meetingRecording.update).toHaveBeenCalledWith({
      where: { id: "r1" },
      data: { speakers: { "mic:1": "Alex", "call:1": "u2" } },
    });
  });
});

describe("startProcessing / finalizeEmpty", () => {
  beforeEach(() => {
    // The claim succeeds and the fresh read returns a row with one mic chunk
    // pair; tests that need a different row override findUnique.
    vi.mocked(prisma.meetingRecording.updateMany).mockResolvedValue({ count: 1 });
    vi.mocked(prisma.meetingRecording.findUnique).mockResolvedValue(
      rec({ channels: ["mic"], segmentStarts: [0], chunkIndex: { mic: [1] } }),
    );
  });

  it("claims the row atomically and dispatches from a fresh read", async () => {
    const process = vi.fn().mockResolvedValue(undefined);
    vi.mocked(getTranscriptionProvider).mockReturnValue({ process });

    expect(await startProcessing(rec())).toEqual({ status: "dispatched" });

    expect(prisma.meetingRecording.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: "r1", status: { notIn: ["Processing", "Done"] }, finalizedAt: null }),
        data: { status: "Processing" },
      }),
    );
    expect(process).toHaveBeenCalledWith(
      expect.objectContaining({
        recordingId: "r1",
        channels: [{ channel: "mic", segments: [{ segment: 0, startSeconds: 0, seqCount: 2 }] }],
      }),
    );
  });

  describe("silent channels", () => {
    const twoChannels = (voicedChannels: string[] | null) =>
      rec({
        channels: ["mic", "call"],
        voicedChannels,
        segmentStarts: [0],
        chunkIndex: { mic: [1], call: [1] },
      });
    const dispatched = async (row: unknown) => {
      const process = vi.fn().mockResolvedValue(undefined);
      vi.mocked(getTranscriptionProvider).mockReturnValue({ process });
      vi.mocked(prisma.meetingRecording.findUnique).mockResolvedValue(row as never);
      await startProcessing(rec());
      return (process.mock.calls[0][0] as { channels: Array<{ channel: string }> }).channels.map((c) => c.channel);
    };

    it("leaves out a channel that never had sound", async () => {
      expect(await dispatched(twoChannels(["mic"]))).toEqual(["mic"]);
    });

    it("sends every voiced channel", async () => {
      expect(await dispatched(twoChannels(["call", "mic"]))).toEqual(["mic", "call"]);
    });

    it("sends every channel when none was marked voiced (rows from before the check)", async () => {
      expect(await dispatched(twoChannels([]))).toEqual(["mic", "call"]);
    });

    it("sends every channel when voicedChannels is null", async () => {
      expect(await dispatched(twoChannels(null))).toEqual(["mic", "call"]);
    });
  });

  it("dispatches nothing when another request already claimed the row", async () => {
    const process = vi.fn().mockResolvedValue(undefined);
    vi.mocked(getTranscriptionProvider).mockReturnValue({ process });
    vi.mocked(prisma.meetingRecording.updateMany).mockResolvedValue({ count: 0 });

    expect(await startProcessing(rec())).toEqual({ status: "not-claimed" });

    expect(process).not.toHaveBeenCalled();
  });

  it("fails immediately when no provider is configured", async () => {
    vi.mocked(getTranscriptionProvider).mockReturnValue(null);
    expect(await startProcessing(rec())).toEqual({ status: "failed", error: "Transcription is not configured." });
    expect(prisma.meetingRecording.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "Failed", error: "Transcription is not configured." }),
      }),
    );
    expect(deletePrefix).toHaveBeenCalledWith("r1");
  });

  it("fails when dispatch throws", async () => {
    vi.mocked(getTranscriptionProvider).mockReturnValue({
      process: vi.fn().mockRejectedValue(new Error("network down")),
    });
    expect(await startProcessing(rec())).toEqual({ status: "failed", error: "network down" });
    expect(prisma.meetingRecording.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "Failed", error: "network down" }) }),
    );
    // Dispatch failures are transient: the audio stays so Try again can re-dispatch.
    expect(deletePrefix).not.toHaveBeenCalled();
    expect(prisma.meetingRecording.update).not.toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ finalizedAt: expect.any(Date) }) }),
    );
  });

  it("finalizeEmpty closes a zero-chunk stop as not resumable", async () => {
    await finalizeEmpty(rec());
    expect(prisma.meetingRecording.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "Stopped" }) }),
    );
    expect(deletePrefix).toHaveBeenCalledWith("r1");
  });
});

describe("applyResult", () => {
  it("keeps the audio when the job reports an error", async () => {
    await applyResult(rec({ status: "Processing" }), { channels: {}, error: "boom" });
    expect(prisma.meetingRecording.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "Failed", finalizedAt: expect.any(Date) }) }),
    );
    expect(deletePrefix).not.toHaveBeenCalled();
  });

  const success = {
    channels: {
      mic: {
        words: [
          { s: 0, e: 0.3, w: "hi" },
          { s: 0.4, e: 0.6, w: "there" },
        ],
        segments: [{ s: 0, e: 1, speaker: 1 }],
      },
    },
    error: null,
  };

  it("builds words and lines and marks the row Done", async () => {
    await applyResult(rec({ status: "Processing" }), success);
    expect(prisma.meetingRecording.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "Done", error: null, finalizedAt: expect.any(Date) }),
      }),
    );
    expect(deletePrefix).not.toHaveBeenCalled();
  });

  it("clears progress on Done", async () => {
    await applyResult(rec({ status: "Processing" }), success);
    expect(prisma.meetingRecording.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ progress: Prisma.DbNull }) }),
    );
  });

  it("clears progress on Failed", async () => {
    await applyResult(rec({ status: "Processing" }), { channels: {}, error: "ASR crashed" });
    expect(prisma.meetingRecording.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ progress: Prisma.DbNull }) }),
    );
  });

  it("is idempotent once Done", async () => {
    await applyResult(rec({ status: "Done" }), success);
    expect(prisma.meetingRecording.update).not.toHaveBeenCalled();
    expect(deletePrefix).not.toHaveBeenCalled();
  });

  it("sets Failed on an error callback", async () => {
    await applyResult(rec({ status: "Processing" }), { channels: {}, error: "ASR crashed" });
    expect(prisma.meetingRecording.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "Failed", error: "ASR crashed" }) }),
    );
  });

  it("a late success after the finalizer marked it Failed still sets Done", async () => {
    await applyResult(rec({ status: "Failed", error: RETRY_PENDING_MARKER }), success);
    expect(prisma.meetingRecording.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "Done" }) }),
    );
  });

  it("drops a mic echo of the call channel when both channels are present", async () => {
    const twoChannel = {
      channels: {
        mic: {
          words: [
            { s: 0, e: 0.3, w: "we" },
            { s: 0.35, e: 0.6, w: "should" },
            { s: 0.65, e: 0.9, w: "ship" },
            { s: 0.95, e: 1.1, w: "this" },
            { s: 1.15, e: 1.4, w: "friday" },
          ],
          segments: [],
        },
        call: {
          words: [
            { s: 0.8, e: 1.1, w: "we" },
            { s: 1.15, e: 1.4, w: "should" },
            { s: 1.45, e: 1.7, w: "ship" },
            { s: 1.75, e: 1.9, w: "this" },
            { s: 1.95, e: 2.2, w: "friday" },
          ],
          segments: [],
        },
      },
      error: null,
    };

    await applyResult(rec({ status: "Processing", channels: ["mic", "call"] }), twoChannel);

    const data = (prisma.meetingRecording.update as unknown as ReturnType<typeof vi.fn>).mock
      .calls[0]![0].data;
    expect(data.lines).toHaveLength(1);
    expect(data.lines[0]).toMatchObject({ channel: "call", text: "we should ship this friday" });
  });

  it("does not dedupe when the recording only ever had one channel", async () => {
    const micOnlyEcho = {
      channels: {
        mic: {
          words: [
            { s: 0, e: 0.3, w: "we" },
            { s: 0.35, e: 0.6, w: "should" },
            { s: 0.65, e: 0.9, w: "ship" },
          ],
          segments: [],
        },
      },
      error: null,
    };
    await applyResult(rec({ status: "Processing", channels: ["mic"] }), micOnlyEcho);
    const data = (prisma.meetingRecording.update as unknown as ReturnType<typeof vi.fn>).mock
      .calls[0]![0].data;
    expect(data.lines).toHaveLength(1);
  });
});

describe("formatRecordingTranscript", () => {
  it("labels an unrenamed single mic speaker as You", async () => {
    const text = await formatRecordingTranscript(
      rec({
        lines: [{ at: 1, end: 2, text: "hi", channel: "mic", speaker: "mic:1" }],
        speakers: {},
      }),
    );
    expect(text).toBe("[00:01] You: hi");
  });

  it("resolves a renamed speaker through a user lookup", async () => {
    const userId = "c" + "x".repeat(24); // cuid-shaped, matches the userId heuristic
    vi.mocked(prisma.user.findMany).mockResolvedValue([
      { id: userId, firstName: "Alex", lastName: "Kim" },
    ] as never);
    const text = await formatRecordingTranscript(
      rec({
        lines: [{ at: 1, end: 2, text: "hi", channel: "call", speaker: "call:1" }],
        speakers: { "call:1": userId },
      }),
    );
    expect(text).toBe("[00:01] Alex Kim: hi");
  });

  it("falls back to Speaker N for a second diarized voice on a channel", async () => {
    const text = await formatRecordingTranscript(
      rec({
        lines: [
          { at: 1, end: 2, text: "hi", channel: "mic", speaker: "mic:1" },
          { at: 3, end: 4, text: "yo", channel: "mic", speaker: "mic:2" },
        ],
        speakers: {},
      }),
    );
    expect(text).toBe("[00:01] Speaker 1: hi\n[00:03] Speaker 2: yo");
  });
});

describe("recording events", () => {
  it("emits discarded for each row with the actor and reason, audit metadata when the row is known", async () => {
    const request = new Request("http://x/");
    await deleteRecordings(
      [{ id: "r1", userId: "u1", scheduledMeetingId: null, documentName: "doc:p1:body", status: "Stopped" }],
      { kind: "member", userId: "core1" },
      { reason: "user", request },
    );
    expect(emitMany).toHaveBeenCalledExactlyOnceWith(prisma, [
      {
        type: "meeting_recording.discarded",
        entityId: "r1",
        actor: { kind: "member", userId: "core1" },
        data: { ownerId: "u1", scheduledMeetingId: null, reason: "user" },
        auditMetadata: { documentName: "doc:p1:body", status: "Stopped" },
        request,
      },
    ]);
  });

  it("keeps a user discard audited per recording and writes no summary row", async () => {
    await deleteRecordings([{ id: "r1", userId: "u1", scheduledMeetingId: null }], { kind: "member", userId: "u1" }, { reason: "user" });
    expect(logAuditEvent).not.toHaveBeenCalled();
  });

  it("emits the unaudited expired event for system reasons and one summary row per call", async () => {
    const rows = [
      { id: "r1", userId: "u1", scheduledMeetingId: null, documentName: "doc:p1:body", status: "Pending" },
      { id: "r2", userId: "u2", scheduledMeetingId: "m1" },
    ];
    await deleteRecordings(rows, { kind: "system" }, { reason: "unclaimed" });
    const events = vi.mocked(emitMany).mock.calls[0]![1] as Array<Record<string, unknown>>;
    expect(events.map((e) => e.type)).toEqual(["meeting_recording.expired", "meeting_recording.expired"]);
    expect(events[0]).not.toHaveProperty("auditMetadata");
    expect(logAuditEvent).toHaveBeenCalledExactlyOnceWith({
      action: "recording.system_removal",
      metadata: { reason: "unclaimed", count: 2 },
    });
  });

  it("does nothing for an empty list", async () => {
    await deleteRecordings([], { kind: "system" }, { reason: "stale" });
    expect(logAuditEvent).not.toHaveBeenCalled();
    expect(prisma.meetingRecording.deleteMany).not.toHaveBeenCalled();
    expect(emitMany).not.toHaveBeenCalled();
  });

  it("emits nothing when the delete throws", async () => {
    vi.mocked(prisma.meetingRecording.deleteMany).mockRejectedValueOnce(new Error("down"));
    await expect(deleteRecordings([{ id: "r1", userId: "u1", scheduledMeetingId: null }], { kind: "system" }, { reason: "stale" })).rejects.toThrow("down");
    expect(emitMany).not.toHaveBeenCalled();
  });

  it("purges finalized recordings past the cutoff as the system, in batches, with one summary audit row for the run", async () => {
    const cutoff = new Date("2025-12-04T00:00:00Z");
    vi.mocked(prisma.meetingRecording.findMany)
      .mockResolvedValueOnce([{ id: "r1", userId: "u1", scheduledMeetingId: null }] as never)
      .mockResolvedValueOnce([]);
    expect(await purgeExpiredRecordings(cutoff)).toEqual({ count: 1, capped: false });
    expect(prisma.meetingRecording.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { finalizedAt: { not: null, lt: cutoff } } }),
    );
    expect(emitMany).toHaveBeenCalledExactlyOnceWith(prisma, [
      expect.objectContaining({
        type: "meeting_recording.expired",
        actor: { kind: "system" },
        data: { ownerId: "u1", scheduledMeetingId: null, reason: "retention" },
      }),
    ]);
    expect(logAuditEvent).toHaveBeenCalledExactlyOnceWith({
      action: "recording.system_removal",
      metadata: { reason: "retention", count: 1 },
    });
  });

  it("reports capped only when every batch came back full", async () => {
    const full = (n: number) =>
      Array.from({ length: MAX_EMIT_MANY }, (_, i) => ({ id: `r${n}-${i}`, userId: "u1", scheduledMeetingId: null }));
    vi.mocked(prisma.meetingRecording.findMany).mockReset().mockImplementation((async () => full(0)) as never);
    expect(await purgeExpiredRecordings(new Date())).toEqual({ count: 20 * MAX_EMIT_MANY, capped: true });

    vi.mocked(prisma.meetingRecording.findMany).mockReset().mockResolvedValueOnce(full(1) as never).mockResolvedValueOnce([]);
    expect(await purgeExpiredRecordings(new Date())).toEqual({ count: MAX_EMIT_MANY, capped: false });
  });

  it("writes no summary row when nothing was due for retention", async () => {
    vi.mocked(prisma.meetingRecording.findMany).mockResolvedValue([]);
    expect(await purgeExpiredRecordings(new Date())).toEqual({ count: 0, capped: false });
    expect(logAuditEvent).not.toHaveBeenCalled();
  });

  it("emits transcribed once a result is applied, and failed when it carries an error", async () => {
    await applyResult(rec({ status: "Processing", channels: ["mic"] }), {
      channels: { mic: { words: [], segments: [] } },
      error: null,
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, { type: "meeting_recording.transcribed", entityId: "r1", actor: { kind: "system" }, data: {} });
    vi.mocked(emit).mockClear();
    await applyResult(rec({ status: "Processing" }), { channels: {}, error: "boom" });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, { type: "meeting_recording.failed", entityId: "r1", actor: { kind: "system" }, data: {} });
  });

  it("emits nothing for a callback on a recording that is already Done", async () => {
    await applyResult(rec({ status: "Done" }), { channels: {}, error: "late" });
    expect(emit).not.toHaveBeenCalled();
  });
});
