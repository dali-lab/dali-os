import type { ReactNode } from "react";
import { Home, LayoutTemplate, Lock, Trash2 } from "lucide-react";
import { useNavigate } from "react-router";
import type { SpacesColumnData } from "~/drive/lib/space-ui";
import { ALL_PROJECTS_SPACE_KEY } from "~/drive/lib/drive-spaces";
import type { TrashItem } from "~/components/drive/TrashPage";
import { PlacesButton, SpacesColumn, type ActiveSpace } from "./SpacesColumn";
import { SpaceIcon, spaceLine, spaceTitle, type HeaderSpace } from "./SpaceHeader";
import type { SpaceFacts } from "~/drive/lib/space-ui";
import { useFetchedJson } from "./use-fetched-json";

const PLACES = {
  home: { title: "Home", icon: Home },
  templates: { title: "Templates", icon: LayoutTemplate },
  past: { title: "Past", icon: Lock },
  trash: { title: "Trash", icon: Trash2 },
} as const;

function placeLabel(active: ActiveSpace, space: HeaderSpace | null, facts: SpaceFacts | null) {
  if (space) return { title: spaceTitle(space), line: spaceLine(space, facts), icon: <SpaceIcon space={space} /> };
  const place = PLACES[active.kind as keyof typeof PLACES] ?? { title: "Places", icon: Home };
  return { title: place.title, icon: <place.icon className="size-icon shrink-0" aria-hidden /> };
}

/** A Drive page with its places: a column beside it on a wide screen, a button above it on a small one. */
export function SpacesFrame({
  data,
  active,
  space = null,
  facts = null,
  trashVersion = 0,
  onNavigate,
  children,
}: {
  data: SpacesColumnData;
  active: ActiveSpace;
  space?: HeaderSpace | null;
  facts?: SpaceFacts | null;
  /** Changes when something may have gone in or out of Trash. */
  trashVersion?: number;
  onNavigate: (scope: string | null, folder: string | null) => void;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  const trash = useFetchedJson<{ items: TrashItem[]; nextCursor: string | null }>(`/api/drive/trash?v=${trashVersion}`);
  const inTrash = trash.status === "ready" ? (trash.data.items?.length ?? 0) : 0;
  const list = {
    data,
    active,
    trashCount: trash.status === "ready" && inTrash > 0 ? `${inTrash}${trash.data.nextCursor ? "+" : ""}` : undefined,
    onHome: () => onNavigate(null, null),
    onTemplates: () => void navigate("/drive/templates"),
    onPast: () => onNavigate("past", null),
    onTrash: () => onNavigate("trash", null),
    onSpace: (target: { kind: string; id?: string }) => {
      if (target.kind === "project") onNavigate("projects", target.id!);
      else if (target.kind === "course") onNavigate("education", target.id!);
      else if (target.kind === "all-courses") onNavigate("education", null);
      else onNavigate(target.kind === "all-projects" ? ALL_PROJECTS_SPACE_KEY : target.kind, null);
    },
  };
  return (
    <div className="flex w-full flex-col gap-4 lg:flex-row lg:gap-6">
      <PlacesButton {...list} {...placeLabel(active, space, facts)} />
      <SpacesColumn {...list} />
      <div key={`${active.kind}:${"id" in active ? active.id : ""}`} className="os-enter-rise flex min-w-0 flex-1 flex-col gap-4">
        {children}
      </div>
    </div>
  );
}
