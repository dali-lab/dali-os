import type { Route } from "./+types/api.ems.sources.$kind.$id.bookings";
import { requireEmsSource } from "~/ems/access.server";
import { parseBookingSave } from "~/ems/booking-request";
import { saveEmsBookings } from "~/ems/booking.server";

export async function action({ request, params }: Route.ActionArgs) {
  if (request.method !== "PATCH") return Response.json({ error: "Method not allowed" }, { status: 405 });
  const gate = await requireEmsSource(request, params.kind);
  if (!gate.ok) return gate.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Send a JSON body." }, { status: 400 });
  }
  const parsed = parseBookingSave(body);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });

  const result = await saveEmsBookings(gate.source, params.id!, parsed.value, gate.auth.user.sub);
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ saved: result.saved, skipped: result.skipped });
}
