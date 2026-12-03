-- Read-only. Run against staging and prod before the Education board migration.
SELECT 'EducationTask' AS what, count(*) AS n FROM "EducationTask"
UNION ALL SELECT 'EducationTask Backlog', count(*) FROM "EducationTask" WHERE "status" = 'Backlog'
UNION ALL SELECT 'EducationTask Todo', count(*) FROM "EducationTask" WHERE "status" = 'Todo'
UNION ALL SELECT 'EducationTask Doing', count(*) FROM "EducationTask" WHERE "status" = 'Doing'
UNION ALL SELECT 'EducationTask Done', count(*) FROM "EducationTask" WHERE "status" = 'Done'
UNION ALL SELECT 'EducationTask Done without completedAt', count(*) FROM "EducationTask" WHERE "status" = 'Done' AND "completedAt" IS NULL
UNION ALL SELECT 'EducationTask on a non-Term period', count(*) FROM "EducationTask" t JOIN "EducationPeriod" p ON p."id" = t."periodId" WHERE p."kind" <> 'Term'
UNION ALL SELECT 'EducationTask with dangling assignee ids', count(*) FROM "EducationTask" t WHERE EXISTS (SELECT 1 FROM unnest(t."assigneeIds") a(id) WHERE NOT EXISTS (SELECT 1 FROM "User" u WHERE u."id" = a.id))
UNION ALL SELECT 'EducationTask linked to a milestone (milestone not converted)', count(*) FROM "EducationTask" WHERE "milestoneId" IS NOT NULL
UNION ALL SELECT 'EducationMilestone', count(*) FROM "EducationMilestone"
UNION ALL SELECT 'EducationPeriod', count(*) FROM "EducationPeriod"
UNION ALL SELECT 'EducationPeriod Term', count(*) FROM "EducationPeriod" WHERE "kind" = 'Term'
UNION ALL SELECT 'EducationPeriod Interim', count(*) FROM "EducationPeriod" WHERE "kind" = 'Interim'
UNION ALL SELECT 'EducationPeriod Custom', count(*) FROM "EducationPeriod" WHERE "kind" = 'Custom'
UNION ALL SELECT 'Education board projects already present', count(*) FROM "Project" WHERE "kind"::text = 'EducationBoard';
