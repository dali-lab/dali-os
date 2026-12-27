-- CreateTable
CREATE TABLE "CoreSettings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "slackChannelId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CoreSettings_pkey" PRIMARY KEY ("id")
);
