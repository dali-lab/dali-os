-- Partial index (SQL-only, Prisma cannot express it) that bounds the retention prune scan.
CREATE INDEX "Event_occurredAt_dispatched_idx" ON "Event" ("occurredAt") WHERE "dispatchedAt" IS NOT NULL;

ALTER SEQUENCE "event_position_seq" OWNED BY "Event"."position";

-- occurredAt comes from the database clock, not each app machine's (Prisma reads a plain now() default as its own @default(now()) and fills it client-side).
ALTER TABLE "Event" ALTER COLUMN "occurredAt" SET DEFAULT clock_timestamp();
