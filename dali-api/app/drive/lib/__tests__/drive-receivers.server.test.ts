import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    page: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), update: vi.fn(), updateMany: vi.fn(), create: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn() }));
vi.mock("~/drive/lib/drive-roots.server", () => ({
  ensureRoot: vi.fn(),
  ensureHiringFolder: vi.fn(),
  rootKeyFor: (p: { processType?: string | null; processId?: string | null }) => {
    const byType: Record<string, string> = { Core: "core", Mentorship: "mentorship" };
    const key = byType[p.processType ?? ""];
    return key && key === p.processId ? key : null;
  },
}));

import { prisma } from "~/lib/db.server";
import { emit, emitMany } from "~/lib/events/emit.server";
import { getUserRoles } from "~/lib/roles";
import { ensureHiringFolder, ensureRoot } from "~/drive/lib/drive-roots.server";
import {
  RECEIVER_SLOTS,
  RECEIVER_LABELS,
  ReceiverError,
  acceptsReceiver,
  clearReceiver,
  clearTypeIfLeavingRoot,
  ensureLabMeetingsReceiver,
  ensureSubfolder,
  findReceiver,
  isUnderRoot,
  projectSlot,
  receiverProcessId,
  resolveFilingFolder,
  setReceiver,
  singletonSlot,
} from "~/drive/lib/drive-receivers.server";

const m = prisma as any;

type P = Record<string, unknown>;
const CLEARED = { folderType: null, processType: null, processId: null };

function page(id: string, over: P = {}): P {
  return {
    id,
    title: id,
    kind: "Folder",
    archivedAt: null,
    parentPageId: null,
    workspaceType: "Lab",
    workspaceId: null,
    folderType: null,
    processType: null,
    processId: null,
    ...over,
  };
}
const hiringRoot = page("hroot", { processType: "HiringCycle", processId: "hiring" });
const coreRoot = page("croot", { folderType: "Root", processType: "Core", processId: "core" });

function pages(...rows: P[]) {
  const byId = new Map(rows.map((r) => [r.id as string, r]));
  m.page.findUnique.mockImplementation(({ where }: any) => Promise.resolve(byId.get(where.id) ?? null));
}

beforeEach(() => {
  vi.resetAllMocks();
  m.page.findFirst.mockResolvedValue(null);
  m.page.update.mockResolvedValue({});
  m.page.updateMany.mockResolvedValue({ count: 0 });
  m.$transaction.mockImplementation((fn: any) => fn(m));
  vi.mocked(emit).mockResolvedValue(undefined);
  vi.mocked(emitMany).mockResolvedValue(undefined);
  vi.mocked(getUserRoles).mockResolvedValue({ isCore: true } as any);
});

describe("RECEIVER_SLOTS", () => {
  it("lists which folder types each process accepts", () => {
    expect(RECEIVER_SLOTS).toEqual({
      Core: ["Meetings", "Agreements", "EducationTemplates", "CertificateBackgrounds"],
      HiringCycle: ["HiringForms", "ApplicationTemplates"],
      Mentorship: ["MentorNotebooks"],
      Project: ["Meetings"],
      Lab: ["Meetings"],
    });
  });

  it("labels every folder type", () => {
    expect(RECEIVER_LABELS).toEqual({
      Meetings: "Meeting notebooks",
      HiringForms: "Hiring forms",
      ApplicationTemplates: "Application templates",
      Agreements: "Agreements",
      EducationTemplates: "Education templates",
      CertificateBackgrounds: "Certificate backgrounds",
      MentorNotebooks: "Mentor notebooks",
      OfferingForms: "Offering forms",
    });
  });

  it("offers no process slot for the offering Forms folder", () => {
    for (const slots of Object.values(RECEIVER_SLOTS)) expect(slots).not.toContain("OfferingForms");
    expect(acceptsReceiver("Project", "OfferingForms")).toBe(false);
  });

  it("acceptsReceiver follows the table", () => {
    expect(acceptsReceiver("Core", "Agreements")).toBe(true);
    expect(acceptsReceiver("HiringCycle", "Agreements")).toBe(false);
    expect(acceptsReceiver("EducationOffering", "Meetings")).toBe(false);
  });

  it("uses sentinel ids for singleton processes and the given id for a project", () => {
    expect(receiverProcessId("Core")).toBe("core");
    expect(receiverProcessId("HiringCycle")).toBe("hiring");
    expect(receiverProcessId("Mentorship")).toBe("mentorship");
    expect(receiverProcessId("Lab")).toBe("lab");
    expect(receiverProcessId("Project", "p1")).toBe("p1");
    expect(singletonSlot("Core", "Agreements")).toEqual({ processType: "Core", processId: "core", folderType: "Agreements" });
    expect(projectSlot("p1")).toEqual({ processType: "Project", processId: "p1", folderType: "Meetings" });
  });
});

