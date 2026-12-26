import { describe, expect, it } from "vitest";
import { prisma } from "~/lib/db.server";
import { makeOffering, makeUser } from "../../../../integration/factories-misc";
import {
  adoptLatestVersion,
  completeSteps,
  discardDraft,
  loadDomainJourneys,
  loadEditorJourney,
  listRevisions,
  loadLearnerJourney,
  publishJourney,
  saveDraft,
  restoreRevision,
  startJourney,
  unpublishJourney,
  type JourneyViewer,
} from "../journeys.server";
import { countReviews, countWaitingReviews, listReviewIds, listWaitingReviews, reviewSubmission, saveMyWork, submitMyWork } from "../studio.server";
import { getJourneyActivity } from "~/education/lib/journey-link.server";
import type { JourneyContent, JourneyModule } from "../types";
import type { StudioLab } from "../studio-types";
import { mod } from "./fixtures";

const page = (id: string): JourneyModule["pages"][number] => ({
  id,
  title: "Read this",
  content: [{ id: `${id}-b`, type: "paragraph", props: {}, content: [{ type: "text", text: "Hello", styles: {} }], children: [] }] as never,
});

const whiteboard = (title: string): StudioLab => ({
  kind: "canvas",
  title,
  brief: "Draw it",
  criteria: [{ id: "c1", label: "Looks right", mode: "mentor" }],
  canvas: { items: [], hotspots: [] },
});

const module_ = (id: string, dependsOn: string[] = [], extra: Partial<JourneyModule> = {}) =>
  mod(id, dependsOn, { summary: "What it is", pages: [page(`${id}-p`)], ...extra });

const FIRST: JourneyContent = {
  title: "Web foundations",
  description: "",
  modules: [module_("a"), module_("b", ["a"], { studio: whiteboard("Sketch") }), module_("c", ["a"])],
};

async function setup() {
  const [author, learner] = await Promise.all([makeUser(), makeUser()]);
  const domain = await prisma.domain.create({ data: { code: `D${author.id.slice(-6)}`, name: "Engineering", displayName: "Engineering" } });
  const row = await prisma.onboardingJourney.create({
    data: {
      domainId: domain.id,
      draft: FIRST as never,
      createdById: author.id,
      collaborators: { create: { userId: author.id, role: "Owner" } },
    },
  });
  const viewer = (id: string): JourneyViewer => ({ id, isCore: false, isInstructor: false, leadDomainIds: [] });
  const version = async () =>
    (await prisma.onboardingJourney.findUniqueOrThrow({ where: { id: row.id }, select: { updatedAt: true } })).updatedAt.toISOString();
  const publish = async (draft: JourneyContent) => publishJourney(viewer(author.id), row.id, draft, await version());
  const save = async (draft: JourneyContent) => saveDraft(viewer(author.id), row.id, draft, await version());
  expect(await publish(FIRST)).toMatchObject({ ok: true, offered: 0 });
  return { author: viewer(author.id), learner: viewer(learner.id), domainId: domain.id, id: row.id, publish, save };
}

const withoutB: JourneyContent = { ...FIRST, modules: [module_("a"), module_("c", ["a"], { title: "Renamed" })] };

