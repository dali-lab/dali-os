-- Resource Hub becomes Resources; the old Resources blog becomes Stories.

-- The bookmark-tab Resources page has no route left. Its rows and collab
-- documents go first so their `resources:` room names are free for the hub.
DELETE FROM "CollabDocumentVersion" WHERE "name" LIKE 'resources:%';
DELETE FROM "CollabDocument" WHERE "name" LIKE 'resources:%';
DROP TABLE "ResourceBookmark";

-- ResourceHubPage -> ResourcesPage
ALTER TABLE "ResourceHubPage" RENAME TO "ResourcesPage";
ALTER TABLE "ResourcesPage" RENAME CONSTRAINT "ResourceHubPage_pkey" TO "ResourcesPage_pkey";
ALTER TABLE "ResourcesPage" RENAME CONSTRAINT "ResourceHubPage_domainId_fkey" TO "ResourcesPage_domainId_fkey";
ALTER TABLE "ResourcesPage" RENAME CONSTRAINT "ResourceHubPage_createdById_fkey" TO "ResourcesPage_createdById_fkey";
ALTER INDEX "ResourceHubPage_domainId_key" RENAME TO "ResourcesPage_domainId_key";
ALTER INDEX "ResourceHubPage_createdById_idx" RENAME TO "ResourcesPage_createdById_idx";

-- Collab rooms resourceHub:{id}:body -> resources:{id}:body
UPDATE "CollabDocument" SET "name" = 'resources:' || substr("name", 13) WHERE "name" LIKE 'resourceHub:%';
UPDATE "CollabDocumentVersion" SET "name" = 'resources:' || substr("name", 13) WHERE "name" LIKE 'resourceHub:%';
UPDATE "MeetingRecording" SET "documentName" = 'resources:' || substr("documentName", 13) WHERE "documentName" LIKE 'resourceHub:%';

-- Feature flag key
DELETE FROM "FeatureFlag" WHERE "key" = 'resources';
UPDATE "FeatureFlag" SET "key" = 'resources' WHERE "key" = 'resource-hub';

-- Stored links. Stories first (/resources...), then the hub (/resource-hub...)
-- takes over /resources.
UPDATE "Notification" SET "link" = regexp_replace("link", '^/resources/(blog/)?', '/stories/') WHERE "link" ~ '^/resources/';
UPDATE "Notification" SET "link" = regexp_replace("link", '^/resources(?=$|[?#])', '/stories') WHERE "link" ~ '^/resources($|[?#])';
UPDATE "Notification" SET "link" = regexp_replace("link", '^/resource-hub', '/resources') WHERE "link" ~ '^/resource-hub($|[/?#])';

UPDATE "UserFavorite" SET "href" = regexp_replace("href", '^/resources/(blog/)?', '/stories/') WHERE "href" ~ '^/resources/';
UPDATE "UserFavorite" SET "href" = regexp_replace("href", '^/resources(?=$|[?#])', '/stories') WHERE "href" ~ '^/resources($|[?#])';
UPDATE "UserFavorite" SET "href" = regexp_replace("href", '^/resource-hub', '/resources') WHERE "href" ~ '^/resource-hub($|[/?#])';

UPDATE "ScheduledAnnouncement" SET "link" = regexp_replace("link", '^/resources/(blog/)?', '/stories/') WHERE "link" ~ '^/resources/';
UPDATE "ScheduledAnnouncement" SET "link" = regexp_replace("link", '^/resources(?=$|[?#])', '/stories') WHERE "link" ~ '^/resources($|[?#])';
UPDATE "ScheduledAnnouncement" SET "link" = regexp_replace("link", '^/resource-hub', '/resources') WHERE "link" ~ '^/resource-hub($|[/?#])';
