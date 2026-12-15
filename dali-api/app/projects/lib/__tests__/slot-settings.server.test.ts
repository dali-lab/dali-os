import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  prisma: {
    staffingCycle: { findUnique: vi.fn() },
    staffingCycleFormBinding: { findFirst: vi.fn() },
    formVersion: { findFirst: vi.fn() },
  },
  closeTermForm: vi.fn(),
  reopenTermForm: vi.fn(),
}));
vi.mock("~/lib/db.server", () => ({ prisma: h.prisma }));
vi.mock("../term-forms-actions.server", () => ({ closeTermForm: h.closeTermForm, reopenTermForm: h.reopenTermForm }));
vi.mock("../term-forms-flag.server", () => ({ termFormsEnabled: vi.fn() }));
vi.mock("../intent-validation", () => ({ resyncIntentSets: vi.fn() }));
vi.mock("../form-slots", () => ({
  getSlotBinding: vi.fn(),
  setSlotBinding: vi.fn(),
  setSlotColumnMapping: vi.fn(),
  setSlotGate: vi.fn(),
  setSlotPublished: vi.fn(),
}));

import { termFormsEnabled } from "../term-forms-flag.server";
import { resyncIntentSets } from "../intent-validation";
import { getSlotBinding, setSlotBinding, setSlotColumnMapping, setSlotGate, setSlotPublished } from "../form-slots";
import { changeSlotForm, changeSlotLock, changeSlotOpen, saveSlotMapping } from "../slot-settings.server";

const LOCKED = { ok: false, error: "Only the newest term's form can be changed.", status: 409 };

function newerTermHasForm(yes: boolean) {
  h.prisma.staffingCycle.findUnique.mockImplementation(async ({ select }: { select: Record<string, unknown> }) =>
    select.term ? { term: { sortKey: 264 } } : { termId: "t26f" },
  );
  h.prisma.staffingCycleFormBinding.findFirst.mockResolvedValue(yes ? { id: "b-27w" } : null);
}

beforeEach(() => {
  vi.resetAllMocks();
  newerTermHasForm(false);
  vi.mocked(termFormsEnabled).mockResolvedValue(false);
});

describe("past-term lock", () => {
  it("refuses form, open and lock changes once a newer term has a form, without touching the link", async () => {
    newerTermHasForm(true);
    expect(await changeSlotForm("c26f", "level-up", "f1", "u1", { allowMove: false })).toEqual(LOCKED);
    expect(await changeSlotOpen("c26f", "level-up", true, "u1")).toEqual(LOCKED);
    expect(await changeSlotLock("c26f", "level-up", "Members", "u1")).toEqual(LOCKED);
    expect(setSlotBinding).not.toHaveBeenCalled();
    expect(setSlotPublished).not.toHaveBeenCalled();
    expect(setSlotGate).not.toHaveBeenCalled();
    expect(h.prisma.staffingCycleFormBinding.findFirst).toHaveBeenCalledWith({
      where: { slot: "level-up", staffingCycle: { term: { sortKey: { gt: 264 } } } },
      select: { id: true },
    });
  });

  it("lets the newest term change its form and lock", async () => {
    vi.mocked(setSlotBinding).mockResolvedValue({ ok: true, movedFrom: "26X Staffing" });
    vi.mocked(setSlotGate).mockResolvedValue({ ok: true });
    expect(await changeSlotForm("c27w", "level-up", "f1", "u1", { allowMove: true })).toEqual({ ok: true, movedFrom: "26X Staffing" });
    expect(setSlotBinding).toHaveBeenCalledWith("c27w", "level-up", "f1", "u1", { allowMove: true });
    expect(await changeSlotLock("c27w", "level-up", null, "u1")).toEqual({ ok: true });
    expect(setSlotGate).toHaveBeenCalledWith("c27w", "level-up", null, null, "u1");
  });

  it("reports a refused move as a 409 that needs a move", async () => {
    vi.mocked(setSlotBinding).mockResolvedValue({ ok: false, error: "Already used by 26F.", needsMove: true });
    expect(await changeSlotForm("c27w", "level-up", "f1", "u1", { allowMove: false })).toEqual({
      ok: false,
      error: "Already used by 26F.",
      status: 409,
      needsMove: true,
    });
  });
});