describe("editing a live journey", () => {
  it("keeps saved edits out of the live version until they're published", async () => {
    const j = await setup();
    expect(await j.save(withoutB)).toMatchObject({ ok: true });
    const seen = await loadLearnerJourney(j.learner, j.domainId, j.id);
    expect(seen).toMatchObject({ isLive: true });
    expect(seen?.journey.modules.map((m) => m.id)).toEqual(["a", "b", "c"]);
    const editor = await loadEditorJourney(j.author, j.domainId, j.id);
    expect(editor).toMatchObject({ role: "owner", learners: 0, staleDecks: [] });
    expect(editor?.role && editor.draft.modules.map((m) => m.id)).toEqual(["a", "c"]);
  });

  it("refuses an edit from someone who can't edit it", async () => {
    const j = await setup();
    expect(await saveDraft(j.learner, j.id, withoutB, new Date().toISOString())).toMatchObject({ ok: false, status: 404 });
    expect(await publishJourney(j.learner, j.id, withoutB, new Date().toISOString())).toMatchObject({ ok: false, status: 404 });
  });

  it("keeps a learner's version, progress and place when changes are published", async () => {
    const j = await setup();
    await startJourney(j.learner, j.id);
    expect(await completeSteps(j.learner, j.id, ["a"])).toMatchObject({ ok: true });
    expect(await j.publish(withoutB)).toMatchObject({ ok: true, offered: 1 });

    const seen = await loadLearnerJourney(j.learner, j.domainId, j.id);
    expect(seen).toMatchObject({ completed: ["a"], updateAvailable: true });
    expect(seen?.journey.modules.map((m) => m.id)).toEqual(["a", "b", "c"]);
    expect(await completeSteps(j.learner, j.id, ["c"])).toMatchObject({ ok: true, completed: ["a", "c"] });

    const card = (await loadDomainJourneys(j.learner, j.domainId)).published[0];
    expect(card.journey.modules).toHaveLength(3);
  });

  it("gives new learners the new version and leaves them out of the count", async () => {
    const j = await setup();
    await startJourney(j.learner, j.id);
    await j.publish(withoutB);
    const late = { ...j.learner, id: (await makeUser()).id };
    await startJourney(late, j.id);
    const seen = await loadLearnerJourney(late, j.domainId, j.id);
    expect(seen).toMatchObject({ updateAvailable: false });
    expect(seen?.journey.modules.map((m) => m.id)).toEqual(["a", "c"]);
    expect(await j.publish({ ...withoutB, title: "Web basics" })).toMatchObject({ ok: true, offered: 2 });
  });

  it("carries matching progress over when the learner switches", async () => {
    const j = await setup();
    await startJourney(j.learner, j.id);
    await completeSteps(j.learner, j.id, ["a"]);
    await j.publish(withoutB);
    expect(await adoptLatestVersion(j.learner, j.id)).toEqual({ ok: true });
    const seen = await loadLearnerJourney(j.learner, j.domainId, j.id);
    expect(seen).toMatchObject({ completed: ["a"], updateAvailable: false });
    expect(seen?.journey.modules.map((m) => m.id)).toEqual(["a", "c"]);
  });

  it("keeps submitted work in the review queue when its lab is taken out", async () => {
    const j = await setup();
    await startJourney(j.learner, j.id);
    await completeSteps(j.learner, j.id, ["a"]);
    await saveMyWork(j.learner, j.id, "b", { work: { items: [] } });
    expect(await submitMyWork(j.learner, j.id, "b")).toEqual({ ok: true });
    await j.publish(withoutB);

    const waiting = await listWaitingReviews(j.author);
    expect(waiting).toHaveLength(1);
    expect(waiting[0]).toMatchObject({ studio: { title: "Sketch" }, moduleTitle: "Module b" });
    expect(await listReviewIds(j.author, "waiting")).toEqual([waiting[0].submission.id]);
    expect(
      await reviewSubmission(j.author, waiting[0].submission.id, { mentorChecks: { c1: true }, note: "", decision: "approved" }),
    ).toEqual({ ok: true });
    expect(await completeSteps(j.learner, j.id, ["b#lab", "b"])).toMatchObject({ ok: true, completed: ["a", "b#lab", "b"] });
  });

  it("lists the edit history with who made each change", async () => {
    const j = await setup();
    await j.publish(withoutB);
    const result = await listRevisions(j.author, j.id);
    const { firstName, lastName } = await prisma.user.findUniqueOrThrow({ where: { id: j.author.id } });
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    expect(result.revisions.length).toBeGreaterThan(0);
    expect(result.revisions[0]).toMatchObject({ kind: "publish", author: { name: `${firstName} ${lastName}` } });
  });

  it("publishing with nothing changed makes no version and pins nobody", async () => {
    const j = await setup();
    await startJourney(j.learner, j.id);
    const live = (await prisma.onboardingJourney.findUniqueOrThrow({ where: { id: j.id } })).published as unknown as JourneyContent;
    expect(await j.publish(live)).toMatchObject({ ok: true, offered: 0 });
    expect(await prisma.onboardingJourneyVersion.count({ where: { journeyId: j.id } })).toBe(1);
    expect(await prisma.onboardingJourneyProgress.count({ where: { journeyId: j.id, versionId: null } })).toBe(1);
  });

  it("discarding puts the live version back in the draft and leaves learners alone", async () => {
    const j = await setup();
    await startJourney(j.learner, j.id);
    await j.save(withoutB);
    expect(await discardDraft(j.author, j.id)).toMatchObject({ ok: true, deleted: false });
    const editor = await loadEditorJourney(j.author, j.domainId, j.id);
    expect(editor?.role && editor.draft.modules).toHaveLength(3);
    expect(await loadLearnerJourney(j.learner, j.domainId, j.id)).toMatchObject({ updateAvailable: false });
  });

  it("keeps a course's module links until the module is really gone, and counts a student on their own version", async () => {
    const j = await setup();
    const offering = await makeOffering(j.author.id);
    await prisma.educationOffering.update({ where: { id: offering.id }, data: { journeyId: j.id } });
    const session = await prisma.educationSession.create({
      data: { offeringId: offering.id, sequence: 1, datetime: new Date(), endsAt: new Date(), journeyModuleIds: ["b", "c"] },
    });
    await prisma.educationApplication.create({
      data: { offeringId: offering.id, applicantUserId: j.learner.id, status: "Approved" } as never,
    });
    await startJourney(j.learner, j.id);
    await completeSteps(j.learner, j.id, ["a"]);
    const links = async () => (await prisma.educationSession.findUniqueOrThrow({ where: { id: session.id } })).journeyModuleIds;

    await j.save(withoutB);
    expect(await links()).toEqual(["b", "c"]);
    await j.publish(withoutB);
    expect(await links()).toEqual(["c"]);
    expect((await getJourneyActivity(offering.id))?.students[0]).toMatchObject({ done: 1, total: 3 });
  });

  it("shows someone who can't edit it the live title, not the draft's", async () => {
    const j = await setup();
    await j.save({ ...FIRST, title: "Secret draft name" });
    expect(await loadEditorJourney(j.learner, j.domainId, j.id)).toMatchObject({ role: null, title: "Web foundations" });
  });

  it.each(["publish", "unpublish"])("leaves a student's last activity alone on %s", async (how) => {
    const j = await setup();
    const offering = await makeOffering(j.author.id);
    await prisma.educationOffering.update({ where: { id: offering.id }, data: { journeyId: j.id } });
    await prisma.educationApplication.create({
      data: { offeringId: offering.id, applicantUserId: j.learner.id, status: "Approved" } as never,
    });
    await startJourney(j.learner, j.id);
    await prisma.$executeRaw`UPDATE "OnboardingJourneyProgress" SET "updatedAt" = now() - interval '21 days' WHERE "journeyId" = ${j.id}`;
    const before = (await getJourneyActivity(offering.id))?.students[0].lastActiveAt;
    if (how === "publish") await j.publish(withoutB);
    else await unpublishJourney(j.author, j.id);
    const progress = await prisma.onboardingJourneyProgress.findFirstOrThrow({ where: { journeyId: j.id } });
    expect(progress.versionId).not.toBeNull();
    expect((await getJourneyActivity(offering.id))?.students[0].lastActiveAt).toEqual(before);
  });

  it("keeps discarded edits in the history, so they can be brought back", async () => {
    const j = await setup();
    const withX = { ...FIRST, modules: [...FIRST.modules, module_("x")] };
    await j.save(withX);
    await discardDraft(j.author, j.id);
    await j.save({ ...FIRST, title: "Something else" });
    const history = await listRevisions(j.author, j.id);
    if (!history.ok) throw new Error(history.error);
    expect(history.revisions.map((r) => r.kind)).toEqual(["edit", "restore", "edit", "publish"]);
    expect(await restoreRevision(j.author, j.id, history.revisions[2].id)).toMatchObject({ ok: true });
    const editor = await loadEditorJourney(j.author, j.domainId, j.id);
    expect(editor?.role && editor.draft.modules.map((m) => m.id)).toEqual(["a", "b", "c", "x"]);
  });

  it("says a journey was published before once it's taken down, and discarding goes back to that version", async () => {
    const j = await setup();
    await unpublishJourney(j.author, j.id);
    await j.save({ ...FIRST, title: "Rework" });
    expect(await loadEditorJourney(j.author, j.domainId, j.id)).toMatchObject({ published: null, everPublished: true });
    expect(await discardDraft(j.author, j.id)).toMatchObject({ ok: true, deleted: false });
    expect(await loadEditorJourney(j.author, j.domainId, j.id)).toMatchObject({ draft: { title: "Web foundations" } });
  });

  it("stops counting a waiting review once the learner's version has no such lab", async () => {
    const j = await setup();
    await startJourney(j.learner, j.id);
    await completeSteps(j.learner, j.id, ["a"]);
    await saveMyWork(j.learner, j.id, "b", { work: { items: [] } });
    await submitMyWork(j.learner, j.id, "b");
    expect(await countWaitingReviews(j.author)).toBe(1);
    await j.publish(withoutB);
    await adoptLatestVersion(j.learner, j.id);
    expect(await listWaitingReviews(j.author)).toEqual([]);
    expect(await countWaitingReviews(j.author)).toBe(0);
    expect(await countReviews(j.author)).toEqual({ waiting: 0, reviewed: 0 });
  });
});
