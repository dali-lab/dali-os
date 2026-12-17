import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/layout-cache.server", () => ({ invalidateLayoutCache: vi.fn() }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit, emitMany } from "~/lib/events/emit.server";
import { invalidateLayoutCache } from "~/lib/layout-cache.server";
import {
  closeFormsFromWindow,
  isFormOpen,
  openFormFromWindow,
  setFormPublished,
} from "~/forms/lib/form-publish.server";

const mockPrisma = prisma as unknown as Record<
  string,
  Record<string, ReturnType<typeof vi.fn>>
>;

function existing(opts: { publicToken: string | null; versions: number; closesAt?: Date | null; published?: boolean }) {
  mockPrisma.form.findUnique.mockResolvedValue({
    published: opts.published ?? false,
    publicToken: opts.publicToken,
    closesAt: opts.closesAt ?? null,
    _count: { versions: opts.versions },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  (prisma as unknown as { $transaction: ReturnType<typeof vi.fn> }).$transaction.mockImplementation(
    (fn: (tx: unknown) => unknown) => fn(prisma),
  );
  vi.mocked(emit).mockResolvedValue(undefined);
  vi.mocked(emitMany).mockResolvedValue(undefined);
});

describe("setFormPublished", () => {
  it("re-checks everyone's form gate once a form goes live", async () => {
    existing({ publicToken: null, versions: 1 });
    await setFormPublished("f1", true);
    expect(invalidateLayoutCache).toHaveBeenCalledExactlyOnceWith("gates");
  });

  it("leaves the gate cache alone when unpublishing or re-publishing a live form", async () => {
    existing({ publicToken: "tok", versions: 1, published: true });
    await setFormPublished("f1", false);
    await setFormPublished("f1", true);
    expect(invalidateLayoutCache).not.toHaveBeenCalled();
  });

  it("re-checks gates when the window job opens a form", async () => {
    await openFormFromWindow("f1", "tok");
    expect(invalidateLayoutCache).toHaveBeenCalledExactlyOnceWith("gates");
  });

  it("mints a link token on first publish", async () => {
    existing({ publicToken: null, versions: 1 });

    expect(await setFormPublished("f1", true)).toEqual({ ok: true });

    const data = mockPrisma.form.update.mock.calls[0][0].data;
    expect(data.published).toBe(true);
    expect(data.publicToken).toMatch(/^[0-9a-f]{48}$/);
  });

  it("keeps the existing token on re-publish so shared links still work", async () => {
    existing({ publicToken: "tok", versions: 1 });

    await setFormPublished("f1", true);

    expect(mockPrisma.form.update).toHaveBeenCalledWith({
      where: { id: "f1" },
      data: { published: true, publicToken: "tok" },
    });
  });

  it("unpublishes without touching the token", async () => {
    existing({ publicToken: "tok", versions: 1 });

    await setFormPublished("f1", false);

    expect(mockPrisma.form.update).toHaveBeenCalledWith({
      where: { id: "f1" },
      data: { published: false },
    });
  });

  it("refuses to publish a form with no versions", async () => {
    existing({ publicToken: null, versions: 0 });

    const result = await setFormPublished("f1", true);

    expect(result).toMatchObject({ status: 400 });
    expect(mockPrisma.form.update).not.toHaveBeenCalled();
  });

  it("still unpublishes a form with no versions", async () => {
    existing({ publicToken: "tok", versions: 0 });

    expect(await setFormPublished("f1", false)).toEqual({ ok: true });
  });

  it("404s an unknown form", async () => {
    mockPrisma.form.findUnique.mockResolvedValue(null);

    expect(await setFormPublished("gone", true)).toMatchObject({ status: 404 });
    expect(mockPrisma.form.update).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    "clears the schedule when asked (published=%s), so a hidden window can't flip it later",
    async (published) => {
      existing({ publicToken: "tok", versions: 1 });

      await setFormPublished("f1", published, { clearWindow: true });

      expect(mockPrisma.form.update.mock.calls[0][0].data).toMatchObject({
        published,
        opensAt: null,
        closesAt: null,
      });
    },
  );

  it("leaves the schedule alone by default", async () => {
    existing({ publicToken: "tok", versions: 1 });

    await setFormPublished("f1", true);

    const data = mockPrisma.form.update.mock.calls[0][0].data;
    expect(data).not.toHaveProperty("opensAt");
    expect(data).not.toHaveProperty("closesAt");
  });
});

describe("setFormPublished with a window", () => {
  const CLOSE = new Date(Date.now() + 60 * 60_000);
  const OPEN = new Date(Date.now() + 30 * 60_000);

  it("saves the dates it is given", async () => {
    existing({ publicToken: "tok", versions: 1 });
    await setFormPublished("f1", true, { window: { opensAt: OPEN, closesAt: CLOSE } });
    expect(mockPrisma.form.update.mock.calls[0][0].data).toEqual({
      published: true,
      publicToken: "tok",
      opensAt: OPEN,
      closesAt: CLOSE,
    });
  });

  it("clears a date passed as null and leaves one left out", async () => {
    existing({ publicToken: "tok", versions: 1 });
    await setFormPublished("f1", true, { window: { closesAt: null } });
    const data = mockPrisma.form.update.mock.calls[0][0].data;
    expect(data.closesAt).toBeNull();
    expect(data).not.toHaveProperty("opensAt");
  });

  it("keeps a new close time over the stale one on the form", async () => {
    existing({ publicToken: "tok", versions: 1, closesAt: new Date(Date.now() - 60_000) });
    await setFormPublished("f1", true, { window: { closesAt: CLOSE } });
    expect(mockPrisma.form.update.mock.calls[0][0].data.closesAt).toBe(CLOSE);
  });
});

describe("setFormPublished with a close time", () => {
  const PAST = new Date(Date.now() - 60_000);
  const FUTURE = new Date(Date.now() + 60 * 60_000);

  it("clears a close time that already passed, so publishing reopens the form", async () => {
    existing({ publicToken: "tok", versions: 1, closesAt: PAST });

    await setFormPublished("f1", true);

    expect(mockPrisma.form.update.mock.calls[0][0].data).toEqual({
      published: true,
      publicToken: "tok",
      closesAt: null,
    });
  });

  it("keeps a close time that is still ahead", async () => {
    existing({ publicToken: "tok", versions: 1, closesAt: FUTURE });

    await setFormPublished("f1", true);

    expect(mockPrisma.form.update.mock.calls[0][0].data).not.toHaveProperty("closesAt");
  });

  it("keeps a passed close time when unpublishing", async () => {
    existing({ publicToken: "tok", versions: 1, closesAt: PAST });

    await setFormPublished("f1", false);

    expect(mockPrisma.form.update.mock.calls[0][0].data).toEqual({ published: false });
  });
});

describe("setFormPublished events", () => {
  const actor = { kind: "member", userId: "u1" } as const;
  const request = new Request("http://localhost/");

  it("emits form.published when the form was unpublished", async () => {
    existing({ publicToken: "tok", versions: 1, published: false });
    await setFormPublished("f1", true, { actor, request });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "form.published",
      entityId: "f1",
      actor,
      data: {},
      request,
    });
  });

  it("emits form.unpublished when the form was published", async () => {
    existing({ publicToken: "tok", versions: 1, published: true });
    await setFormPublished("f1", false, { actor });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, expect.objectContaining({ type: "form.unpublished", actor }));
  });

  it("emits nothing when the state does not change", async () => {
    existing({ publicToken: "tok", versions: 1, published: true });
    await setFormPublished("f1", true, { actor });
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits as the system when no actor is given", async () => {
    existing({ publicToken: "tok", versions: 1, published: false });
    await setFormPublished("f1", true);
    expect(emit).toHaveBeenCalledWith(prisma, expect.objectContaining({ actor: { kind: "system" } }));
  });

  it("emits nothing when the write throws", async () => {
    existing({ publicToken: "tok", versions: 1, published: false });
    mockPrisma.form.update.mockRejectedValueOnce(new Error("boom"));
    await expect(setFormPublished("f1", true, { actor })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed transaction instead of opening one", async () => {
    existing({ publicToken: "tok", versions: 1, published: false });
    const tx = { form: { update: vi.fn() } };
    await setFormPublished("f1", true, { actor, tx: tx as never });
    expect(tx.form.update).toHaveBeenCalledTimes(1);
    expect(mockPrisma.form.update).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ type: "form.published" }));
  });
});

