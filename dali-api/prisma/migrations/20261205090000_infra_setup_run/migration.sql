-- CreateTable
CREATE TABLE "InfraSetupRun" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "startedById" TEXT,
    "status" TEXT NOT NULL,
    "cancelRequested" BOOLEAN NOT NULL DEFAULT false,
    "options" JSONB NOT NULL,
    "steps" JSONB NOT NULL,
    "resources" JSONB NOT NULL DEFAULT '[]',
    "leaseUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "InfraSetupRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InfraSetupRun_projectId_createdAt_idx" ON "InfraSetupRun"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "InfraSetupRun_status_updatedAt_idx" ON "InfraSetupRun"("status", "updatedAt");
