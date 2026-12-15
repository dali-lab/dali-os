-- Moves the Core root's subtree out of the Lab workspace into the Core workspace,
-- and files the Hiring root inside Core as an ordinary folder. Idempotent: a
-- second run finds nothing left to change. Only workspaceType, workspaceId,
-- parentPageId, position, folderType and scopeKind (Hiring root only) are written.
DO $$
DECLARE
  core_id text;
  hiring_id text;
  next_position integer;
BEGIN
  SELECT "id" INTO core_id
  FROM "Page"
  WHERE "folderType" = 'Root' AND "processType" = 'Core' AND "processId" = 'core' AND "archivedAt" IS NULL
  LIMIT 1;
  IF core_id IS NULL THEN
    RETURN;
  END IF;

  SELECT "id" INTO hiring_id
  FROM "Page"
  WHERE "folderType" = 'Root' AND "processType" = 'HiringCycle' AND "processId" = 'hiring' AND "archivedAt" IS NULL
  LIMIT 1;
  IF hiring_id IS NOT NULL THEN
    SELECT COALESCE(MAX("position"), -1) + 1 INTO next_position
    FROM "Page"
    WHERE "parentPageId" = core_id;
    UPDATE "Page"
    SET "parentPageId" = core_id,
        "position" = next_position,
        "folderType" = NULL,
        "scopeKind" = NULL
    WHERE "id" = hiring_id;
  END IF;

  WITH RECURSIVE core_tree AS (
    SELECT "id" FROM "Page" WHERE "id" = core_id
    UNION
    SELECT c."id"
    FROM "Page" c
    JOIN core_tree t ON c."parentPageId" = t."id"
    WHERE c."workspaceType" IN ('Lab', 'Core') AND c."workspaceId" IS NULL
  )
  UPDATE "Page" p
  SET "workspaceType" = 'Core', "workspaceId" = NULL
  FROM core_tree t
  WHERE p."id" = t."id"
    AND (p."workspaceType" <> 'Core' OR p."workspaceId" IS NOT NULL);

  UPDATE "ProjectFile" f
  SET "workspaceType" = 'Core', "workspaceId" = NULL
  FROM "Page" p
  WHERE f."folderPageId" = p."id"
    AND p."workspaceType" = 'Core'
    AND f."projectId" IS NULL
    AND (f."workspaceType" IS DISTINCT FROM 'Core' OR f."workspaceId" IS NOT NULL);
END $$;
