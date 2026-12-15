import { randomBytes } from "node:crypto";
import { createSecretBox } from "~/lib/infra/crypto.server";

export const webhookSecretBox = createSecretBox("WEBHOOK_SECRET_KEY");

export const WEBHOOK_SECRET_PREFIX = "whsec_";

export function generateWebhookSecret(): string {
  return WEBHOOK_SECRET_PREFIX + randomBytes(32).toString("base64url");
}
