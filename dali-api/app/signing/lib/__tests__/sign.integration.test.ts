import { describe, expect, it, vi } from "vitest";

const { sendSignatureReceipt } = vi.hoisted(() => ({ sendSignatureReceipt: vi.fn(async () => undefined) }));
vi.mock("../notify.server", () => ({ sendSignatureReceipt }));
const { invalidateLayoutCache } = vi.hoisted(() => ({ invalidateLayoutCache: vi.fn() }));
vi.mock("~/lib/layout-cache.server", () => ({ invalidateLayoutCache }));

import { prisma } from "~/lib/db.server";
import { recordSignature } from "../sign.server";

const field = (fieldId: string, role: string, type = "textField") => ({
  type,
  props: { fieldId, role, required: false },
});
const BODY = [
  {
    id: "p1",
    type: "paragraph",
    props: {},
    content: [field("f-note", "member"), field("f-mentee", "mentee"), field("f-admin", "supervisor", "adminSignatureField")],
    children: [],
  },
];

const request = new Request("http://localhost/sign", { headers: { "user-agent": "vitest" } });

async function seed() {
  const author = await prisma.user.create({ data: { firstName: "Grace", lastName: "Hopper" } });
  const ada = await prisma.user.create({ data: { firstName: "Ada", lastName: "Lovelace" } });
  const alan = await prisma.user.create({ data: { firstName: "Alan", lastName: "Turing" } });
  const document = await prisma.signingDocument.create({ data: { name: "Member agreement", slug: "member-agreement" } });
  const version = await prisma.signingDocumentVersion.create({
    data: {
      documentId: document.id,
      versionNumber: 1,
      body: BODY,
      roles: ["member", "mentee", "supervisor"],
      publishedAt: new Date("2026-09-01"),
      createdById: author.id,
    },
  });
  const binding = await prisma.signingBinding.create({
    data: { documentId: document.id, versionId: version.id, scopeKey: "lab" },
  });
  return { author, ada, alan, binding, document, version };
}

describe("recordSignature (real database)", () => {
  it("writes one signature row pinned to the binding's version, with a typed name fallback", async () => {
    const s = await seed();

    const res = await recordSignature({ bindingId: s.binding.id, signerUserId: s.ada.id, fieldValues: {}, request });

    expect(res).toEqual({ ok: true });
    const rows = await prisma.signingSignature.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      bindingId: s.binding.id,
      versionId: s.version.id,
      signerUserId: s.ada.id,
      roleKey: "member",
      typedName: "Ada Lovelace",
      userAgent: "vitest",
    });
  });

  it("concurrent signs by the same signer and role leave exactly one row", async () => {
    const s = await seed();

    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        recordSignature({ bindingId: s.binding.id, signerUserId: s.ada.id, fieldValues: {}, request }),
      ),
    );

    expect(results.every((r) => r.ok)).toBe(true);
    expect(await prisma.signingSignature.count({ where: { signerUserId: s.ada.id, roleKey: "member" } })).toBe(1);
  });

  it("signing again refreshes the existing row rather than adding another", async () => {
    const s = await seed();
    await recordSignature({ bindingId: s.binding.id, signerUserId: s.ada.id, fieldValues: {}, request });
    const first = await prisma.signingSignature.findFirstOrThrow();

    await recordSignature({ bindingId: s.binding.id, signerUserId: s.ada.id, fieldValues: { "f-note": "x" }, request });

    const rows = await prisma.signingSignature.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(first.id);
    expect(rows[0].fieldValues).toEqual({ "f-note": "x" });
  });

  it("different roles for one signer, and different signers, each get their own row", async () => {
    const s = await seed();

    await Promise.all([
      recordSignature({ bindingId: s.binding.id, signerUserId: s.ada.id, fieldValues: {}, request }),
      recordSignature({ bindingId: s.binding.id, signerUserId: s.ada.id, roleKey: "mentee", fieldValues: {}, request }),
      recordSignature({ bindingId: s.binding.id, signerUserId: s.alan.id, fieldValues: {}, request }),
    ]);

    const rows = await prisma.signingSignature.findMany({ orderBy: [{ signerUserId: "asc" }, { roleKey: "asc" }] });
    expect(rows.map((r) => `${r.signerUserId === s.ada.id ? "ada" : "alan"}:${r.roleKey}`).sort()).toEqual([
      "ada:member",
      "ada:mentee",
      "alan:member",
    ]);
  });

  it("the database itself rejects a second row for the same binding, signer, role and version", async () => {
    const s = await seed();
    const data = {
      bindingId: s.binding.id,
      versionId: s.version.id,
      signerUserId: s.ada.id,
      roleKey: "member",
      typedName: "Ada Lovelace",
      fieldValues: {},
    };
    await prisma.signingSignature.create({ data });

    await expect(prisma.signingSignature.create({ data })).rejects.toMatchObject({ code: "P2002" });
  });

  it("stores only the signer's own role's fields, never another party's or the supervisor's", async () => {
    const s = await seed();

    await recordSignature({
      bindingId: s.binding.id,
      signerUserId: s.ada.id,
      roleKey: "mentee",
      fieldValues: { "f-note": "forged mentor value", "f-mentee": "Ada", "f-admin": "forged" },
      request,
    });

    const row = await prisma.signingSignature.findFirstOrThrow();
    expect(row.fieldValues).toEqual({ "f-mentee": "Ada" });
    expect(JSON.stringify(row.frozenBody)).not.toContain("forged");
  });

  it("signing a newer version keeps the earlier signed copy", async () => {
    const s = await seed();
    await recordSignature({ bindingId: s.binding.id, signerUserId: s.ada.id, fieldValues: { "f-note": "v1" }, request });
    const v2 = await prisma.signingDocumentVersion.create({
      data: {
        documentId: s.document.id,
        versionNumber: 2,
        body: BODY,
        roles: ["member"],
        publishedAt: new Date("2026-10-01"),
        createdById: s.author.id,
      },
    });
    await prisma.signingBinding.update({ where: { id: s.binding.id }, data: { versionId: v2.id } });

    await recordSignature({ bindingId: s.binding.id, signerUserId: s.ada.id, fieldValues: { "f-note": "v2" }, request });

    const rows = await prisma.signingSignature.findMany({ orderBy: { signedAt: "asc" } });
    expect(rows.map((r) => [r.versionId, r.fieldValues])).toEqual([
      [s.version.id, { "f-note": "v1" }],
      [v2.id, { "f-note": "v2" }],
    ]);
  });

  it("a binding that carries signatures can't be deleted", async () => {
    const s = await seed();
    await recordSignature({ bindingId: s.binding.id, signerUserId: s.ada.id, fieldValues: {}, request });

    await expect(prisma.signingBinding.delete({ where: { id: s.binding.id } })).rejects.toMatchObject({ code: "P2003" });
    expect(await prisma.signingSignature.count()).toBe(1);
  });
});