describe("changeSlotOpen", () => {
  it("with term forms on, closes and reopens through the term actions", async () => {
    vi.mocked(termFormsEnabled).mockResolvedValue(true);
    h.closeTermForm.mockResolvedValue({ ok: true });
    h.reopenTermForm.mockResolvedValue({ ok: false, error: "No form.", status: 404 });
    expect(await changeSlotOpen("c27w", "level-up", false, "u1")).toEqual({ ok: true });
    expect(h.closeTermForm).toHaveBeenCalledWith({ actorId: "u1", slot: "level-up", termId: "t26f" });
    expect(await changeSlotOpen("c27w", "level-up", true, "u1")).toEqual({ ok: false, error: "No form.", status: 404 });
    expect(setSlotPublished).not.toHaveBeenCalled();
  });

  it("with term forms off, uses the publish switch", async () => {
    vi.mocked(setSlotPublished).mockResolvedValue({ ok: true });
    expect(await changeSlotOpen("c27w", "level-up", true, "u1")).toEqual({ ok: true });
    expect(setSlotPublished).toHaveBeenCalledWith("c27w", "level-up", true, "u1");
  });
});

describe("saveSlotMapping", () => {
  const question = (key: string, label: string) => ({ key, type: "select", required: true, data: { label, options: ["Doer (P2)"] } });
  const mapping = {
    version: 1 as const,
    entries: [
      { role: "target-domain", label: "Applying In", source: "question" as const, questionKey: "q-domain", order: 0 },
      { role: "target-level", label: "Applying For", source: "question" as const, questionKey: "q-level", order: 1 },
      { role: "submitter", label: "Submitted by", source: "builtin" as const, builtin: "submitter" as const, order: 2 },
    ],
  };

  it("needs a connected form", async () => {
    vi.mocked(getSlotBinding).mockResolvedValue(null);
    expect(await saveSlotMapping("c27w", "level-up", mapping, "u1")).toEqual({
      ok: false,
      error: "Bind a form before mapping its columns.",
      status: 400,
    });
  });

  it("refuses a mapping that names a question the form no longer has", async () => {
    vi.mocked(getSlotBinding).mockResolvedValue({ formId: "f1" } as never);
    h.prisma.formVersion.findFirst.mockResolvedValue({ questions: [question("q-domain", "Domain")] });
    expect(await saveSlotMapping("c27w", "level-up", mapping, "u1")).toEqual({
      ok: false,
      error: "This form's questions changed since its columns were matched.",
      status: 400,
    });
    expect(setSlotColumnMapping).not.toHaveBeenCalled();
  });

  it("saves a valid mapping against the form's latest questions", async () => {
    vi.mocked(getSlotBinding).mockResolvedValue({ formId: "f1" } as never);
    h.prisma.formVersion.findFirst.mockResolvedValue({
      questions: [question("q-domain", "Domain"), question("q-level", "Level you are applying for")],
    });
    vi.mocked(setSlotColumnMapping).mockResolvedValue({ ok: true });
    expect(await saveSlotMapping("c27w", "level-up", mapping, "u1")).toEqual({ ok: true });
    expect(setSlotColumnMapping).toHaveBeenCalledWith("c27w", "level-up", mapping, "u1");
    expect(resyncIntentSets).not.toHaveBeenCalled();
  });

  it("re-reads stored intent after an intent-to-work mapping is saved", async () => {
    vi.mocked(getSlotBinding).mockResolvedValue({ formId: "f1" } as never);
    h.prisma.formVersion.findFirst.mockResolvedValue({ questions: [] });
    vi.mocked(setSlotColumnMapping).mockResolvedValue({ ok: true });
    vi.mocked(resyncIntentSets).mockResolvedValue({ synced: 4, failed: 0 });
    const intentMapping = { version: 1 as const, entries: [] };
    expect(await saveSlotMapping("c27w", "intent-to-work", intentMapping, "u1")).toEqual({ ok: true, synced: 4, failed: 0 });
    expect(resyncIntentSets).toHaveBeenCalledWith("c27w", intentMapping);
  });
});
