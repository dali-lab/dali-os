import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn().mockResolvedValue(undefined) }));
vi.mock("~/lib/collabAuth.server", () => ({ authorizeCollabDoc: vi.fn() }));
vi.mock("~/lib/transcription/chunks.server", () => ({ deletePrefix: vi.fn().mockResolvedValue(undefined) }));
vi.mock("~/lib/transcription/provider", () => ({ getTranscriptionProvider: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { getTranscriptionProvider } from "~/lib/transcription/provider";
import { RETRY_PENDING_MARKER } from "~/calendar/lib/meeting-recording.server";
import { runRecordingFinalizer } from "~/jobs/recording-finalizer.server";

type Row = Record<string, unknown> & { id: string; status: string; error: string | null; finalizedAt: Date | null };

const NOW = new Date("2026-10-09T12:00:00Z");
let row: Row;
let statuses: string[];

function matches(where: Record<string, unknown>): boolean {
  if (where.id !== undefined && where.id !== row.id) return false;
  if (where.finalizedAt === null && row.finalizedAt !== null) return false;
  if (where.updatedAt instanceof Date && (row.updatedAt as Date).getTime() !== where.updatedAt.getTime()) return false;
  const status = where.status as string | { notIn: string[] } | undefined;
  if (typeof status === "string" && status !== row.status) return false;
  if (status && typeof status === "object" && status.notIn.includes(row.status)) return false;
  return true;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  statuses = [];
  row = {
    id: "r2",
    documentName: "doc:p1:body",
    userId: "u1",
    status: "Processing",
    error: null,
    finalizedAt: null,
    channels: ["mic"],
    voicedChannels: null,
    segmentStarts: [0],
    chunkIndex: { mic: [1] },
    updatedAt: new Date(NOW.getTime() - 60 * 60_000),
  };
  const db = prisma as unknown as {
    $transaction: ReturnType<typeof vi.fn>;
    meetingRecording: Record<string, ReturnType<typeof vi.fn>>;
  };
  db.$transaction.mockImplementation((async (fn: (tx: unknown) => unknown) => fn(prisma)) as never);
  db.meetingRecording.findMany.mockImplementation((async ({ where }: { where: Record<string, unknown> }) =>
    where.status === "Processing" && matches(where) ? [{ ...row }] : []) as never);
  db.meetingRecording.updateMany.mockImplementation((async ({ where, data }: { where: Record<string, unknown>; data: Partial<Row> }) => {
    if (!matches(where)) return { count: 0 };
    statuses.push(row.status);
    Object.assign(row, data, { updatedAt: new Date() });
    return { count: 1 };
  }) as never);
  db.meetingRecording.update.mockImplementation((async ({ data }: { data: Partial<Row> }) => {
    Object.assign(row, data);
    return { ...row };
  }) as never);
  db.meetingRecording.findUnique.mockImplementation((async () => ({ ...row })) as never);
});

describe("recording-finalizer retry with the real startProcessing", () => {
  it("re-dispatches a Processing row stuck for the first time and tags it as a retry", async () => {
    const process = vi.fn().mockResolvedValue(undefined);
    vi.mocked(getTranscriptionProvider).mockReturnValue({ process });

    const result = await runRecordingFinalizer({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(process).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ recordingId: "r2" }));
    expect(row).toMatchObject({ status: "Processing", error: RETRY_PENDING_MARKER });
    expect(result).toMatchObject({ items: 1, failed: 0 });
  });

  it("keeps the row in Processing through the retry, so a callback during it still applies", async () => {
    const seen: string[] = [];
    vi.mocked(getTranscriptionProvider).mockReturnValue({ process: vi.fn(async () => void seen.push(row.status as string)) });

    await runRecordingFinalizer({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(statuses).toEqual(["Processing"]);
    expect(seen).toEqual(["Processing"]);
    expect(row.status).toBe("Processing");
  });

  it("does not re-dispatch a row that changed after it was read", async () => {
    const process = vi.fn();
    vi.mocked(getTranscriptionProvider).mockReturnValue({ process });
    const stale = { ...row };
    vi.mocked(prisma.meetingRecording.findMany).mockImplementation((async ({ where }: { where: { status?: string } }) =>
      where.status === "Processing" ? [stale] : []) as never);
    row.updatedAt = new Date(NOW.getTime() - 60_000);

    const result = await runRecordingFinalizer({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(process).not.toHaveBeenCalled();
    expect(row.error).toBeNull();
    expect(result).toMatchObject({ items: 0, failed: 0 });
  });

  it("counts a retry whose dispatch fails, and keeps the audio for Try again", async () => {
    vi.mocked(getTranscriptionProvider).mockReturnValue({ process: vi.fn().mockRejectedValue(new Error("Modal down")) });

    const result = await runRecordingFinalizer({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(row).toMatchObject({ status: "Failed", error: "Modal down", finalizedAt: null });
    expect(result).toMatchObject({ items: 0, failed: 1, errors: ["stuck r2: Modal down"] });
  });

  it("counts a missing transcription provider as failed", async () => {
    vi.mocked(getTranscriptionProvider).mockReturnValue(null);

    const result = await runRecordingFinalizer({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(row.status).toBe("Failed");
    expect(result).toMatchObject({ items: 0, failed: 1, errors: ["stuck r2: Transcription is not configured."] });
  });

  it("leaves a row alone when its callback landed before the retry", async () => {
    const process = vi.fn();
    vi.mocked(getTranscriptionProvider).mockReturnValue({ process });
    const stale = { ...row };
    vi.mocked(prisma.meetingRecording.findMany).mockImplementation((async ({ where }: { where: { status?: string } }) =>
      where.status === "Processing" ? [stale] : []) as never);
    row.status = "Done";

    const result = await runRecordingFinalizer({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(process).not.toHaveBeenCalled();
    expect(row).toMatchObject({ status: "Done", error: null });
    expect(result).toMatchObject({ items: 0, failed: 0 });
  });
});