describe("findReceiver", () => {
  it("looks up the live folder for the slot", async () => {
    m.page.findFirst.mockResolvedValue({ id: "f1" });
    expect(await findReceiver(singletonSlot("HiringCycle", "HiringForms"))).toBe("f1");
    expect(m.page.findFirst).toHaveBeenCalledWith({
      where: { processType: "HiringCycle", processId: "hiring", folderType: "HiringForms", archivedAt: null },
      select: { id: true },
    });
  });

  it("returns null when there is none", async () => {
    expect(await findReceiver(singletonSlot("Core", "Agreements"))).toBeNull();
  });
});

describe("isUnderRoot", () => {
  it("is true for a folder nested under the matching process root or the Hiring folder", async () => {
    pages(hiringRoot, page("mid", { parentPageId: "hroot" }), page("f", { parentPageId: "mid" }));
    expect(await isUnderRoot("f", singletonSlot("HiringCycle", "HiringForms"))).toBe(true);
  });

  it("is false under a different process root", async () => {
    pages(coreRoot, page("f", { parentPageId: "croot" }));
    expect(await isUnderRoot("f", singletonSlot("HiringCycle", "HiringForms"))).toBe(false);
  });

  it("is false for a folder at Lab top level with no root above it", async () => {
    pages(page("f"));
    expect(await isUnderRoot("f", singletonSlot("Core", "Agreements"))).toBe(false);
  });

  it("does not count the folder itself as its own root", async () => {
    pages(hiringRoot);
    expect(await isUnderRoot("hroot", singletonSlot("HiringCycle", "HiringForms"))).toBe(false);
  });

  it("is false for a folder elsewhere in Core when the slot files for Hiring", async () => {
    pages(coreRoot, page("f", { parentPageId: "croot" }));
    expect(await isUnderRoot("f", singletonSlot("HiringCycle", "HiringForms"))).toBe(false);
  });

  it("counts a folder inside the Hiring folder as inside Core too", async () => {
    pages(coreRoot, page("hroot", { parentPageId: "croot", processType: "HiringCycle", processId: "hiring" }), page("f", { parentPageId: "hroot" }));
    expect(await isUnderRoot("f", singletonSlot("Core", "Agreements"))).toBe(true);
    expect(await isUnderRoot("f", singletonSlot("HiringCycle", "HiringForms"))).toBe(true);
  });

  it("stops on a cyclic chain", async () => {
    pages(page("a", { parentPageId: "b" }), page("b", { parentPageId: "a" }));
    expect(await isUnderRoot("a", singletonSlot("Core", "Agreements"))).toBe(false);
  });

  it("matches a project receiver by workspace", async () => {
    pages(page("f", { workspaceType: "Project", workspaceId: "p1" }));
    expect(await isUnderRoot("f", { processType: "Project", processId: "p1" })).toBe(true);
    expect(await isUnderRoot("f", { processType: "Project", processId: "p2" })).toBe(false);
  });

  it("accepts a Lab receiver only when no Root sits above it", async () => {
    pages(page("general", { parentPageId: null }), page("inCore", { parentPageId: "croot" }), coreRoot);
    expect(await isUnderRoot("general", { processType: "Lab", processId: "lab" })).toBe(true);
    expect(await isUnderRoot("inCore", { processType: "Lab", processId: "lab" })).toBe(false);
  });

  it("rejects a Lab-process folder that lives in a project workspace", async () => {
    pages(page("f", { workspaceType: "Project", workspaceId: "p1" }));
    expect(await isUnderRoot("f", { processType: "Lab", processId: "lab" })).toBe(false);
  });
});

