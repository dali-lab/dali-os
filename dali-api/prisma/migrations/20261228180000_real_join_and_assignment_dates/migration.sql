-- Members and assignments from before DALI OS were imported, so their createdAt was the import day.

-- Every 26S or older assignment was entered by import; a later term's is one only if it was added after the term ended.
UPDATE "ProjectAssignment" pa
SET "createdAt" = t."startDate"
FROM "Term" t
WHERE t."id" = pa."termId"
  AND pa."createdAt" > t."startDate"
  AND (t."startDate" < '2026-04-01' OR pa."createdAt" > t."endDate");

-- A member joined no later than the first term they were on a project or Core.
UPDATE "DALIMember" m
SET "createdAt" = f."startDate"
FROM (
  SELECT a."userId", MIN(t."startDate") AS "startDate"
  FROM (
    SELECT "userId", "termId" FROM "ProjectAssignment"
    UNION ALL
    SELECT "userId", "termId" FROM "CoreAssignment"
  ) a
  JOIN "Term" t ON t."id" = a."termId"
  GROUP BY a."userId"
) f
WHERE f."userId" = m."userId"
  AND f."startDate" < m."createdAt";
