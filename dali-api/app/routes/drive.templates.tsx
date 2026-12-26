import { Pill } from "~/components/ui/Pill";
import { Spinner } from "~/components/ui/Spinner";
import { PageTitle } from "~/components/PageTitle";
import { SectionHeading } from "~/components/SectionHeading";
import { useLoaderData, useNavigate } from "react-router";
import type { Route } from "./+types/drive.templates";
import { useState } from "react";
import { useToast } from "~/components/ui/toast";
import { driveErrorFrom } from "~/components/drive/move-item";
import {
  LayoutTemplate,
} from "lucide-react";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { SpacesFrame } from "~/components/drive/spaces/SpacesFrame";
import { loadSpacesColumn } from "~/drive/lib/space-data.server";
import { spaceHref } from "~/drive/lib/space-ui";
import { getUserRoles } from "~/lib/roles";
import { requireLabViewer } from "~/lib/lab-viewer.server";
import { loadTemplates, type TemplateItem, type TemplateKind } from "~/drive/lib/drive-templates.server";

export const meta: Route.MetaFunction = () => [{ title: "Templates · DALI OS" }];

export const handle = {
  flushPane: true,
};

// The Drive Templates gallery: the things you genuinely "start something new"
// from — documents (any lab member) and projects (Core). Reusable-by-nature
// objects (email, agreements, mentor notes) live in their own areas, not here.
export async function loader({ request }: Route.LoaderArgs) {
  const { auth } = await requireLabViewer(request);

  const userId = auth.user.sub;
  const roles = await getUserRoles(userId, request);
  const [templates, spaces] = await Promise.all([
    loadTemplates(userId),
    loadSpacesColumn({ userId, isCore: roles.isCore, termId: null }),
  ]);
  return { templates, userId, spaces };
}

export function EmptyTemplates() {
  return (
    <EmptyState art="template-copy" title="No templates yet">
      Documents and projects saved as templates show up here.
    </EmptyState>
  );
}

// Display metadata per kind. Order here is the section order in the gallery.
const KIND_META: { kind: TemplateKind; label: string; blurb: string }[] = [
  { kind: "private", label: "Your templates", blurb: "Only you can see these. New documents go to your space." },
  { kind: "page", label: "Documents", blurb: "Start a new document pre-filled with this layout." },
  { kind: "project", label: "Projects", blurb: "Start a new project with these epics, sprints, and tasks." },
];

export default function DriveTemplates() {
  const { templates, userId, spaces } = useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const toast = useToast();
  const [creating, setCreating] = useState<string | null>(null);

  // Both kinds "start" something. Page templates duplicate into the Lab
  // workspace (private ones into the viewer's own) then open the new doc (mirrors the TemplatePicker create flow);
  // project templates hand off to the projects hub create flow prefilled.
  async function onUse(item: TemplateItem) {
    if (item.action === "startProject") {
      navigate(item.useHref);
      return;
    }
    setCreating(item.id);
    try {
      const res = await fetch("/api/page-templates", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          item.kind === "private"
            ? { templatePageId: item.id, targetWorkspaceType: "Member", targetWorkspaceId: userId }
            : { templatePageId: item.id, targetWorkspaceType: "Lab" },
        ),
      });
      if (!res.ok) {
        toast.error((await driveErrorFrom(res)) ?? "Couldn't create the document");
        setCreating(null);
        return;
      }
      const { id } = (await res.json()) as { id: string };
      navigate(`/documents/${id}`);
    } catch {
      toast.error("Couldn't create the document");
      setCreating(null);
    }
  }

  const byKind = (kind: TemplateKind) => templates.items.filter((i) => i.kind === kind);
  const hasAny = templates.items.length > 0;

  return (
    <SpacesFrame
      data={spaces}
      active={{ kind: "templates" }}
      onNavigate={(scope, folder) => void navigate(scope ? spaceHref(scope, folder) : "/drive")}
    >
      <div className="w-full flex flex-col gap-6">
        <PageTitle hidden>Templates</PageTitle>

        {!hasAny && <EmptyTemplates />}

        {KIND_META.map(({ kind, label, blurb }) => {
          const items = byKind(kind);
          if (items.length === 0) return null;
          return (
            <section key={kind} className="flex flex-col gap-2">
              <SectionHeading title={label} hint={blurb} />
              <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {items.map((item) => (
                  <li key={`${item.kind}:${item.id}`}>
                    <TemplateCard
                      item={item}
                      creating={creating === item.id}
                      disabled={creating !== null}
                      onUse={() => void onUse(item)}
                    />
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </SpacesFrame>
  );
}

function TemplateCard({
  item,
  creating,
  disabled,
  onUse,
}: {
  item: TemplateItem;
  creating: boolean;
  disabled: boolean;
  onUse: () => void;
}) {
  const inner = (
    <span className="flex items-center gap-2 min-w-0">
      {item.iconEmoji ? (
        <span className="text-base leading-none shrink-0">{item.iconEmoji}</span>
      ) : (
        <LayoutTemplate className="size-icon text-muted-foreground shrink-0" />
      )}
      <span className="min-w-0">
        <span className="block text-sm font-medium text-foreground truncate">
          {item.name || "Untitled template"}
        </span>
        {item.description && (
          <span className="block text-xs text-muted-foreground truncate">{item.description}</span>
        )}
        {item.meetingNoteBadge && (
          <Pill className="mt-0.5">
            {item.meetingNoteBadge}
          </Pill>
        )}
      </span>
    </span>
  );

  const cardClass =
    "w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-os-card border border-border bg-card text-left hover:bg-os-card-hover transition-colors disabled:opacity-50";

  const cta = item.action === "startProject" ? "Start" : "Use";
  return (
    <button type="button" onClick={onUse} disabled={disabled} className={cardClass}>
      {inner}
      <span className="text-xs text-muted-foreground shrink-0">
        {creating ? <Spinner size="sm" label="Creating" /> : cta}
      </span>
    </button>
  );
}