describe("setReceiver", () => {
  const slot = singletonSlot("HiringCycle", "HiringForms");

  it("marks a folder under the root and writes an audit event", async () => {
    pages(hiringRoot, page("f", { parentPageId: "hroot" }));
    await setReceiver(slot, "f", "u1");
    expect(m.page.update).toHaveBeenCalledWith({
      where: { id: "f" },
      data: { folderType: "HiringForms", processType: "HiringCycle", processId: "hiring" },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(m, {
      type: "document.receiver_changed",
      entityId: "f",
      actor: { kind: "member", userId: "u1" },
      data: { op: "set", processType: "HiringCycle", processId: "hiring", folderType: "HiringForms" },
      auditMetadata: { previousFolderId: null },
    });
  });

  it("clears the previous receiver in the same transaction", async () => {
    pages(hiringRoot, page("f", { parentPageId: "hroot" }));
    m.page.findFirst.mockResolvedValue({ id: "old" });
    await setReceiver(slot, "f", "u1");
    expect(m.$transaction).toHaveBeenCalledTimes(1);
    expect(m.page.update).toHaveBeenNthCalledWith(1, { where: { id: "old" }, data: CLEARED });
    expect(m.page.update).toHaveBeenNthCalledWith(2, expect.objectContaining({ where: { id: "f" } }));
    expect(emit).toHaveBeenCalledTimes(2);
    expect(emit).toHaveBeenNthCalledWith(1, m, expect.objectContaining({ entityId: "old", data: expect.objectContaining({ op: "clear" }) }));
    expect(emit).toHaveBeenNthCalledWith(2, m, expect.objectContaining({ entityId: "f", auditMetadata: { previousFolderId: "old" } }));
  });

  it("rejects a folder outside the process root", async () => {
    pages(page("f"));
    await expect(setReceiver(slot, "f", "u1")).rejects.toBeInstanceOf(ReceiverError);
    expect(m.$transaction).not.toHaveBeenCalled();
  });

  it("rejects a Root", async () => {
    pages(coreRoot);
    await expect(setReceiver(slot, "croot", "u1")).rejects.toThrow(/root/i);
    expect(m.$transaction).not.toHaveBeenCalled();
  });

  it("rejects a trashed folder and a non-folder", async () => {
    pages(page("t", { archivedAt: new Date() }), page("d", { kind: "FreeForm" }));
    await expect(setReceiver(slot, "t", "u1")).rejects.toBeInstanceOf(ReceiverError);
    await expect(setReceiver(slot, "d", "u1")).rejects.toBeInstanceOf(ReceiverError);
    await expect(setReceiver(slot, "missing", "u1")).rejects.toBeInstanceOf(ReceiverError);
  });

  it("rejects a slot the process does not accept", async () => {
    await expect(
      setReceiver({ processType: "HiringCycle", processId: "hiring", folderType: "Agreements" }, "f", "u1"),
    ).rejects.toBeInstanceOf(ReceiverError);
  });

  it("rejects a folder that already receives a different slot, with a 409", async () => {
    pages(
      hiringRoot,
      page("f", { parentPageId: "hroot", folderType: "ApplicationTemplates", processType: "HiringCycle", processId: "hiring" }),
    );
    await expect(setReceiver(slot, "f", "u1")).rejects.toMatchObject({ status: 409 });
    expect(m.$transaction).not.toHaveBeenCalled();
  });

  it("is a no-op when the folder already receives this slot", async () => {
    pages(
      hiringRoot,
      page("f", { parentPageId: "hroot", folderType: "HiringForms", processType: "HiringCycle", processId: "hiring" }),
    );
    await setReceiver(slot, "f", "u1");
    expect(m.$transaction).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("lets a Meetings-typed folder become a Meetings receiver", async () => {
    pages(coreRoot, page("f", { parentPageId: "croot", folderType: "Meetings" }));
    await setReceiver(singletonSlot("Core", "Meetings"), "f", "u1");
    expect(m.page.update).toHaveBeenCalledWith({
      where: { id: "f" },
      data: { folderType: "Meetings", processType: "Core", processId: "core" },
    });
  });

  it("refuses to turn a Meetings-typed folder into a different kind of receiver", async () => {
    pages(hiringRoot, page("f", { parentPageId: "hroot", folderType: "Meetings" }));
    await expect(setReceiver(slot, "f", "u1")).rejects.toMatchObject({ status: 409 });
  });

  it("turns a unique-index race into a clear error", async () => {
    pages(hiringRoot, page("f", { parentPageId: "hroot" }));
    m.$transaction.mockRejectedValue(Object.assign(new Error("dup"), { code: "P2002" }));
    m.page.findFirst.mockResolvedValue({ id: "winner" });
    await expect(setReceiver(slot, "f", "u1")).rejects.toMatchObject({ name: "ReceiverError", status: 409 });
    expect(emit).not.toHaveBeenCalled();
  });

  it("rethrows other database errors", async () => {
    pages(hiringRoot, page("f", { parentPageId: "hroot" }));
    m.$transaction.mockRejectedValue(new Error("boom"));
    await expect(setReceiver(slot, "f", "u1")).rejects.toThrow("boom");
  });
});

describe("clearReceiver", () => {
  const slot = singletonSlot("Core", "Agreements");

  it("nulls the three columns on the current receiver", async () => {
    m.page.findFirst.mockResolvedValue({ id: "f" });
    expect(await clearReceiver(slot, "u1")).toBe("f");
    expect(m.page.update).toHaveBeenCalledWith({ where: { id: "f" }, data: CLEARED });
    expect(emit).toHaveBeenCalledExactlyOnceWith(m, {
      type: "document.receiver_changed",
      entityId: "f",
      actor: { kind: "member", userId: "u1" },
      data: { op: "clear", processType: "Core", processId: "core", folderType: "Agreements" },
      auditMetadata: undefined,
    });
  });

  it("does nothing when there is no receiver", async () => {
    expect(await clearReceiver(slot, "u1")).toBeNull();
    expect(m.page.update).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("clearTypeIfLeavingRoot", () => {
  it("queries only live typed non-Root receivers among the given ids", async () => {
    m.page.findMany.mockResolvedValue([]);
    await clearTypeIfLeavingRoot(["a", "b"]);
    expect(m.page.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: { in: ["a", "b"] },
          kind: "Folder",
          archivedAt: null,
          processType: { not: null },
          NOT: { folderType: "Root" },
        }),
      }),
    );
  });

  it("clears exactly the receivers that left their root", async () => {
    m.page.findMany.mockResolvedValue([
      { id: "stays", processType: "HiringCycle", processId: "hiring", folderType: "HiringForms" },
      { id: "leaves", processType: "HiringCycle", processId: "hiring", folderType: "HiringForms" },
    ]);
    pages(hiringRoot, page("stays", { parentPageId: "hroot" }), page("leaves"));
    m.page.updateMany.mockResolvedValue({ count: 1 });

    expect(await clearTypeIfLeavingRoot(["stays", "leaves"], "u1")).toEqual(["leaves"]);
    expect(m.page.updateMany).toHaveBeenCalledWith({ where: { id: { in: ["leaves"] } }, data: CLEARED });
    expect(emitMany).toHaveBeenCalledExactlyOnceWith(m, [
      {
        type: "document.receiver_changed",
        entityId: "leaves",
        actor: { kind: "member", userId: "u1" },
        data: { op: "clear", processType: "HiringCycle", processId: "hiring", folderType: "HiringForms" },
      },
    ]);
  });

  it("writes nothing when every receiver is still under its root", async () => {
    m.page.findMany.mockResolvedValue([{ id: "stays", processType: "HiringCycle", processId: "hiring" }]);
    pages(hiringRoot, page("stays", { parentPageId: "hroot" }));
    expect(await clearTypeIfLeavingRoot(["stays"])).toEqual([]);
    expect(m.page.updateMany).not.toHaveBeenCalled();
    expect(emitMany).not.toHaveBeenCalled();
  });

  it("does nothing for an empty list", async () => {
    expect(await clearTypeIfLeavingRoot([])).toEqual([]);
    expect(m.page.findMany).not.toHaveBeenCalled();
  });

  it("clears a project receiver moved to another project", async () => {
    m.page.findMany.mockResolvedValue([{ id: "f", processType: "Project", processId: "p1", folderType: "Meetings" }]);
    pages(page("f", { workspaceType: "Project", workspaceId: "p2" }));
    expect(await clearTypeIfLeavingRoot(["f"])).toEqual(["f"]);
  });
});

describe("resolveFilingFolder", () => {
  it("returns the receiver when one exists", async () => {
    m.page.findFirst.mockResolvedValue({ id: "recv" });
    expect(await resolveFilingFolder(singletonSlot("HiringCycle", "HiringForms"), "u1")).toEqual({
      folderId: "recv",
      viaReceiver: true,
    });
    expect(ensureRoot).not.toHaveBeenCalled();
  });

  it("falls back to the Hiring folder, not a root, for hiring slots", async () => {
    vi.mocked(ensureHiringFolder).mockResolvedValue("hiring-folder");
    expect(await resolveFilingFolder(singletonSlot("HiringCycle", "HiringForms"), "u1")).toEqual({
      folderId: "hiring-folder",
      viaReceiver: false,
    });
    expect(ensureHiringFolder).toHaveBeenCalledWith("u1");
    expect(ensureRoot).not.toHaveBeenCalled();
  });

  it.each([
    ["Core", "Agreements", "core"],
    ["Mentorship", "MentorNotebooks", "mentorship"],
  ] as const)("falls back to the %s root", async (processType, folderType, key) => {
    vi.mocked(ensureRoot).mockResolvedValue("root-id");
    expect(await resolveFilingFolder(singletonSlot(processType, folderType), "u1")).toEqual({
      folderId: "root-id",
      viaReceiver: false,
    });
    expect(ensureRoot).toHaveBeenCalledWith(key, "u1");
  });

  it("falls back to the workspace top level for the Lab", async () => {
    expect(await resolveFilingFolder(singletonSlot("Lab", "Meetings"), "u1")).toEqual({ folderId: null, viaReceiver: false });
    expect(ensureRoot).not.toHaveBeenCalled();
  });

  describe("ensureLabMeetingsReceiver", () => {
    const tx = { $executeRaw: vi.fn(), page: { findFirst: vi.fn(), update: vi.fn(), create: vi.fn() } };
    const mark = { folderType: "Meetings", processType: "Lab", processId: "lab" };

    beforeEach(() => {
      m.page.findFirst.mockReset().mockResolvedValue(null);
      tx.$executeRaw.mockReset().mockResolvedValue(1);
      tx.page.findFirst.mockReset().mockResolvedValue(null);
      tx.page.update.mockReset().mockResolvedValue({});
      tx.page.create.mockReset().mockResolvedValue({ id: "made" });
      m.$transaction.mockImplementation(async (fn: unknown) => (typeof fn === "function" ? fn(tx) : Promise.all(fn as Promise<unknown>[])));
    });

    it("returns the marked receiver without opening a transaction", async () => {
      m.page.findFirst.mockResolvedValue({ id: "recv" });

      expect(await ensureLabMeetingsReceiver("u1")).toBe("recv");
      expect(m.$transaction).not.toHaveBeenCalled();
    });

    it("makes an open General Meetings folder at the top level and marks it", async () => {
      tx.page.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValueOnce({ position: 6 });

      expect(await ensureLabMeetingsReceiver("u1")).toBe("made");

      expect(tx.page.create).toHaveBeenCalledWith({
        data: {
          workspaceType: "Lab",
          workspaceId: null,
          parentPageId: null,
          title: "Meetings",
          kind: "Folder",
          position: 7,
          createdById: "u1",
          linkAccess: "LabMembers",
          linkPermission: "Edit",
          ...mark,
        },
        select: { id: true },
      });
    });

    it("adopts a live top-level Meetings folder and leaves its sharing alone", async () => {
      tx.page.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "theirs" });

      expect(await ensureLabMeetingsReceiver("u1")).toBe("theirs");

      expect(tx.page.update).toHaveBeenCalledWith({ where: { id: "theirs" }, data: mark });
      expect(tx.page.create).not.toHaveBeenCalled();
    });

    it("only looks for an unmarked, live, top-level General folder to adopt", async () => {
      tx.page.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "theirs" });
      await ensureLabMeetingsReceiver("u1");

      expect(tx.page.findFirst.mock.calls[1]![0].where).toEqual({
        workspaceType: "Lab",
        workspaceId: null,
        parentPageId: null,
        kind: "Folder",
        title: "Meetings",
        archivedAt: null,
        folderType: null,
      });
    });

    it("returns the receiver another request marked while this one waited on the lock", async () => {
      tx.page.findFirst.mockResolvedValueOnce({ id: "raced" });

      expect(await ensureLabMeetingsReceiver("u1")).toBe("raced");
      expect(tx.page.update).not.toHaveBeenCalled();
      expect(tx.page.create).not.toHaveBeenCalled();
    });

    it("takes the lock before deciding", async () => {
      await ensureLabMeetingsReceiver("u1");
      expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    });
  });

  describe("a project with no Meetings receiver", () => {
    const tx = { $queryRaw: vi.fn(), page: { findFirst: vi.fn(), update: vi.fn(), create: vi.fn() } };
    const mark = { folderType: "Meetings", processType: "Project", processId: "p1" };

    beforeEach(() => {
      tx.$queryRaw.mockReset().mockResolvedValue([]);
      tx.page.findFirst.mockReset().mockResolvedValue(null);
      tx.page.update.mockReset().mockResolvedValue({});
      tx.page.create.mockReset().mockResolvedValue({ id: "made" });
      m.$transaction.mockImplementation(async (fn: unknown) => (typeof fn === "function" ? fn(tx) : Promise.all(fn as Promise<unknown>[])));
    });

    it("makes a Meetings folder at the project's top level and marks it as the receiver", async () => {
      tx.page.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValueOnce({ position: 3 });

      expect(await resolveFilingFolder(projectSlot("p1"), "u1")).toEqual({ folderId: "made", viaReceiver: true });

      expect(tx.page.create).toHaveBeenCalledWith({
        data: {
          workspaceType: "Project",
          workspaceId: "p1",
          parentPageId: null,
          title: "Meetings",
          kind: "Folder",
          position: 4,
          createdById: "u1",
          ...mark,
        },
        select: { id: true },
      });
      expect(emit).toHaveBeenCalledExactlyOnceWith(tx, {
        type: "document.created",
        entityId: "made",
        actor: { kind: "system" },
        data: { pageKind: "Folder", workspaceType: "Project", workspaceId: "p1", parentPageId: null },
        request: undefined,
      });
      expect(ensureRoot).not.toHaveBeenCalled();
    });

    it("adopts a live top-level folder already titled Meetings instead of making a second one", async () => {
      tx.page.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "theirs" });

      expect(await resolveFilingFolder(projectSlot("p1"), "u1")).toEqual({ folderId: "theirs", viaReceiver: true });

      expect(tx.page.update).toHaveBeenCalledWith({ where: { id: "theirs" }, data: mark });
      expect(tx.page.create).not.toHaveBeenCalled();
    });

    it("returns the receiver another request marked while this one waited on the lock", async () => {
      tx.page.findFirst.mockResolvedValueOnce({ id: "raced" });

      expect(await resolveFilingFolder(projectSlot("p1"), "u1")).toEqual({ folderId: "raced", viaReceiver: true });

      expect(tx.page.update).not.toHaveBeenCalled();
      expect(tx.page.create).not.toHaveBeenCalled();
    });

    it("locks the project row before deciding", async () => {
      await resolveFilingFolder(projectSlot("p1"), "u1");
      expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    });
  });
});

