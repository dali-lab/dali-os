import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/calendar/lib/meeting-recording.server", () => ({
  RETRY_PENDING_MARKER: "__retry_pending__",
  applyResult: vi.fn(),
  deleteRecordings: vi.fn(),
  finalizeEmpty: vi.fn(),
  retryStuckProcessing: vi.fn(),
  startProcessing: vi.fn(),
}));
vi.mock("~/lib/transcription/chunks.server", () => ({ deletePrefix: vi.fn() }));

import { prisma } from "~/lib/db.server";
import {
  applyResult,
  deleteRecordings,
  finalizeEmpty,
  retryStuckProcessing,
  startProcessing,
} from "~/calendar/lib/meeting-recording.server";
import { deletePrefix } from "~/lib/transcription/chunks.server";
import { runRecordingFinalizer } from "~/jobs/recording-finalizer.server";

const mockPrisma = prisma as unknown as {
  meetingRecording: Record<string, ReturnType<typeof vi.fn>>;
};

const NOW = new Date("2026-10-09T12:00:00Z");

beforeEach(() => {
  vi.clearAllMocks();
  mockPrisma.meetingRecording.findMany.mockResolvedValue([]);
  mockPrisma.meetingRecording.update.mockResolvedValue({});
  mockPrisma.meetingRecording.delete.mockResolvedValue({});
  mockPrisma.meetingRecording.updateMany.mockResolvedValue({ count: 1 });
  vi.mocked(startProcessing).mockResolvedValue({ status: "dispatched" });
  vi.mocked(retryStuckProcessing).mockResolvedValue({ status: "dispatched" });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("recording-finalizer", () => {
  it("(a) starts processing an abandoned row that has chunks", async () => {
    const rec = { id: "r1", status: "Recording", channels: ["mic"] };
    mockPrisma.meetingRecording.findMany
      .mockResolvedValueOnce([rec]) // abandoned
      .mockResolvedValueOnce([]) // stuck
      .mockResolvedValueOnce([]); // unclaimed

    const result = await runRecordingFinalizer({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(startProcessing).toHaveBeenCalledWith(rec);
    expect(finalizeEmpty).not.toHaveBeenCalled();
    expect(result.note).toContain("abandoned=1");
  });

  it("(a) finalizes an abandoned row with zero chunks as empty", async () => {
    const rec = { id: "r1", status: "Recording", channels: [] };
    mockPrisma.meetingRecording.findMany
      .mockResolvedValueOnce([rec])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    await runRecordingFinalizer({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(finalizeEmpty).toHaveBeenCalledWith(rec);
    expect(startProcessing).not.toHaveBeenCalled();
  });

  it("(a) finalizes empty a Recording row that never got a chunk, once updatedAt is stale", async () => {
    const rec = { id: "r1b", status: "Recording", channels: [], lastChunkAt: null };
    mockPrisma.meetingRecording.findMany
      .mockResolvedValueOnce([rec])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    const result = await runRecordingFinalizer({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(finalizeEmpty).toHaveBeenCalledWith(rec);
    expect(result.note).toContain("abandoned=1");
  });

  it("(a) the abandoned query's OR clause would exclude a row whose updatedAt is still fresh", async () => {
    await runRecordingFinalizer({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(mockPrisma.meetingRecording.findMany).toHaveBeenNthCalledWith(1, {
      where: {
        status: "Recording",
        OR: [
          { lastChunkAt: { lt: new Date(NOW.getTime() - 10 * 60_000) } },
          { lastChunkAt: null, updatedAt: { lt: new Date(NOW.getTime() - 10 * 60_000) } },
        ],
      },
      take: 50,
    });
  });

  it("(b) retries a Processing row stuck for the first time", async () => {
    const rec = { id: "r2", status: "Processing", error: null };
    mockPrisma.meetingRecording.findMany
      .mockResolvedValueOnce([]) // abandoned
      .mockResolvedValueOnce([rec]) // stuck
      .mockResolvedValueOnce([]); // unclaimed

    await runRecordingFinalizer({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(retryStuckProcessing).toHaveBeenCalledWith(rec);
    expect(startProcessing).not.toHaveBeenCalled();
    expect(applyResult).not.toHaveBeenCalled();
  });

  it("(b) fails a Processing row already retried once (second timeout)", async () => {
    const rec = { id: "r3", status: "Processing", error: "__retry_pending__" };
    mockPrisma.meetingRecording.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([rec])
      .mockResolvedValueOnce([]);

    await runRecordingFinalizer({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(applyResult).toHaveBeenCalledWith(rec, {
      channels: {},
      error: "Transcription timed out.",
    });
    expect(startProcessing).not.toHaveBeenCalled();
  });

  it("(c) deletes a Pending row never claimed", async () => {
    const rec = { id: "r4", status: "Pending", channels: [] };
    mockPrisma.meetingRecording.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([rec]);

    const result = await runRecordingFinalizer({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(deletePrefix).toHaveBeenCalledWith("r4");
    expect(deleteRecordings).toHaveBeenCalledWith([rec], { kind: "system" }, { reason: "unclaimed" });
    expect(startProcessing).not.toHaveBeenCalled();
    expect(result.note).toContain("unclaimed=1");
  });

  it("(c) transcribes a Pending row that has audio instead of deleting it", async () => {
    const rec = { id: "r4b", status: "Pending", channels: ["mic"] };
    mockPrisma.meetingRecording.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([rec]);

    await runRecordingFinalizer({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(startProcessing).toHaveBeenCalledWith(rec);
    expect(deletePrefix).not.toHaveBeenCalled();
    expect(mockPrisma.meetingRecording.delete).not.toHaveBeenCalled();
  });

  it("(c) measures Pending from the last update, so a Continue on an old row isn't caught", async () => {
    await runRecordingFinalizer({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(mockPrisma.meetingRecording.findMany).toHaveBeenNthCalledWith(3, {
      where: { status: "Pending", updatedAt: { lt: new Date(NOW.getTime() - 30 * 60_000) } },
      take: 50,
    });
  });

  it("(d) sends a Stopped row that's had channels sitting unfinished for 30+ min to processing", async () => {
    const rec = { id: "r5", status: "Stopped", channels: ["mic"] };
    mockPrisma.meetingRecording.findMany
      .mockResolvedValueOnce([]) // abandoned
      .mockResolvedValueOnce([]) // stuck
      .mockResolvedValueOnce([]) // unclaimed
      .mockResolvedValueOnce([rec]); // stoppedUnfinished

    const result = await runRecordingFinalizer({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(startProcessing).toHaveBeenCalledWith(rec);
    expect(finalizeEmpty).not.toHaveBeenCalled();
    expect(result.note).toContain("stoppedUnfinished=1");
  });

  it("(d) finalizes empty a Stopped row with zero channels sitting unfinished for 30+ min", async () => {
    const rec = { id: "r6", status: "Stopped", channels: [] };
    mockPrisma.meetingRecording.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([rec]);

    await runRecordingFinalizer({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(finalizeEmpty).toHaveBeenCalledWith(rec);
    expect(startProcessing).not.toHaveBeenCalled();
  });

  it("(d) the stoppedUnfinished query would exclude a recently-Stopped row and an already finalized one", async () => {
    await runRecordingFinalizer({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(mockPrisma.meetingRecording.findMany).toHaveBeenNthCalledWith(4, {
      where: { status: "Stopped", finalizedAt: null, updatedAt: { lt: new Date(NOW.getTime() - 30 * 60_000) } },
      take: 50,
    });
  });

  it("(e) deletes audio a day after a recording finalizes and records when", async () => {
    mockPrisma.meetingRecording.findMany
      .mockResolvedValueOnce([]) // abandoned
      .mockResolvedValueOnce([]) // stuck
      .mockResolvedValueOnce([]) // unclaimed
      .mockResolvedValueOnce([]) // stoppedUnfinished
      .mockResolvedValueOnce([{ id: "r9" }]); // expiredAudio

    const result = await runRecordingFinalizer({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(mockPrisma.meetingRecording.findMany).toHaveBeenNthCalledWith(5, {
      where: { finalizedAt: { lt: new Date("2026-10-08T12:00:00Z") }, audioDeletedAt: null },
      take: 50,
    });
    expect(deletePrefix).toHaveBeenCalledWith("r9");
    expect(mockPrisma.meetingRecording.update).toHaveBeenCalledWith({
      where: { id: "r9" },
      data: { audioDeletedAt: NOW },
    });
    expect(result.items).toBe(1);
  });

  it("is a no-op tick when nothing matches any branch", async () => {
    const result = await runRecordingFinalizer({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(result.items).toBe(0);
  });

  it("(b) does not retry a row whose callback landed after the scan", async () => {
    mockPrisma.meetingRecording.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: "r2", status: "Processing", error: null }]);
    vi.mocked(retryStuckProcessing).mockResolvedValue({ status: "not-claimed" });

    const result = await runRecordingFinalizer({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(startProcessing).not.toHaveBeenCalled();
    expect(result).toMatchObject({ items: 0, failed: 0 });
  });

  it("counts a failed dispatch and keeps going", async () => {
    mockPrisma.meetingRecording.findMany.mockResolvedValueOnce([
      { id: "r1", status: "Recording", channels: ["mic"] },
      { id: "r2", status: "Recording", channels: ["mic"] },
    ]);
    vi.mocked(startProcessing)
      .mockResolvedValueOnce({ status: "failed", error: "Transcription is not configured." })
      .mockResolvedValueOnce({ status: "dispatched" });

    const result = await runRecordingFinalizer({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(result).toMatchObject({ items: 1, failed: 1, errors: ["abandoned r1: Transcription is not configured."] });
  });

  it("does not count a row another request already claimed", async () => {
    mockPrisma.meetingRecording.findMany.mockResolvedValueOnce([{ id: "r1", status: "Recording", channels: ["mic"] }]);
    vi.mocked(startProcessing).mockResolvedValue({ status: "not-claimed" });

    const result = await runRecordingFinalizer({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(result).toMatchObject({ items: 0, failed: 0 });
  });

  it("isolates a row that throws and still handles the next branch", async () => {
    mockPrisma.meetingRecording.findMany
      .mockResolvedValueOnce([{ id: "r1", status: "Recording", channels: [] }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: "r9" }]);
    vi.mocked(finalizeEmpty).mockRejectedValueOnce(new Error("s3 down"));

    const result = await runRecordingFinalizer({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(deletePrefix).toHaveBeenCalledWith("r9");
    expect(result).toMatchObject({ items: 1, failed: 1, errors: ["abandoned r1: s3 down"] });
  });

  it("notes a branch that hit the per-run row limit", async () => {
    mockPrisma.meetingRecording.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(Array.from({ length: 50 }, (_, i) => ({ id: `r${i}` })));

    const result = await runRecordingFinalizer({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(result.note).toBe(
      "abandoned=0 stuck=0 unclaimed=0 stoppedUnfinished=0 expiredAudio=50; expiredAudio hit the 50-row limit, the rest go next run",
    );
  });
});
