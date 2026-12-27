import type { Route } from "./+types/api.booking-links";
import { handlePreflight } from "~/lib/cors";
import { createLink, listHostLinks } from "~/booking/lib/links.server";
import { calendarCoverage } from "~/booking/lib/slots.server";
import { hostLinkInputSchema } from "~/booking/lib/schemas";
import { parseBody, reply, requireHost } from "~/booking/lib/route-helpers.server";
import type { HostLinkView } from "~/booking/lib/types";

export type HostLinksResponse = {
  links: HostLinkView[];
  calendar: { connected: boolean; syncError: boolean };
};
export type CreateLinkResponse =
  | { ok: true; link: HostLinkView }
  | { ok: false; field: string; error: string };

export async function loader({ request }: Route.LoaderArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  const host = await requireHost(request);
  if (!host.ok) return host.response;
  const [links, calendar] = await Promise.all([listHostLinks(host.userId), calendarCoverage(host.userId)]);
  return reply(request, { links, calendar } satisfies HostLinksResponse);
}

export async function action({ request }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  if (request.method !== "POST") return reply(request, { error: "Method not allowed" }, 405);
  const host = await requireHost(request);
  if (!host.ok) return host.response;
  const body = await parseBody(request, hostLinkInputSchema);
  if (body instanceof Response) return body;
  const result = await createLink(host.userId, body);
  if (!result.ok) return reply(request, { ok: false, ...result.failure } satisfies CreateLinkResponse, 400);
  return reply(request, { ok: true, link: result.link } satisfies CreateLinkResponse, 201);
}