describe("recordSignature events (real database)", () => {
  it("writes the signature, one event and its audit row together, attributed to the signer", async () => {
    const s = await seed();
    await recordSignature({ bindingId: s.binding.id, signerUserId: s.ada.id, fieldValues: {}, request });

    const [signature] = await prisma.signingSignature.findMany();
    const events = await prisma.event.findMany({ where: { type: "signing.signature.recorded" } });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      entityType: "SigningSignature",
      entityId: signature!.id,
      actorId: s.ada.id,
      data: { bindingId: s.binding.id, versionId: s.version.id, roleKey: "member" },
    });
    const audit = await prisma.auditLog.findMany({ where: { action: "signing.sign" } });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ userId: s.ada.id, targetId: s.binding.id });
  });
});

describe("recordSignature mentee gates (real database)", () => {
  async function seedCountersign(requiresMenteeCountersign: boolean) {
    const { ada, alan, binding, document } = await seed();
    const term = await prisma.term.create({
      data: { code: "26F", year: 2026, season: "F", sortKey: 20264, startDate: new Date("2026-09-10"), endDate: new Date("2026-11-20") },
    });
    const project = await prisma.project.create({ data: { name: "Apollo" } });
    const domain = await prisma.domain.create({ data: { name: "PM", code: "PM", displayName: "Product" } });
    await prisma.signingDocument.update({ where: { id: document.id }, data: { requiresMenteeCountersign } });
    await prisma.signingBinding.update({ where: { id: binding.id }, data: { termId: term.id } });
    await prisma.mentorshipPair.create({ data: { mentorUserId: ada.id, menteeUserId: alan.id, termId: term.id, projectId: project.id, domainId: domain.id } });
    return { ada, alan, binding };
  }

  const settle = () => new Promise((r) => setTimeout(r, 50));

  it("re-checks the mentee's gate once their mentor signs a countersigned agreement", async () => {
    invalidateLayoutCache.mockClear();
    const { ada, alan, binding } = await seedCountersign(true);
    expect(await recordSignature({ bindingId: binding.id, signerUserId: ada.id, fieldValues: {}, request })).toEqual({ ok: true });
    await settle();
    expect(invalidateLayoutCache).toHaveBeenCalledWith("gates", [alan.id]);
  });

  it("leaves gates alone for an agreement without a mentee countersignature", async () => {
    invalidateLayoutCache.mockClear();
    const { ada, binding } = await seedCountersign(false);
    await recordSignature({ bindingId: binding.id, signerUserId: ada.id, fieldValues: {}, request });
    await settle();
    expect(invalidateLayoutCache).not.toHaveBeenCalled();
  });

  it("leaves gates alone when the mentee countersigns", async () => {
    invalidateLayoutCache.mockClear();
    const { alan, binding } = await seedCountersign(true);
    await recordSignature({ bindingId: binding.id, signerUserId: alan.id, roleKey: "mentee", fieldValues: {}, request });
    await settle();
    expect(invalidateLayoutCache).not.toHaveBeenCalled();
  });

  it("keeps the mentor's and the mentee's names on both saved copies", async () => {
    const { ada, alan, binding } = await seedCountersign(true);
    const variable = (name: string) => ({ type: "variable", props: { name, value: "" } });
    await prisma.signingDocumentVersion.updateMany({
      data: {
        body: [{ id: "p1", type: "paragraph", props: {}, content: [variable("memberName"), variable("menteeName")], children: [] }],
      },
    });

    await recordSignature({ bindingId: binding.id, signerUserId: ada.id, fieldValues: {}, request });
    await recordSignature({ bindingId: binding.id, signerUserId: alan.id, roleKey: "mentee", fieldValues: {}, request });

    const rows = await prisma.signingSignature.findMany({ orderBy: { signedAt: "asc" } });
    expect(rows.map((r) => r.roleKey)).toEqual(["member", "mentee"]);
    for (const row of rows) {
      const [block] = row.frozenBody as { content: { props: { value: string } }[] }[];
      expect(block.content.map((c) => c.props.value)).toEqual(["Ada Lovelace", "Alan Turing"]);
    }
  });
});
