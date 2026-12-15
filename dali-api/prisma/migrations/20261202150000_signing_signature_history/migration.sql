-- One signature per signer, role and version, so signing a newer version of an
-- agreement keeps the earlier signed copy instead of overwriting it.
DROP INDEX "SigningSignature_bindingId_signerUserId_roleKey_key";
CREATE UNIQUE INDEX "SigningSignature_bindingId_signerUserId_roleKey_versionId_key" ON "SigningSignature"("bindingId", "signerUserId", "roleKey", "versionId");

-- Removing a binding no longer deletes the signatures recorded on it.
ALTER TABLE "SigningSignature" DROP CONSTRAINT "SigningSignature_bindingId_fkey";
ALTER TABLE "SigningSignature" ADD CONSTRAINT "SigningSignature_bindingId_fkey" FOREIGN KEY ("bindingId") REFERENCES "SigningBinding"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
