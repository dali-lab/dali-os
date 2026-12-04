import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit, type EventTx } from "~/lib/events/emit.server";
import { createPartnerContact, updatePartnerContact, upsertPartnerContactByEmail } from "../partner-contact-records.server";

const db = prisma as any;
const request = new Request("http://x");
const tx = {
  partnerContact: { create: vi.fn(), update: vi.fn() },
} as unknown as EventTx & { partnerContact: Record<string, ReturnType<typeof vi.fn>> };

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (t: unknown) => unknown) => fn(db));
  db.partnerContact = {
    create: vi.fn().mockResolvedValue({ id: "c1", name: "Jo" }),
    update: vi.fn(),
    findUnique: vi.fn().mockResolvedValue(null),
  };
  tx.partnerContact.create.mockResolvedValue({ id: "c2", name: "Jo" });
});

describe("createPartnerContact", () => {
  it("creates the contact and emits created with the entry point", async () => {
    expect(await createPartnerContact({ name: "Jo", email: "jo@a.org" }, { actorUserId: "u1", via: "directory", request })).toEqual({
      id: "c1",
      name: "Jo",
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "partner.contact.created",
      entityId: "c1",
      actor: { kind: "member", userId: "u1" },
      data: { via: "directory" },
      request,
    });
  });

  it("emits as the system without an actor, and uses a passed tx", async () => {
    await createPartnerContact({ name: "Jo", email: "jo@a.org" }, { actorUserId: null }, tx);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledExactlyOnceWith(tx, expect.objectContaining({ actor: { kind: "system" }, data: {} }));
  });

  it("emits nothing when the create throws", async () => {
    db.partnerContact.create.mockRejectedValue({ code: "P2002" });
    await expect(createPartnerContact({ name: "Jo", email: "jo@a.org" }, { actorUserId: "u1" })).rejects.toMatchObject({ code: "P2002" });
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("updatePartnerContact", () => {
  it("updates and emits the changed field names", async () => {
    await updatePartnerContact("c1", { name: "Jo", title: null }, { actorUserId: "u1", request });
    expect(db.partnerContact.update).toHaveBeenCalledWith({ where: { id: "c1" }, data: { name: "Jo", title: null } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "partner.contact.updated",
      entityId: "c1",
      actor: { kind: "member", userId: "u1" },
      data: { fields: ["name", "title"] },
      request,
    });
  });

  it("emits nothing when the update throws", async () => {
    db.partnerContact.update.mockRejectedValue(new Error("boom"));
    await expect(updatePartnerContact("c1", { name: "Jo" }, { actorUserId: "u1" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("upsertPartnerContactByEmail", () => {
  it("creates a missing contact", async () => {
    expect(await upsertPartnerContactByEmail({ email: "jo@a.org", create: { name: "Jo" } }, { actorUserId: "u1" })).toEqual({ id: "c1", name: "Jo" });
    expect(db.partnerContact.create).toHaveBeenCalledWith({ data: { email: "jo@a.org", name: "Jo" }, select: { id: true, name: true } });
  });

  it("updates only what changed on an existing contact", async () => {
    db.partnerContact.findUnique.mockResolvedValue({ id: "c1", name: "Jo", userId: null });
    await upsertPartnerContactByEmail(
      { email: "jo@a.org", create: { name: "Jo" }, update: { name: "Jo", userId: "u9" } },
      { actorUserId: "u1" },
    );
    expect(db.partnerContact.update).toHaveBeenCalledWith({ where: { id: "c1" }, data: { userId: "u9" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, expect.objectContaining({ data: { fields: ["userId"] } }));
  });

  it("does nothing when the existing contact already matches", async () => {
    db.partnerContact.findUnique.mockResolvedValue({ id: "c1", name: "Jo", userId: "u9" });
    expect(
      await upsertPartnerContactByEmail({ email: "jo@a.org", create: { name: "Jo" }, update: { name: "Jo", userId: "u9" } }, { actorUserId: "u1" }),
    ).toEqual({ id: "c1" });
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});
