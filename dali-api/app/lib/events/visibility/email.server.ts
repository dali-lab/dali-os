import { findReadableAccount } from "~/email/lib/access.server";
import { getUserRoles } from "~/lib/roles";
import type { VisibilityRule } from "../types";
import { keyedBy } from "../visibility-keys";

export const EMAIL_VISIBILITY = {
  "email-core": async (_event, viewer, request) => (await getUserRoles(viewer.userId, request)).isCore,
  "email-inbox-readers": keyedBy(["accountId"], async (event, viewer, request) => {
    const accountId = (event.data as { accountId?: unknown } | null)?.accountId;
    if (typeof accountId !== "string") return false;
    const account = await findReadableAccount(viewer.userId, accountId, request);
    return account !== null && account.kind !== "Personal";
  }),
} as const satisfies Record<string, VisibilityRule>;
