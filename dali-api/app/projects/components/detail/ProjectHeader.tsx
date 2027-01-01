import { useState } from "react";
import { useSubmit } from "react-router";
import { Avatar } from "~/components/ui/Avatar";
import { isComposing } from "~/components/ui/composing";
import { TextInput } from "~/components/ui/TextInput";
import { cn } from "~/lib/cn";
import { PANE_BLEED_TOP_CLASS } from "~/components/shell/pane-gutter";
import { ImagePlus, SmilePlus } from "lucide-react";
import { CoverTile, cardColorHex, coverGround, parseCover } from "~/components/cover/CoverPattern";
import { ThumbImage } from "~/components/ThumbImage";
import { GeneratedArt } from "~/components/cover/GeneratedArt";
import { ProjectCoverModal } from "~/projects/components/ProjectCoverModal";
import { ProjectIcon } from "~/components/ProjectIcon";
import { PageBarMenuItems } from "~/components/shell/page-bar-slot";
import { ProjectIconDialog, ProjectIconPicker } from "~/projects/components/ProjectIconPicker";
import { SUMMARY_MAX } from "~/projects/lib/project-links";
import { type LoaderData } from "~/projects/components/detail/types";

function Summary({ summary, canEdit }: { summary: string | null; canEdit: boolean }) {
  const submit = useSubmit();
  const [draft, setDraft] = useState<string | null>(null);
  if (!canEdit) return summary ? <p className="text-sm text-os-on-band">{summary}</p> : null;
  if (draft === null) {
    return (
      <button
        type="button"
        onClick={() => setDraft(summary ?? "")}
        className={cn(
          "-mx-1 max-w-full cursor-text self-start rounded-md px-1 text-left text-sm transition-colors hover:bg-os-band-chip",
          summary ? "text-os-on-band" : "text-os-on-band-meta",
        )}
      >
        {summary ?? "Add a one-line summary"}
      </button>
    );
  }
  const save = () => {
    const next = draft.trim();
    setDraft(null);
    if (next !== (summary ?? "")) submit({ intent: "summary", summary: next }, { method: "post" });
  };
  return (
    <TextInput
      variant="bare"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (isComposing(e)) return;
        if (e.key === "Enter") {
          e.preventDefault();
          save();
        } else if (e.key === "Escape") {
          e.preventDefault();
          setDraft(null);
        }
      }}
      aria-label="Summary"
      placeholder="What the project is, in one line"
      maxLength={SUMMARY_MAX}
      autoFocus
      className="w-full max-w-reading border-b border-os-band-line text-sm text-os-on-band placeholder:text-os-on-band-meta focus:border-os-on-band"
    />
  );
}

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
  // the Settings tab, the one place that edits project scope.
  const [editingName, setEditingName] = useState(false);
  const [coverOpen, setCoverOpen] = useState(false);
  const [iconOpen, setIconOpen] = useState(false);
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
  const nameClasses = "text-2xl font-bold text-os-on-band";
  const titleCluster = (
    <>
      {/* Real project icon at the title's own size — the design prints the
          emoji inline with the heading. The picker renders the same glyph and
          opens on click, so read and edit look identical until you click. */}
      {canEdit && project.iconEmoji ? (
        <ProjectIconPicker
          iconEmoji={project.iconEmoji}
          editing
          onChange={(v) => saveHeader({ iconEmoji: v })}
        />
      ) : (
        project.iconEmoji && <ProjectIcon iconEmoji={project.iconEmoji} size="inherit" />
      )}
      {canEdit && editingName ? (
        <TextInput
          variant="bare"
          name="name"
          value={nameDraft}
          onChange={(e) => setNameDraft(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => {
            if (isComposing(e)) return;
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
        <h1 className={nameClasses}>
          {canEdit ? (
            <button
              type="button"
              title="Rename project"
              onClick={startRename}
              className="-mx-1 cursor-text rounded-md px-1 text-left transition-colors hover:bg-os-band-chip"
            >
              {project.name}
            </button>
          ) : (
            project.name
          )}
        </h1>
      )}
    </>
  );

  const subtitle = [partnerNames.join(", "), project.terms.map((t) => t.code).join(", ")]
    .filter(Boolean)
    .join(", ");
  const roles = project.domains.length > 0 ? project.domains : project.derivedDomains;
  const parsed = parseCover(project.imageUrl);
  return (
    <header
      data-testid="project-band"
      style={parsed ? { backgroundColor: cardColorHex(parsed.card) } : undefined}
      className={cn("@container flex gap-6 bg-os-band px-5 py-5 text-os-on-band sm:px-10 lg:px-16", PANE_BLEED_TOP_CLASS)}
    >
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-3">
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2.5">{titleCluster}</div>
          <Summary summary={project.summary} canEdit={canEdit} />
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
            <div className="flex items-center gap-1.5">
              {people.map((p) => (
                <Avatar
                  key={p.userId}
                  name={p.name}
                  photoUrl={p.photoUrl}
                  size="compact"
                />
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="relative hidden h-[104px] w-[278px] shrink-0 overflow-hidden rounded-xl @2xl:block">
        {parsed ? (
          <div className="h-full w-full" style={{ backgroundColor: coverGround(project.imageUrl!) }}>
            <CoverTile url={project.imageUrl!} />
          </div>
        ) : project.imageUrlResolved ? (
          <ThumbImage src={project.imageUrlResolved} className="h-full w-full object-cover" fallback={<GeneratedArt />} />
        ) : (
          <GeneratedArt />
        )}
      </div>
      {canEdit && (
        <PageBarMenuItems
          items={[
            {
              group: "contents",
              key: "icon",
              label: project.iconEmoji ? "Change icon" : "Add icon",
              icon: SmilePlus,
              onSelect: () => setIconOpen(true),
            },
            { group: "contents", key: "cover", label: "Change cover", icon: ImagePlus, onSelect: () => setCoverOpen(true) },
          ]}
        />
      )}
      {iconOpen && (
        <ProjectIconDialog
          iconEmoji={project.iconEmoji}
          onChange={(v) => saveHeader({ iconEmoji: v })}
          onClose={() => setIconOpen(false)}
        />
      )}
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
