import { describe, it, expect, beforeEach, vi } from "vitest";

const h = vi.hoisted(() => ({
  binding: null as unknown,
  mineSig: null as null | { frozenBody: unknown; versionId: string },
  pairs: [] as { menteeUserId?: string; mentorUserId?: string }[],
  counterSig: null as null | { fieldValues: unknown },
}));

vi.mock("~/lib/db.server", () => ({
  prisma: {
    signingBinding: { findUnique: vi.fn(async () => h.binding) },
    signingSignature: {
      findFirst: vi.fn(async (args: { where: { signerUserId: unknown } }) =>
        typeof args.where.signerUserId === "string" ? h.mineSig : h.counterSig,
      ),
    },
    mentorshipPair: { findMany: vi.fn(async () => h.pairs) },
  },
}));

import { prisma } from "~/lib/db.server";
import { getSignedCopyBody, getSignedCopyBodyForSignature } from "~/signing/lib/state.server";

// A body with a filled member signature and an empty mentee signature — the
// shape of a mentor's frozen copy before the mentee has countersigned.
function mentorFrozenBody() {
  return [
    {
      type: "paragraph",
      content: [
        { type: "signatureField", props: { fieldId: "f-mentor", role: "member", value: "Alice Mentor" } },
        { type: "signatureField", props: { fieldId: "f-mentee", role: "mentee", value: "" } },
      ],
    },
  ];
}

function fieldValue(body: unknown, fieldId: string): string {
  const inline = (body as { content: { props?: { fieldId?: string; value?: string } }[] }[])[0].content.find(
    (n) => n.props?.fieldId === fieldId,
  );
  return inline?.props?.value ?? "";
}

beforeEach(() => {
  h.binding = { versionId: "v1", termId: "t1", version: { body: mentorFrozenBody() } };
  h.mineSig = { frozenBody: mentorFrozenBody(), versionId: "v1" };
  vi.mocked(prisma.signingSignature.findFirst).mockClear();
  h.pairs = [{ menteeUserId: "bob" }];
  h.counterSig = { fieldValues: { "f-mentee": "Bob Mentee" } };
});

describe("getSignedCopyBody", () => {
  it("overlays the mentee's countersignature onto the mentor's copy", async () => {
    const body = await getSignedCopyBody("b1", "alice", "member");
    expect(fieldValue(body, "f-mentor")).toBe("Alice Mentor"); // signer's own field untouched
    expect(fieldValue(body, "f-mentee")).toBe("Bob Mentee"); // counterpart filled in
  });

  it("leaves the counterpart line blank when the other party hasn't signed", async () => {
    h.counterSig = null;
    const body = await getSignedCopyBody("b1", "alice", "member");
    expect(fieldValue(body, "f-mentee")).toBe("");
  });

  it("returns the signer's snapshot unchanged when there is no mentorship pairing", async () => {
    h.pairs = [];
    const body = await getSignedCopyBody("b1", "alice", "member");
    expect(fieldValue(body, "f-mentee")).toBe("");
  });

  it("returns null when the binding is gone", async () => {
    h.binding = null;
    expect(await getSignedCopyBody("missing", "alice", "member")).toBeNull();
  });

  // Multiple mentees on one shared binding: a mentor's copy can be composed for a
  // SPECIFIC mentee (so each mentee's countersignature reaches the mentor),
  // rather than always the earliest.
  it("overlays a specific counterpart when counterpartUserId is given", async () => {
    h.pairs = [{ menteeUserId: "bob" }, { menteeUserId: "carol" }];
    h.counterSig = { fieldValues: { "f-mentee": "Carol Mentee" } };
    const body = await getSignedCopyBody("b1", "alice", "member", "carol");
    expect(fieldValue(body, "f-mentee")).toBe("Carol Mentee");
  });

  it("returns the base copy when the requested counterpart isn't a real pair", async () => {
    h.pairs = [{ menteeUserId: "bob" }];
    const body = await getSignedCopyBody("b1", "alice", "member", "stranger");
    expect(fieldValue(body, "f-mentee")).toBe(""); // never overlays a non-pair
  });

  it("overlays the counterpart's signature on the version the signer signed, not the newer one in force", async () => {
    h.binding = { versionId: "v2", termId: "t1", version: { body: [] } };
    h.mineSig = { frozenBody: mentorFrozenBody(), versionId: "v1" };
    await getSignedCopyBody("b1", "alice", "member");
    const counterQuery = vi
      .mocked(prisma.signingSignature.findFirst)
      .mock.calls.map((c) => c[0] as { where: { signerUserId: unknown; versionId?: string } })
      .find((a) => typeof a.where.signerUserId !== "string");
    expect(counterQuery?.where.versionId).toBe("v1");
  });
});

describe("getSignedCopyBodyForSignature", () => {
  it("composes the co-signed copy for one specific signature", async () => {
    const body = await getSignedCopyBodyForSignature({
      bindingId: "b1",
      signerUserId: "alice",
      roleKey: "member",
      versionId: "v1",
      frozenBody: mentorFrozenBody(),
      binding: { termId: "t1" },
      version: { body: [] },
    });
    expect(fieldValue(body, "f-mentor")).toBe("Alice Mentor");
    expect(fieldValue(body, "f-mentee")).toBe("Bob Mentee");
  });

  it("returns the frozen body unchanged for a supervisor signature", async () => {
    const frozen = mentorFrozenBody();
    const body = await getSignedCopyBodyForSignature({
      bindingId: "b1",
      signerUserId: "staff",
      roleKey: "supervisor",
      versionId: "v1",
      frozenBody: frozen,
      binding: { termId: "t1" },
      version: { body: [] },
    });
    expect(body).toBe(frozen);
  });
});
