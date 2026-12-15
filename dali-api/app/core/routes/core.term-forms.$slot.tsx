import { useLoaderData, type ShouldRevalidateFunctionArgs } from "react-router";
import type { Route } from "./+types/core.term-forms.$slot";
import { skipClientOnlySearchChange } from "~/lib/should-revalidate";
import { resyncIntentSets } from "~/projects/lib/intent-validation";
import { slotBoardAction } from "~/projects/lib/slot-board-page.server";
import { levelUpMemberIntent } from "~/projects/lib/level-up-board.server";
import { loadTermFormBoardPage, slotFromParams } from "~/projects/lib/term-forms-page.server";
import { TermFormPage, type TermFormPageData } from "~/projects/components/term-forms/TermFormPage";
import { TERM_SLOT_CONFIG } from "~/projects/lib/term-forms-copy";

export const handle = {
  breadcrumbTrail: (data: unknown) => {
    const slot = (data as { slot?: keyof typeof TERM_SLOT_CONFIG } | null)?.slot;
    return [
      { label: "Core", to: "/core" },
      { label: "Term forms", to: "/core/term-forms" },
      ...(slot && TERM_SLOT_CONFIG[slot] ? [{ label: TERM_SLOT_CONFIG[slot].label }] : []),
    ];
  },
};

export const meta: Route.MetaFunction = ({ data }) => {
  const slot = (data as { slot?: keyof typeof TERM_SLOT_CONFIG } | undefined)?.slot;
  return [{ title: `${slot ? TERM_SLOT_CONFIG[slot].label : "Term forms"} · Core · DALI OS` }];
};

export function shouldRevalidate(args: ShouldRevalidateFunctionArgs) {
  return skipClientOnlySearchChange(args, ["term"]);
}

export async function loader({ request, params }: Route.LoaderArgs) {
  return loadTermFormBoardPage(request, params.slot);
}

export async function action({ request, params }: Route.ActionArgs) {
  const slot = slotFromParams(params.slot);
  return slotBoardAction(request, slot, {
    managersOnly: true,
    onMappingSaved: slot === "intent-to-work" ? (cycleId, mapping) => resyncIntentSets(cycleId, mapping) : undefined,
    extraIntent: slot === "level-up" ? levelUpMemberIntent : undefined,
  });
}

export default function TermFormBoardRoute() {
  const data = useLoaderData<typeof loader>();
  return <TermFormPage data={data as unknown as TermFormPageData} />;
}
