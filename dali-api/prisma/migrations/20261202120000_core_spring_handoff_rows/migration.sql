-- The current Core cohort serves through the next Spring as the handoff, which the Core title writers now record.
INSERT INTO "CoreAssignment" ("id", "userId", "termId", "leadTitle", "backfilled")
SELECT gen_random_uuid()::text, ca."userId", spring."id", ca."leadTitle", false
FROM "CoreAssignment" ca
JOIN "Term" winter ON winter."id" = ca."termId"
JOIN "Term" spring ON spring."sortKey" = winter."sortKey" + 1
WHERE winter."sortKey" % 10 = 1
  AND spring."startDate" > now()
  AND ca."backfilled" = false
  AND NOT EXISTS (
    SELECT 1 FROM "CoreAssignment" existing
    WHERE existing."userId" = ca."userId"
      AND existing."termId" = spring."id"
      AND existing."leadTitle" IS NOT DISTINCT FROM ca."leadTitle"
  );