describe("window open and close", () => {
  it("opens a form as the system, minting a token when it has none", async () => {
    await openFormFromWindow("f1", null);
    const data = mockPrisma.form.update.mock.calls[0][0].data;
    expect(data.published).toBe(true);
    expect(data.publicToken).toMatch(/^[0-9a-f]{48}$/);
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "form.published",
      entityId: "f1",
      actor: { kind: "system" },
      data: {},
      request: undefined,
    });
  });

  it("closes forms and emits one unpublished event per form closed", async () => {
    mockPrisma.form.updateManyAndReturn = vi.fn().mockResolvedValue([{ id: "f1" }, { id: "f2" }]);
    expect(await closeFormsFromWindow(["f1", "f2", "f3"])).toBe(2);
    expect(emitMany).toHaveBeenCalledExactlyOnceWith(prisma, [
      { type: "form.unpublished", entityId: "f1", actor: { kind: "system" }, data: {} },
      { type: "form.unpublished", entityId: "f2", actor: { kind: "system" }, data: {} },
    ]);
  });

  it("does nothing for an empty list", async () => {
    expect(await closeFormsFromWindow([])).toBe(0);
    expect(emitMany).not.toHaveBeenCalled();
  });
});

describe("isFormOpen", () => {
  const now = new Date("2026-11-18T05:00:00Z");

  it.each([
    [true, null, true],
    [true, new Date("2026-11-18T05:00:01Z"), true],
    [true, new Date("2026-11-18T05:00:00Z"), false],
    [true, new Date("2026-11-18T04:59:00Z"), false],
    [false, null, false],
    [false, new Date("2026-11-19T00:00:00Z"), false],
  ])("published=%s closesAt=%s is %s", (published, closesAt, open) => {
    expect(isFormOpen({ published, closesAt }, now)).toBe(open);
  });
});
