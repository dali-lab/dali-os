import { expect, it } from "vitest";
import { prisma } from "~/lib/db.server";
import { createForm } from "~/forms/lib/form-page.server";
import { listBindableForms } from "~/forms/lib/form-binding.server";
import { makeUser } from "../../../../integration/factories-misc";

it("lists same-named forms newest first with their own uses and latest question count", async () => {
  const user = await makeUser({ firstName: "Core" });
  const q = (key: string, type = "text") => ({ key, type, required: false, data: { label: key } });
  const make = async (day: string, versions: object[][]) => {
    const form = await createForm({ name: "API Challenge", createdById: user.id });
    await prisma.form.update({ where: { id: form.id }, data: { createdAt: new Date(day) } });
    for (const [i, questions] of versions.entries()) {
      await prisma.formVersion.create({ data: { formId: form.id, versionNumber: i + 1, questions, createdById: user.id } });
    }
    return form.id;
  };
  const current = await make("2026-04-01", [[q("a")]]);
  const ended = await make("2026-04-02", [[q("a")]]);
  const unused = await make("2026-04-03", [[q("a")], [q("a"), q("b"), q("note", "info")]]);
  await make("2026-04-04", []);
  const trashed = await make("2026-04-05", [[q("a")]]);
  await prisma.form.update({ where: { id: trashed }, data: { archivedAt: new Date() } });

  const domain = await prisma.domain.create({ data: { name: "Dev", code: "dev", displayName: "Development" } });
  const cycle = async (name: string, formIds: string[], status: "Open" | "Completed") => {
    const c = await prisma.applicationCycle.create({ data: { name } });
    await prisma.applicationCycleStatusUpdate.create({ data: { applicationCycleId: c.id, newStatus: status, userId: user.id } });
    for (const formId of formIds) {
      await prisma.cycleDomainForm.create({ data: { applicationCycleId: c.id, domainId: domain.id, formId } });
    }
  };
  await cycle("Spring 2026 Hiring", [current, ended], "Completed");
  await cycle("Fall 2026 Hiring", [current], "Open");

  const rows = (await listBindableForms()).map(({ id, usedBy, lastUsedBy, questionCount }) => ({ id, usedBy, lastUsedBy, questionCount }));
  expect(rows).toEqual([
    { id: unused, usedBy: [], lastUsedBy: [], questionCount: 2 },
    { id: ended, usedBy: [], lastUsedBy: ["Spring 2026 Hiring"], questionCount: null },
    { id: current, usedBy: ["Fall 2026 Hiring"], lastUsedBy: ["Spring 2026 Hiring"], questionCount: null },
  ]);
});
