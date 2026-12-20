import { describe, expect, it } from "vitest";
import { prisma } from "~/lib/db.server";
import { saveCeEdit, submitReflection } from "~/education/lib/ce-credits.server";
import { makeOffering, makeUser } from "../../../../integration/factories-misc";

async function setup() {
  const user = await makeUser();
  const offering = await makeOffering(user.id);
  const term = await prisma.term.create({
    data: {
      code: "26F",
      year: 2026,
      season: "F",
      sortKey: 20264,
      startDate: new Date("2026-09-14T00:00:00Z"),
      endDate: new Date("2099-12-12T00:00:00Z"),
    },
  });
  const sessions = await Promise.all(
    [1, 2].map((sequence) =>
      prisma.educationSession.create({
        data: { offeringId: offering.id, sequence, datetime: new Date("2026-11-04T18:00:00Z"), endsAt: new Date("2026-11-04T19:00:00Z") },
      }),
    ),
  );
  return { user, term, offering, sessions };
}

async function checkIn(userId: string, termId: string, sessionIds: string[]) {
  for (const sessionId of sessionIds)
    await prisma.cECredit.create({ data: { userId, termId, sessionId } });
}

describe("CE reflections", () => {
  it("keeps one reflection per member per term, updated on resubmit, tied to the offering's first credited session", async () => {
    const { user, term, offering, sessions } = await setup();
    await checkIn(user.id, term.id, sessions.map((s) => s.id));
    const submit = (body: string) => submitReflection({ userId: user.id, termId: term.id, offeringId: offering.id, body });

    expect(await submit("First take")).toEqual({ ok: true });
    expect(await submit("Second take")).toEqual({ ok: true });

    const rows = await prisma.cEReflection.findMany({ where: { userId: user.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ sessionId: sessions[0].id, body: "Second take" });
  });

  it("the (user, term) unique rejects a raw second row", async () => {
    const { user, term, sessions } = await setup();
    const data = { userId: user.id, termId: term.id, sessionId: sessions[0].id, body: "x" };
    await prisma.cEReflection.create({ data });
    await expect(prisma.cEReflection.create({ data })).rejects.toMatchObject({ code: "P2002" });
  });

  it("Core's edit swaps admin-added credits and stores the override in one go", async () => {
    const { user, term, offering, sessions } = await setup();
    const core = await makeUser();
    const edit = (earnedFrom: string, completion: "auto" | "Complete" | "NotComplete", note = "") =>
      saveCeEdit({ userId: user.id, termId: term.id, earnedFrom, completion, note, actorId: core.id });

    expect(await edit(offering.id, "auto", "Paper sign-in")).toEqual({ ok: true });
    expect(
      await prisma.cECredit.findMany({ where: { userId: user.id }, select: { sessionId: true, reason: true } }),
    ).toEqual([{ sessionId: sessions[0].id, reason: "Paper sign-in" }]);

    expect(await edit("admin", "NotComplete", "Blank reflection")).toEqual({ ok: true });
    expect(
      await prisma.cECredit.findMany({ where: { userId: user.id }, select: { sessionId: true } }),
    ).toEqual([{ sessionId: null }]);
    expect(await prisma.cETermOverride.findUnique({ where: { userId_termId: { userId: user.id, termId: term.id } } }))
      .toMatchObject({ completion: "NotComplete", note: "Blank reflection", setById: core.id });

    expect(await edit("none", "auto")).toEqual({ ok: true });
    expect(await prisma.cECredit.count({ where: { userId: user.id } })).toBe(0);
    expect(await prisma.cETermOverride.count({ where: { userId: user.id } })).toBe(0);
  });

  it("Core can't clear a real check-in", async () => {
    const { user, term, sessions } = await setup();
    const core = await makeUser();
    await checkIn(user.id, term.id, [sessions[0].id]);
    const res = await saveCeEdit({
      userId: user.id,
      termId: term.id,
      earnedFrom: "none",
      completion: "auto",
      note: "",
      actorId: core.id,
    });
    expect(res).toMatchObject({ status: 400 });
    expect(await prisma.cECredit.count({ where: { userId: user.id } })).toBe(1);
  });
});
