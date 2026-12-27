INSERT INTO "GroupDefinition" ("id", "name", "type", "dynamicQuery", "staticMemberIds", "systemKey", "createdAt")
VALUES (
    'grp_first_term',
    'First-term members',
    'Dynamic',
    'first_term',
    ARRAY[]::text[],
    'first_term',
    CURRENT_TIMESTAMP
)
ON CONFLICT ("systemKey") DO NOTHING;
