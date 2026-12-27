-- A limited folder is a folder with scopeKind set; its members are its named PageShares.
-- Group-scoped folders become limited folders whose group is a named share. Lab-scoped
-- folders become ordinary folders open to the lab. scopeGroupId and scopePermission stay.

INSERT INTO "PageShare" ("id", "pageId", "principalType", "principalId", "permission", "createdById", "createdAt")
SELECT
  md5(p."id" || ':' || p."scopeGroupId"),
  p."id",
  'Group'::"SharePrincipalType",
  p."scopeGroupId",
  COALESCE(p."scopePermission", 'Edit'::"SharePermission"),
  COALESCE(p."createdById", 'system'),
  now()
FROM "Page" p
WHERE p."scopeKind" = 'Group' AND p."scopeGroupId" IS NOT NULL
ON CONFLICT ("pageId", "principalType", "principalId") DO UPDATE
SET "permission" = CASE
  WHEN array_position(ARRAY['View', 'Comment', 'Edit', 'FullAccess'], EXCLUDED."permission"::text)
     > array_position(ARRAY['View', 'Comment', 'Edit', 'FullAccess'], "PageShare"."permission"::text)
  THEN EXCLUDED."permission"
  ELSE "PageShare"."permission"
END;

UPDATE "Page"
SET "scopeKind" = 'Private'
WHERE "scopeKind" = 'Group' AND "scopeGroupId" IS NOT NULL;

UPDATE "Page"
SET "linkAccess" = CASE WHEN "linkAccess" = 'Restricted' THEN 'LabMembers'::"LinkAccess" ELSE "linkAccess" END,
    "linkPermission" = CASE
      WHEN "linkAccess" <> 'Restricted' THEN "linkPermission"
      WHEN "scopePermission" IN ('Comment', 'Edit') THEN "scopePermission"
      WHEN "scopePermission" = 'FullAccess' THEN 'Edit'::"SharePermission"
      ELSE 'View'::"SharePermission"
    END,
    "scopeKind" = NULL
WHERE "scopeKind" = 'Lab';
