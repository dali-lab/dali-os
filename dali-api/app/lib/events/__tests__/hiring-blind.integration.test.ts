import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "~/lib/db.server";
import { submitApplication } from "~/hiring/lib/application-status.server";
import { runEventsDispatch } from "../dispatch.server";
import { listEvents } from "../list.server";

let ids: { applicant: string; reviewer: string; cycle: string; eng: string; design: string };

const read = async (userId: string) => {
  const { events } = await listEvents({
    viewer: { userId },
    after: "0",
    types: ["hiring.application.submitted"],
    request: new Request("http://localhost/x"),
  });
  return events.map((e) => ({ actor: e.actor.id, domainIds: (e.data as { domainIds: string[] }).domainIds }));
};

beforeEach(async () => {
  const person = async (firstName: string) =>
    (await prisma.user.create({ data: { firstName, lastName: "Person", dartmouthEmail: `${firstName}@example.edu` } })).id;
  const [applicant, reviewer] = [await person("alma"), await person("rhea")];
  await prisma.dALIMember.create({ data: { userId: reviewer } });
  const domain = async (code: string) =>
    (await prisma.domain.create({ data: { name: code, code, displayName: code } })).id;
  const [eng, design] = [await domain("eng"), await domain("des")];
  const cycle = await prisma.applicationCycle.create({
    data: {
      name: "Fall hiring",
      anonymizeReview: true,
      statusUpdates: { create: { newStatus: "UnderReview", userId: reviewer } },
      domains: { create: [eng, design].map((domainId) => ({ domainId, isReady: true })) },
    },
  });
  await prisma.cycleReviewer.create({ data: { userId: reviewer, applicationCycleId: cycle.id, domainId: eng } });
  const document = await prisma.signingDocument.create({
    data: { name: "Confidentiality", slug: "confidentiality", gateScope: "HiringCycle" },
  });
  const version = await prisma.signingDocumentVersion.create({
    data: { documentId: document.id, versionNumber: 1, body: {}, roles: ["member"], createdById: reviewer },
  });
  const binding = await prisma.signingBinding.create({
    data: { documentId: document.id, versionId: version.id, cycleId: cycle.id, scopeKey: `cycle:${cycle.id}` },
  });
  await prisma.signingSignature.create({
    data: { bindingId: binding.id, versionId: version.id, signerUserId: reviewer, roleKey: "member", typedName: "Rhea Person", fieldValues: {} },
  });
  const application = await prisma.application.create({
    data: {
      userId: applicant,
      applicationCycleId: cycle.id,
      answers: {},
      domainApplications: { create: [eng, design].map((domainId) => ({ domainId, answers: {}, selected: true, submittedAt: new Date() })) },
    },
  });
  await submitApplication({ applicationId: application.id, cycleId: cycle.id, userId: applicant, domainIds: [eng, design] });
  await runEventsDispatch({ now: new Date(), lastSuccessAt: null, settings: { retentionDays: 30 } });
  ids = { applicant, reviewer, cycle: cycle.id, eng, design };
});

describe("an application submitted during blind review", () => {
  it("doesn't tell its reviewer who applied or where else, until the cycle is named", async () => {
    expect(await read(ids.reviewer)).toEqual([{ actor: null, domainIds: [ids.eng] }]);
    expect(await read(ids.applicant)).toEqual([{ actor: ids.applicant, domainIds: [ids.eng, ids.design] }]);

    await prisma.applicationCycle.update({ where: { id: ids.cycle }, data: { anonymizeReview: false } });
    expect(await read(ids.reviewer)).toEqual([{ actor: ids.applicant, domainIds: [ids.eng, ids.design] }]);
  });
});
