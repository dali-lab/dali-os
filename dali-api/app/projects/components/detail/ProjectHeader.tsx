import { useState } from "react";
import { useSubmit } from "react-router";
import { Avatar } from "~/components/ui/Avatar";
import { TextInput } from "~/components/ui/TextInput";
import { cn } from "~/lib/cn";
import { PANE_BLEED_TOP_CLASS } from "~/components/shell/pane-gutter";
import { ImagePlus } from "lucide-react";
import { CoverTile, cardColorHex, coverGround, parseCover } from "~/components/cover/CoverPattern";
import { GeneratedArt } from "~/components/cover/GeneratedArt";
import { ProjectCoverModal } from "~/projects/components/ProjectCoverModal";
import { ProjectIcon } from "~/components/ProjectIcon";
import { ProjectIconPicker } from "~/projects/components/ProjectIconPicker";
import { type LoaderData } from "~/projects/components/detail/types";

export function ProjectHeader({
  project,
  partnerNames,
  canEdit,
  people = [],
}: {
  project: LoaderData["project"];
  partnerNames: string[];
  canEdit: boolean;
  people?: { userId: string; name: string; photoUrl: string | null }[];
}) {
  const submit = useSubmit();
  // Name and icon each save the moment you change them — the hero has no edit
  // mode and no pencil (which used to collide with the taskboard's Edit-task
  // pencil). Only the name needs a transient draft while you type; icon
  // read/writes project state directly, so the field never drifts from the
  // loader. Status, terms and roles are read-only here now — they live in
  // Project settings (the gear), the one place that edits project scope.
  const [editingName, setEditingName] = useState(false);
  const [coverOpen, setCoverOpen] = useState(false);
  const [nameDraft, setNameDraft] = useState(project.name);

  function startRename() {
    setNameDraft(project.name);
    setEditingName(true);
  }
  function commitName() {
    const trimmed = nameDraft.trim();
    setEditingName(false);
    if (!trimmed || trimmed === project.name) return;
    saveHeader({ name: trimmed });
  }
  // One write path for name + icon: post the current project values with the
  // one field being changed overridden, so a rename doesn't blank the icon and
  // vice versa. iconEmoji goes through "in patch" because null (no icon) is a
  // real value the ?? fallback would swallow. Status is edited in Project
  // settings now, but the `header` intent still validates it, so we carry the
  // current value through unchanged.
  function saveHeader(patch: {
    name?: string;
    iconEmoji?: string | null;
  }) {
    submit(
      {
        intent: "header",
        name: patch.name ?? project.name,
        status: project.status,
        iconEmoji: ("iconEmoji" in patch ? patch.iconEmoji : project.iconEmoji) ?? "",
      },
      { method: "post" },
    );
  }

  // Name, status and icon edit in place — no edit mode, no form wrapper. Each
  // control saves on its own (rename on blur/Enter, status and icon on change),
  // so the hero never swaps into a differently-shaped editor. A viewer who
  // can't edit gets the same three elements, read-only.
  const nameClasses = "font-heading text-[32px] font-semibold tracking-[-0.02em] text-os-on-band";
  const titleCluster = (
    <>
      {/* Real project icon at the title's own size — the design prints the
          emoji inline with the heading. The picker renders the same glyph and
          opens on click, so read and edit look identical until you click. */}
      {canEdit ? (
        <ProjectIconPicker
          iconEmoji={project.iconEmoji}
          tone="band"
          editing
          onChange={(v) => saveHeader({ iconEmoji: v })}
        />
      ) : (
        <ProjectIcon iconEmoji={project.iconEmoji} size="inherit" />
      )}
      {canEdit && editingName ? (
        <TextInput
          variant="bare"
          name="name"
          value={nameDraft}
          onChange={(e) => setNameDraft(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commitName();
            } else if (e.key === "Escape") {
              e.preventDefault();
              setEditingName(false);
            }
          }}
          aria-label="Project name"
          autoFocus
          // Sized to the name it holds so the title doesn't jump to a box of
          // some other width the moment you click it.
          style={{ width: `${Math.max(nameDraft.length, 8) + 1}ch` }}
          className={cn(
            nameClasses,
            "max-w-full border-b border-os-band-line focus:border-os-on-band",
          )}
        />
      ) : (
        // Click-to-rename keeps the <h1> as the title element; when you can
        // edit it also acts as a button that turns into the field above.
        <h1
          className={cn(
            nameClasses,
            canEdit &&
              "cursor-text rounded-md -mx-1 px-1 transition-colors hover:bg-os-band-chip",
          )}
          role={canEdit ? "button" : undefined}
          tabIndex={canEdit ? 0 : undefined}
          title={canEdit ? "Rename project" : undefined}
          onClick={canEdit ? startRename : undefined}
          onKeyDown={
            canEdit
              ? (e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    startRename();
                  }
                }
              : undefined
          }
        >
          {project.name}
        </h1>
      )}
    </>
  );

  const subtitle = [partnerNames.join(", "), project.terms.map((t) => t.code).join(", ")]
    .filter(Boolean)
    .join(" · ");
  const roles = project.domains.length > 0 ? project.domains : project.derivedDomains;
  const parsed = parseCover(project.imageUrl);
  return (
    <header
      data-testid="project-band"
      style={parsed ? { backgroundColor: cardColorHex(parsed.card) } : undefined}
      className={cn("flex min-h-[176px] gap-6 bg-os-band p-6 text-os-on-band", PANE_BLEED_TOP_CLASS)}
    >
      <div className="flex min-w-0 flex-1 flex-col justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2.5">{titleCluster}</div>
          {subtitle && <p className="text-sm text-os-on-band-meta">{subtitle}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {roles.map((d) => (
            <span
              key={d.id}
              className="inline-flex h-[26px] items-center rounded-full border border-os-band-line bg-os-band-chip px-2.5 text-xs font-semibold text-os-on-band"
            >
              {d.name}
            </span>
          ))}
          {people.length > 0 && (
            <div className="ml-2 flex items-center gap-1 md:gap-0 md:-space-x-1.5">
              {people.map((p) => (
                <Avatar
                  key={p.userId}
                  name={p.name}
                  photoUrl={p.photoUrl}
                  size="compact"
                  className="ring-2 ring-os-band"
                />
              ))}
            </div>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => setCoverOpen(true)}
              className="inline-flex h-[26px] items-center gap-1.5 rounded-full border border-os-band-line bg-os-band-chip px-2.5 text-xs font-semibold text-os-on-band md:hidden touch:h-10"
            >
              <ImagePlus className="h-4 w-4" aria-hidden />
              Change cover
            </button>
          )}
        </div>
      </div>
      <div className="group relative hidden h-[128px] w-[342px] shrink-0 overflow-hidden rounded-xl md:block">
        {parsed ? (
          <div className="h-full w-full" style={{ backgroundColor: coverGround(project.imageUrl!) }}>
            <CoverTile url={project.imageUrl!} />
          </div>
        ) : project.imageUrlResolved ? (
          <img src={project.imageUrlResolved} alt="" className="h-full w-full object-cover" />
        ) : (
          <GeneratedArt />
        )}
        {canEdit && (
          <button
            type="button"
            onClick={() => setCoverOpen(true)}
            className="absolute bottom-2 right-2 inline-flex items-center gap-1.5 rounded-md border border-os-band-line bg-os-band-chip px-2.5 py-1.5 text-xs font-medium text-os-on-band opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100 touch:opacity-100"
          >
            <ImagePlus className="h-4 w-4" aria-hidden />
            Change cover
          </button>
        )}
      </div>
      {coverOpen && (
        <ProjectCoverModal
          projectId={project.id}
          initialCover={project.imageUrl}
          initialImageUrl={project.imageUrlResolved}
          onClose={() => setCoverOpen(false)}
        />
      )}
    </header>
  );
}
