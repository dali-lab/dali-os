import { data } from "react-router";
import { createApiKey, revokeApiKey, KEY_EXPIRY_CHOICES, type KeyAccess, type KeyExpiryChoice, type KeyOwner } from "~/lib/api-keys.server";
import { BadRequestError, isHttpError } from "~/lib/http-error";
import { createWebhook, type WebhookOwner } from "~/lib/webhooks/subscriptions.server";

export type DeveloperActionResult =
  | { createdKey: { name: string; raw: string } }
  | { createdWebhook: { id: string; name: string; secret: string } }
  | { revoked: true };

type Owner = KeyOwner & WebhookOwner;

function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === "string" ? value : "";
}

export async function runDeveloperIntent(args: {
  form: FormData;
  owner: Owner;
  actorUserId: string;
  request: Request;
}): Promise<DeveloperActionResult> {
  const { form, owner, actorUserId, request } = args;
  const intent = text(form, "intent");

  if (intent === "create-key") {
    const access = text(form, "access") === "write" ? "write" : "read";
    const expiry = text(form, "expiry");
    if (!(KEY_EXPIRY_CHOICES as readonly string[]).includes(expiry)) throw new BadRequestError("Choose when the key expires.");
    const { key, raw } = await createApiKey({
      owner,
      createdById: actorUserId,
      name: text(form, "name"),
      access: access as KeyAccess,
      expiry: expiry as KeyExpiryChoice,
      request,
    });
    return { createdKey: { name: key.name, raw } };
  }

  if (intent === "revoke-key") {
    const keyId = text(form, "keyId");
    if (!keyId) throw new BadRequestError("Choose a key to revoke.");
    await revokeApiKey({ keyId, actorUserId, request });
    return { revoked: true };
  }

  if (intent === "create-webhook") {
    const { webhook, secret } = await createWebhook({
      owner,
      actorUserId,
      name: text(form, "name"),
      url: text(form, "url"),
      eventTypes: form.getAll("eventTypes").filter((v): v is string => typeof v === "string"),
      request,
    });
    return { createdWebhook: { id: webhook.id, name: webhook.name, secret } };
  }

  throw new BadRequestError("Unknown action.");
}

export function errorResponse(err: unknown) {
  if (isHttpError(err)) return data({ error: err.message }, { status: err.status });
  throw err;
}
