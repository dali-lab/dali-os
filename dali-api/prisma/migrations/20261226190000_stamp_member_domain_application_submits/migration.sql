-- Member cycles never recorded when each domain was sent. In a Students cycle a domain
-- without submittedAt really is unsent, so those rows are left alone.
UPDATE "DomainApplication" da
SET "submittedAt" = s."firstSubmittedAt"
FROM (
  SELECT "applicationId", MIN("createdAt") AS "firstSubmittedAt"
  FROM "ApplicationStatusUpdate"
  WHERE "newStatus" = 'Submitted'
  GROUP BY "applicationId"
) s, "Application" a, "ApplicationCycle" c
WHERE da."applicationId" = s."applicationId"
  AND a."id" = da."applicationId"
  AND c."id" = a."applicationCycleId"
  AND c."applicants" <> 'Students'
  AND da."selected"
  AND da."submittedAt" IS NULL;
