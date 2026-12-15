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

-- A Core row that is someone's only record on a real project keeps the project history as Legacy.
UPDATE "ProjectAssignment" pa
SET "domainId" = 'domain_legacy'
WHERE pa."domainId" = 'domain_core_system'
  AND pa."projectId" <> 'cmpnzz6yq003erhr8kje06odv'
  AND NOT EXISTS (
    SELECT 1 FROM "ProjectAssignment" other
    WHERE other."userId" = pa."userId"
      AND other."projectId" = pa."projectId"
      AND other."termId" = pa."termId"
      AND other.id <> pa.id
  );

DELETE FROM "StaffingAssignment" WHERE "domainId" = 'domain_core_system';

DELETE FROM "ProjectAssignment" WHERE "domainId" = 'domain_core_system';
