import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server");

import { prisma } from "~/lib/db.server";
import { isFormOpen, setFormPublished } from "~/forms/lib/form-publish.server";

const mockPrisma = prisma as unknown as Record<
  string,
  Record<string, ReturnType<typeof vi.fn>>
>;

function existing(opts: { publicToken: string | null; versions: number; closesAt?: Date | null }) {
  mockPrisma.form.findUnique.mockResolvedValue({
    publicToken: opts.publicToken,
    closesAt: opts.closesAt ?? null,
    _count: { versions: opts.versions },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("setFormPublished", () => {
  it("mints a link token on first publish", async () => {
    existing({ publicToken: null, versions: 1 });

    expect(await setFormPublished("f1", true)).toEqual({ ok: true });

    const data = mockPrisma.form.update.mock.calls[0][0].data;
    expect(data.published).toBe(true);
    expect(data.publicToken).toMatch(/^[0-9a-f]{48}$/);
  });

  it("writes through a passed transaction instead of the global client", async () => {
    existing({ publicToken: "tok", versions: 1 });
    const tx = { form: { update: vi.fn() } };

    expect(await setFormPublished("f1", true, {}, tx as never)).toEqual({ ok: true });

    expect(tx.form.update).toHaveBeenCalledWith({ where: { id: "f1" }, data: { published: true, publicToken: "tok" } });
    expect(mockPrisma.form.update).not.toHaveBeenCalled();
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