describe("ensureSubfolder", () => {
  const tx = { $executeRaw: vi.fn(), page: { findFirst: vi.fn(), findUniqueOrThrow: vi.fn(), create: vi.fn() } };

  beforeEach(() => {
    tx.$executeRaw.mockReset().mockResolvedValue(1);
    tx.page.findFirst.mockReset().mockResolvedValue(null);
    tx.page.findUniqueOrThrow.mockReset().mockResolvedValue({ workspaceType: "Lab", workspaceId: null });
    tx.page.create.mockReset().mockResolvedValue({ id: "made" });
    m.$transaction.mockImplementation(async (fn: unknown) => (typeof fn === "function" ? fn(tx) : Promise.all(fn as Promise<unknown>[])));
  });

  it("makes a plain folder that inherits access and sets no scope or receiver marks", async () => {
    tx.page.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ position: 3 });

    expect(await ensureSubfolder("recv", "26F", "u1")).toBe("made");

    expect(tx.page.create).toHaveBeenCalledWith({
      data: {
        workspaceType: "Lab",
        workspaceId: null,
        parentPageId: "recv",
        title: "26F",
        kind: "Folder",
        position: 4,
        createdById: "u1",
        linkAccess: "Inherit",
      },
      select: { id: true },
    });
  });

  it("reuses a live unmarked folder with that title under the parent", async () => {
    tx.page.findFirst.mockResolvedValueOnce({ id: "have" });

    expect(await ensureSubfolder("recv", "26F", "u1")).toBe("have");

    expect(tx.page.create).not.toHaveBeenCalled();
    expect(tx.page.findFirst.mock.calls[0]![0].where).toEqual({
      parentPageId: "recv",
      kind: "Folder",
      title: "26F",
      archivedAt: null,
      folderType: null,
    });
  });

  it("takes a lock keyed on the parent and title before looking", async () => {
    await ensureSubfolder("recv", "26F", "u1");

    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(tx.$executeRaw.mock.calls[0]!.slice(1)).toEqual(["subfolder:recv:26F"]);
  });

  it("starts at position 0 in an empty parent and follows the parent's workspace", async () => {
    tx.page.findUniqueOrThrow.mockResolvedValue({ workspaceType: "Project", workspaceId: "p1" });

    await ensureSubfolder("recv", "26X", "u1");

    expect(tx.page.create.mock.calls[0]![0].data).toMatchObject({
      workspaceType: "Project",
      workspaceId: "p1",
      position: 0,
    });
  });
});
