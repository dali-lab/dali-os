/*
  Warnings:

  - You are about to drop the `EducationMilestone` table. All the data in the table will be lost.
  - You are about to drop the `EducationPeriod` table. All the data in the table will be lost.
  - You are about to drop the `EducationTask` table. All the data in the table will be lost.
  - You are about to drop the `EducationTaskboardSettings` table. All the data in the table will be lost.

  The Education taskboard now runs on Task and Epic (see 20261202100100_education_board_copy).
*/

-- Re-run the 20261202100100 copy: tasks made on the old board after it ran would otherwise be dropped.
INSERT INTO "Project" ("id", "name", "kind", "sprintAnchor")
SELECT 'education-board', 'Education', 'EducationBoard', 'None'
WHERE NOT EXISTS (SELECT 1 FROM "Project" WHERE "kind" = 'EducationBoard');

UPDATE "Project" SET "sprintAnchor" = 'None' WHERE "kind" = 'EducationBoard' AND "sprintAnchor" <> 'None';

WITH board AS (
  SELECT "id" FROM "Project" WHERE "kind" = 'EducationBoard' LIMIT 1
),
copied AS (
  INSERT INTO "Task" (
    "id", "projectId", "title", "description", "status", "position", "dueAt", "dueAtDefault",
    "completedAt", "sprintStartsOn", "offeringId", "createdById", "createdAt", "updatedAt", "activityAt"
  )
  SELECT
    t."id",
    board."id",
    t."title",
    t."description",
    CASE t."status"::text
      WHEN 'Doing' THEN 'InProgress'
      ELSE t."status"::text
    END::"TaskStatus",
    (COALESCE((SELECT max(x."position") FROM "Task" x WHERE x."projectId" = board."id"), -1)
      + row_number() OVER (PARTITION BY t."status" ORDER BY t."position", t."createdAt", t."id"))::int,
    (p."startDate"::date + ((t."week" - 1) * 7 + t."weekday"))::timestamp,
    false,
    CASE WHEN t."status" = 'Done' THEN COALESCE(t."completedAt", t."updatedAt") ELSE NULL END,
    NULL,
    NULL,
    t."createdById",
    t."createdAt",
    t."updatedAt",
    t."updatedAt"
  FROM "EducationTask" t
  JOIN "EducationPeriod" p ON p."id" = t."periodId"
  CROSS JOIN board
  ON CONFLICT ("id") DO NOTHING
  RETURNING "id"
)
INSERT INTO "TaskAssignee" ("taskId", "userId")
SELECT DISTINCT et."id", u."id"
FROM "EducationTask" et
JOIN copied c ON c."id" = et."id"
CROSS JOIN LATERAL unnest(et."assigneeIds") AS a("userId")
JOIN "User" u ON u."id" = a."userId"
ON CONFLICT DO NOTHING;

-- DropForeignKey
ALTER TABLE "EducationPeriod" DROP CONSTRAINT "EducationPeriod_termId_fkey";

-- DropForeignKey
ALTER TABLE "EducationMilestone" DROP CONSTRAINT "EducationMilestone_periodId_fkey";

-- DropForeignKey
ALTER TABLE "EducationTask" DROP CONSTRAINT "EducationTask_periodId_fkey";

-- DropForeignKey
ALTER TABLE "EducationTask" DROP CONSTRAINT "EducationTask_milestoneId_fkey";

-- DropForeignKey
ALTER TABLE "EducationTask" DROP CONSTRAINT "EducationTask_createdById_fkey";

-- DropTable
DROP TABLE "EducationPeriod";

-- DropTable
DROP TABLE "EducationMilestone";

-- DropTable
DROP TABLE "EducationTask";

-- DropTable
DROP TABLE "EducationTaskboardSettings";

-- DropEnum
DROP TYPE "EducationPeriodKind";

-- DropEnum
DROP TYPE "EducationTaskStatus";
