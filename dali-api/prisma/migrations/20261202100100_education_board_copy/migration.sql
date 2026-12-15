-- The Education taskboard moves onto the shared task system. The old tables stay
-- until the cleanup release; EducationMilestone rows are not converted.

CREATE UNIQUE INDEX IF NOT EXISTS "Project_one_education_board" ON "Project" ("kind") WHERE "kind" = 'EducationBoard';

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
    (row_number() OVER (PARTITION BY t."status" ORDER BY t."position", t."createdAt", t."id") - 1)::int,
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
