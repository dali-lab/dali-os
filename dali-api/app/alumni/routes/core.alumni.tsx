import type { ShouldRevalidateFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import type { Route } from "./+types/core.alumni";
import { coreHandle } from "~/core/coreNav";
import { skipClientOnlySearchChange } from "~/lib/should-revalidate";
import { gateAlumniOutreach, gateResponse } from "~/alumni/lib/access.server";
import { loadRosterRows } from "~/alumni/lib/alumni-roster.server";
import { AlumniPage } from "~/alumni/components/AlumniPage";

export const handle = coreHandle("alumni");

export const meta: Route.MetaFunction = () => [{ title: "Alumni · Core · DALI OS" }];

export function shouldRevalidate(args: ShouldRevalidateFunctionArgs) {
  return skipClientOnlySearchChange(args, []);
}

export async function loader({ request }: Route.LoaderArgs) {
  const gate = await gateAlumniOutreach(request);
  if (!gate.ok) throw gateResponse(request, gate);
  return { rows: await loadRosterRows() };
}

export default function CoreAlumni() {
  const { rows } = useLoaderData<typeof loader>();
  return <AlumniPage rows={rows} />;
}
