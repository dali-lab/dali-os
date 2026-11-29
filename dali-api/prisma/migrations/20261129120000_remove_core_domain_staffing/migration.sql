-- Core membership lives in CoreAssignment; project and staffing rows on the system Core domain duplicate it.
INSERT INTO "CoreAssignment" ("id", "userId", "termId", "leadTitle", "backfilled")
SELECT gen_random_uuid()::text, pa."userId", pa."termId", NULL, false
FROM (
  SELECT DISTINCT "userId", "termId"
  FROM "ProjectAssignment"
  WHERE "domainId" = 'domain_core_system'
) pa
WHERE NOT EXISTS (
  SELECT 1 FROM "CoreAssignment" ca
  WHERE ca."userId" = pa."userId" AND ca."termId" = pa."termId"
);

DELETE FROM "StaffingAssignment" WHERE "domainId" = 'domain_core_system';

DELETE FROM "ProjectAssignment" WHERE "domainId" = 'domain_core_system';
