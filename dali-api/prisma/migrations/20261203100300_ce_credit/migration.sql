-- CE credit: member reflections and Core's per-term override.
-- Additive only: new tables and an enum, no changes to existing ones.

-- CreateEnum
CREATE TYPE "CECompletion" AS ENUM ('Complete', 'NotComplete');

-- CreateTable
CREATE TABLE "CEReflection" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "termId" TEXT NOT NULL,
    "sessionId" TEXT,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CEReflection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CETermOverride" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "termId" TEXT NOT NULL,
    "completion" "CECompletion",
    "note" TEXT,
    "setById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CETermOverride_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CEReflection_termId_idx" ON "CEReflection"("termId");

-- CreateIndex
CREATE INDEX "CEReflection_sessionId_idx" ON "CEReflection"("sessionId");

-- CreateIndex
CREATE UNIQUE INDEX "CEReflection_userId_termId_key" ON "CEReflection"("userId", "termId");

-- CreateIndex
CREATE INDEX "CETermOverride_termId_idx" ON "CETermOverride"("termId");

-- CreateIndex
CREATE UNIQUE INDEX "CETermOverride_userId_termId_key" ON "CETermOverride"("userId", "termId");

-- AddForeignKey
ALTER TABLE "CEReflection" ADD CONSTRAINT "CEReflection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CEReflection" ADD CONSTRAINT "CEReflection_termId_fkey" FOREIGN KEY ("termId") REFERENCES "Term"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CEReflection" ADD CONSTRAINT "CEReflection_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "EducationSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CETermOverride" ADD CONSTRAINT "CETermOverride_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CETermOverride" ADD CONSTRAINT "CETermOverride_termId_fkey" FOREIGN KEY ("termId") REFERENCES "Term"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CETermOverride" ADD CONSTRAINT "CETermOverride_setById_fkey" FOREIGN KEY ("setById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

