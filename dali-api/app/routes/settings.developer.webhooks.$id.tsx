import { useLoaderData } from "react-router";
import { WebhookDetail } from "~/components/developer/WebhookDetail";
import { isHttpError } from "~/lib/http-error";
import { requireLabViewer } from "~/lib/lab-viewer.server";
import { loadWebhookDetail, runWebhookIntent, webhookErrorResponse } from "~/lib/webhook-detail.server";
import type { Route } from "./+types/settings.developer.webhooks.$id";

export const meta: Route.MetaFunction = () => [{ title: "Webhook · DALI OS" }];

type LoaderData = { webhook?: { name?: string }; ownedByServiceAccount?: boolean };

export const handle = {
  breadcrumbTrail: (data: unknown) => {
    const d = data as LoaderData | undefined;
    const name = d?.webhook?.name || "Webhook";
    return d?.ownedByServiceAccount
      ? [{ label: "Admin", to: "/admin" }, { label: "Service accounts", to: "/admin/accounts/service-accounts" }, { label: name }]
      : [{ label: "Settings", to: "/settings" }, { label: "API keys & webhooks", to: "/settings/developer" }, { label: name }];
  },
};

const allowWebhookManagers = { allow: (roles: { isLabMemberOrAlum: boolean; isAdmin: boolean }) => roles.isLabMemberOrAlum || roles.isAdmin } as const;

export async function loader({ request, params }: Route.LoaderArgs) {
  const { userId } = await requireLabViewer(request, allowWebhookManagers);
  try {
    return await loadWebhookDetail(params.id, userId);
  } catch (err) {
    if (isHttpError(err)) throw new Response(err.message, { status: err.status });
    throw err;
  }
}

export async function action({ request, params }: Route.ActionArgs) {
  const { userId } = await requireLabViewer(request, allowWebhookManagers);
  try {
    return await runWebhookIntent({ id: params.id, form: await request.formData(), actorUserId: userId, request });
  } catch (err) {
    return webhookErrorResponse(err);
  }
}

export default function WebhookDetailRoute() {
  return <WebhookDetail detail={useLoaderData<typeof loader>()} />;
}
