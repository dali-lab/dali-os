-- Read-only. Estimates what the new Drive access rule widens on existing data:
-- items that gain at least one viewer because a folder above them has a named
-- share that the item does not already carry. General access never passes down
-- over an existing item (existing rows keep explicit values), so only named
-- shares widen.
-- Run with psql against a copy of prod, never as a write. Counts ignore the
-- workspace base (a gained principal may already see the item through their
-- role), so treat every figure as an upper bound.
--
-- Output sections (column "section"):
--   a_items_gaining  items (pages and files) per workspace type
--   b_principals     distinct users and groups gaining, per workspace type
--   c_top_folders    the 20 folders that newly reach the most items

WITH RECURSIVE
items AS (
  SELECT 'page'::text AS kind, p."id" AS item_id, p."workspaceType"::text AS workspace_type,
         p."parentPageId" AS start_folder
  FROM "Page" p
  WHERE p."archivedAt" IS NULL AND p."scopeKind" IS NULL AND p."parentPageId" IS NOT NULL
  UNION ALL
  SELECT 'file', f."id",
         CASE WHEN f."projectId" IS NOT NULL THEN 'Project' ELSE COALESCE(f."workspaceType"::text, 'Lab') END,
         f."folderPageId"
  FROM "ProjectFile" f
  WHERE f."archivedAt" IS NULL AND f."folderPageId" IS NOT NULL
),
chain AS (
  SELECT i.kind, i.item_id, i.workspace_type, a."id" AS anc_id, a."title" AS anc_title,
         a."kind"::text AS anc_kind, a."workspaceType"::text AS anc_workspace,
         a."scopeKind" IS NOT NULL AS anc_limited, a."parentPageId" AS next_id, 1 AS depth
  FROM items i
  JOIN "Page" a ON a."id" = i.start_folder
  UNION ALL
  SELECT c.kind, c.item_id, c.workspace_type, a."id", a."title",
         a."kind"::text, a."workspaceType"::text,
         a."scopeKind" IS NOT NULL, a."parentPageId", c.depth + 1
  FROM chain c
  JOIN "Page" a ON a."id" = c.next_id
  WHERE NOT c.anc_limited AND c.depth < 8
),
share_gains AS (
  SELECT c.kind, c.item_id, c.workspace_type, c.anc_id, c.anc_title, c.anc_workspace,
         s."principalType"::text AS principal_type, s."principalId" AS principal_id
  FROM chain c
  JOIN "PageShare" s ON s."pageId" = c.anc_id
  WHERE c.anc_kind <> 'Notebook'
    AND NOT EXISTS (
      SELECT 1 FROM "PageShare" own
      WHERE c.kind = 'page' AND own."pageId" = c.item_id
        AND own."principalType" = s."principalType" AND own."principalId" = s."principalId"
    )
    AND NOT EXISTS (
      SELECT 1 FROM "FileShare" own
      WHERE c.kind = 'file' AND own."fileId" = c.item_id
        AND own."principalType" = s."principalType" AND own."principalId" = s."principalId"
    )
),
gains AS (
  SELECT * FROM share_gains
),
top_folders AS (
  SELECT anc_id, anc_title, anc_workspace, count(DISTINCT (kind, item_id)) AS items
  FROM gains
  GROUP BY anc_id, anc_title, anc_workspace
  ORDER BY items DESC
  LIMIT 20
)
SELECT 'a_items_gaining' AS section, workspace_type AS workspace_type, kind AS label, NULL::text AS id,
       count(DISTINCT item_id) AS n
FROM gains
GROUP BY workspace_type, kind
UNION ALL
SELECT 'b_principals', workspace_type, principal_type, NULL,
       count(DISTINCT principal_id)
FROM gains
GROUP BY workspace_type, principal_type
UNION ALL
SELECT 'c_top_folders', anc_workspace, anc_title, anc_id, items
FROM top_folders
ORDER BY section, workspace_type, n DESC;
