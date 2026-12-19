CREATE TABLE "CoinGrant" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "claimedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CoinGrant_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CoinEarningCursor" (
    "id" TEXT NOT NULL,
    "position" BIGINT NOT NULL,

    CONSTRAINT "CoinEarningCursor_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CoinGrant_userId_sourceKey_key" ON "CoinGrant"("userId", "sourceKey");
CREATE INDEX "CoinGrant_userId_reason_createdAt_idx" ON "CoinGrant"("userId", "reason", "createdAt");
CREATE INDEX "CoinGrant_userId_claimedAt_idx" ON "CoinGrant"("userId", "claimedAt");

ALTER TABLE "CoinGrant" ADD CONSTRAINT "CoinGrant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
