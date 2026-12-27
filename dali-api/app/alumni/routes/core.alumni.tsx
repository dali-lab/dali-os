import { ALUMNI_TAB_LABELS, DEFAULT_ALUMNI_TAB } from "~/alumni/components/AlumniPage";
import { tabCrumb } from "~/lib/page-trails";
import type { ShouldRevalidateFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import type { Route } from "./+types/core.alumni";
import { coreHandle } from "~/core/coreNav";
import { skipClientOnlySearchChange } from "~/lib/should-revalidate";
import { gateAlumniOutreach, gateResponse } from "~/alumni/lib/access.server";
import { loadRosterRows } from "~/alumni/lib/alumni-roster.server";
import { AlumniPage } from "~/alumni/components/AlumniPage";
import { loadOutreachProgress } from "~/alumni/lib/outreach-board.server";

export const handle = coreHandle("alumni", (_, params) => tabCrumb(params, "tab", ALUMNI_TAB_LABELS, DEFAULT_ALUMNI_TAB).label);

export const meta: Route.MetaFunction = () => [{ title: "Alumni · Core · DALI OS" }];

export function shouldRevalidate(args: ShouldRevalidateFunctionArgs) {
  return skipClientOnlySearchChange(args, []);
}

export async function loader({ request }: Route.LoaderArgs) {
  const gate = await gateAlumniOutreach(request);
  if (!gate.ok) throw gateResponse(request, gate);
  const [rows, outreach] = await Promise.all([loadRosterRows(), loadOutreachProgress({ userId: gate.userId, request })]);
  const board = outreach
    ? { data: outreach.progress, tasks: outreach.tasks, options: outreach.options, currentUserId: gate.userId, currentUserName: gate.userName }
    : null;
  return {
    rows,
    outreach: {
      board,
      extras: outreach?.extras ?? { initiatives: [], declines: [], eventOptions: [], meetingOptions: [] },
      currentUserId: gate.userId,
      owners: outreach?.members.map((m) => ({ id: m.id, name: m.name, photoUrl: m.photoUrl })) ?? [],
    },
  };
}

export default function CoreAlumni() {
  const { rows, outreach } = useLoaderData<typeof loader>();
  return <AlumniPage rows={rows} outreach={outreach} />;
}
