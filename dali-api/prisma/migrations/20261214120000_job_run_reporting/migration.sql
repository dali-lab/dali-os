-- CreateEnum
CREATE TYPE "JobRunTrigger" AS ENUM ('Schedule', 'Kick', 'Manual');

-- AlterEnum
ALTER TYPE "JobRunStatus" ADD VALUE 'Warning';

-- AlterTable
ALTER TABLE "ScheduledJob" ADD COLUMN     "lastFailed" INTEGER,
ADD COLUMN     "lastItems" INTEGER,
ADD COLUMN     "lastNote" TEXT,
ADD COLUMN     "lastStartedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "JobRun" (
    "id" TEXT NOT NULL,
    "jobName" TEXT NOT NULL,
    "trigger" "JobRunTrigger" NOT NULL,
    "status" "JobRunStatus" NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "finishedAt" TIMESTAMP(3) NOT NULL,
    "durationMs" INTEGER NOT NULL,
    "items" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT,
    "error" TEXT,

    CONSTRAINT "JobRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "JobRun_jobName_startedAt_idx" ON "JobRun"("jobName", "startedAt" DESC);

-- CreateIndex
CREATE INDEX "JobRun_startedAt_idx" ON "JobRun"("startedAt");

-- AddForeignKey
ALTER TABLE "JobRun" ADD CONSTRAINT "JobRun_jobName_fkey" FOREIGN KEY ("jobName") REFERENCES "ScheduledJob"("name") ON DELETE CASCADE ON UPDATE CASCADE;

