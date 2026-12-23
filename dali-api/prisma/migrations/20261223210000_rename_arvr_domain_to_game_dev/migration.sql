UPDATE "Domain"
SET "code" = 'GameDev', "name" = 'Game Development', "displayName" = 'Game Dev', "updatedAt" = NOW()
WHERE "code" = 'ARVR';

UPDATE "GroupDefinition" g
SET "name" = 'Domain Game Dev'
FROM "Domain" d
WHERE d."code" = 'GameDev' AND g."systemKey" = 'domain:' || d."id";
