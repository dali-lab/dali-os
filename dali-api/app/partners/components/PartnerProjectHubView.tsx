import { useEffect, useState } from "react";
import { Link, useFetcher, useRevalidator } from "react-router";
import { CalendarPlus, ChevronDown, ChevronRight, Download, ExternalLink, Eye, Folder, X } from "lucide-react";
import { termCodeLabel } from "~/lib/display";
import { formatBytes } from "~/lib/upload-client";
import { categorize } from "~/lib/file-type";
import { Avatar } from "~/components/ui/Avatar";
import { Markdown } from "~/components/Markdown";
import { Modal } from "~/components/Modal";
import { Button, buttonClasses } from "~/components/ui/Button";
import { PartnerPeopleCard } from "~/partners/components/PartnerPeopleCard";
import { PartnerSurveyForm } from "~/partners/components/PartnerSurveyForm";
import { RequestMeetingModal } from "~/partners/components/RequestMeetingModal";
import { PartnerMeetingsSection } from "~/partners/components/PartnerMeetingsSection";
import { ProjectIcon } from "~/components/ProjectIcon";
import { EpicsTimeline } from "~/projects/components/EpicsTimeline";
import { PartnerRoadmap } from "~/projects/progress/timeline/PartnerRoadmap";
import { EpicDetail } from "~/projects/components/EpicSprintManager";
import type {
  PartnerDriveDoc,
  PartnerDriveFile,
  PartnerDriveFolder,
  PartnerProjectViewData,
  PartnerWrapUp,
} from "~/partners/lib/partner-project-view.server";

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

// One shared document. Indented when it sits inside a folder, so the tree
// reads the same way the project hub's Drive does.
function DriveDocRow({
  doc,
  pageHref,
  indent = false,
}: {
  doc: PartnerDriveDoc;
  pageHref: (pageId: string) => string;
  indent?: boolean;
}) {
  return (
    <Link
      to={pageHref(doc.id)}
      className={`flex items-center gap-3 px-4 py-3 text-sm transition hover:bg-muted/20 ${
        indent ? "pl-10" : ""
      }`}
    >
      <span>{doc.iconEmoji ?? "📄"}</span>
      <span className="min-w-0 flex-1 truncate font-medium text-foreground">
        {doc.title}
      </span>
      <span className="flex-shrink-0 text-xs text-muted-foreground">
        Updated {fmtDate(doc.updatedAt)}
      </span>
    </Link>
  );
}

// One shared upload. Opens the inline preview rather than navigating — the
// signed URL is already resolved in the loader.
function DriveFileRow({
  file,
  onPreview,
  indent = false,
}: {
  file: PartnerDriveFile;
  onPreview: (f: PartnerDriveFile) => void;
  indent?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={() => onPreview(file)}
      disabled={!file.downloadUrl}
      className={`flex w-full items-center gap-3 px-4 py-3 text-left text-sm transition ${
        indent ? "pl-10" : ""
      } ${
        file.downloadUrl
          ? "cursor-pointer hover:bg-muted/20"
          : "cursor-not-allowed opacity-60"
      }`}
    >
      <Eye className="h-4 w-4 flex-shrink-0 text-accent-teal" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium text-foreground">
          {file.title}
        </span>
        {(file.fileName || file.sizeBytes != null) && (
          <span className="block truncate text-xs text-muted-foreground">
            {[file.fileName, file.sizeBytes != null ? formatBytes(file.sizeBytes) : null]
              .filter(Boolean)
              .join(" · ")}
          </span>
        )}
      </span>
      <span className="flex-shrink-0 text-xs text-muted-foreground">
        {file.downloadUrl ? "Preview" : "Unavailable"}
      </span>
    </button>
  );
}

// A folder, collapsed until opened (the Finder/Drive convention the project
// hub follows). It only ever lists the items inside it that were shared.
function DriveFolderRow({
  folder,
  pageHref,
  onPreviewFile,
}: {
  folder: PartnerDriveFolder;
  pageHref: (pageId: string) => string;
  onPreviewFile: (f: PartnerDriveFile) => void;
}) {
  const [open, setOpen] = useState(false);
  const count = folder.docs.length + folder.files.length;
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm transition hover:bg-muted/20"
      >
        {open ? (
          <ChevronDown className="h-3.5 w-3.5 flex-shrink-0 text-muted-foreground" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 flex-shrink-0 text-muted-foreground" />
        )}
        <Folder className="h-4 w-4 flex-shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate font-medium text-foreground">
          {folder.title}
        </span>
        <span className="flex-shrink-0 text-xs text-muted-foreground">
          {count} item{count === 1 ? "" : "s"}
        </span>
      </button>
      {open && (
        <div className="border-t border-border divide-y divide-border bg-muted/10">
          {folder.docs.map((d) => (
            <DriveDocRow key={d.id} doc={d} pageHref={pageHref} indent />
          ))}
          {folder.files.map((f) => (
            <DriveFileRow key={f.id} file={f} onPreview={onPreviewFile} indent />
          ))}
        </div>
      )}
    </div>
  );
}

type NavSection = { id: string; label: string };

// Tracks which section is currently in view so the side nav can highlight it.
// Picks the topmost section whose top has scrolled past the header band.
function useActiveSection(ids: string[]): string {
  const [active, setActive] = useState(ids[0] ?? "");
  const key = ids.join(",");
  useEffect(() => {
    const els = ids
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => el !== null);
    if (els.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActive(visible[0].target.id);
      },
      // Active band sits just below the fixed navbar; a section counts once its
      // top clears the header and before it leaves the upper 40% of the view.
      { rootMargin: "-96px 0px -60% 0px" },
    );
    els.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return active;
}

// In-page table of contents. Sticky beside the sections on wide screens;
// hidden on narrow ones, where the page just scrolls.
function SectionNav({
  sections,
  active,
}: {
  sections: NavSection[];
  active: string;
}) {
  return (
    <nav className="hidden lg:block lg:w-44 lg:flex-shrink-0 lg:sticky lg:top-20 lg:self-start">
      <p className="mb-2 px-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">
        On this page
      </p>
      <ul className="flex flex-col gap-0.5">
        {sections.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              onClick={() =>
                document
                  .getElementById(s.id)
                  ?.scrollIntoView({ behavior: "smooth", block: "start" })
              }
              className={`w-full rounded-lg px-3 py-1.5 text-left text-sm transition ${
                active === s.id
                  ? "bg-os-accent/15 font-medium text-os-accent"
                  : "text-muted-foreground hover:bg-muted/50 hover:text-foreground"
              }`}
            >
              {s.label}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

// Renders the partner-facing read surface for a project. Shared by the real
// partner portal (partner.projects.$id.tsx) and the in-app preview any
// signed-in member can open from the project page
// (projects.$id.partner-view.tsx) — same content, different chrome around it
// via pageHref for shared-document links.
export function PartnerProjectHubView({
  data,
  pageHref,
  requestMeetingScope,
}: {
  data: PartnerProjectViewData;
  pageHref: (pageId: string) => string;
  /** Present only for the real partner portal (not the in-app member
   *  preview) — scopes the "Request a meeting" button + modal to this
   *  project's team. */
  requestMeetingScope?: { projectId: string };
}) {
  const {
    project,
    currentTermCode,
    team,
    timelineEpics,
    timelineTerms,
    progress,
    editableEpics,
    drive,
    meetings,
    pendingMeetingRequests,
    declinedMeetingRequests,
    contextLine,
    deploymentUrl,
    managers,
    daliContact,
    wrappedUp,
    wrapUp,
  } = data;
  const revalidator = useRevalidator();
  const [requestingMeeting, setRequestingMeeting] = useState(false);

  // Clicking a bar opens the project hub's own epic modal, read-only. A story
  // bar opens its epic, same as the hub — the story's detail lives inside that
  // modal, so there is no second dialog to route to.
  const [openEpicId, setOpenEpicId] = useState<string | null>(null);
  const openEpic = editableEpics.find((e) => e.id === openEpicId) ?? null;

  // Shared-file inline preview (mirrors the internal file view): clicking a
  // file opens it in a modal — image/PDF inline, everything else a download.
  const [previewFile, setPreviewFile] = useState<PartnerDriveFile | null>(null);

  const isDriveEmpty =
    drive.folders.length === 0 &&
    drive.docs.length === 0 &&
    drive.files.length === 0;

  const hasMeetingsContent =
    meetings.upcoming.length > 0 ||
    meetings.past.length > 0 ||
    pendingMeetingRequests.length > 0 ||
    declinedMeetingRequests.length > 0;
  const showMeetings = hasMeetingsContent || requestMeetingScope != null;

  // Section anchors for the side nav — only the ones actually rendered.
  const sections: NavSection[] = [
    { id: "roadmap", label: "Roadmap" },
    { id: "drive", label: "Drive" },
    ...(team.length > 0 ? [{ id: "team", label: "Team" }] : []),
    ...(showMeetings ? [{ id: "meetings", label: "Meetings" }] : []),
  ];
  const activeSection = useActiveSection(sections.map((s) => s.id));

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          {contextLine && <p className="text-sm text-os-grey">{contextLine}</p>}
          <h1 className="flex items-center gap-2 font-heading text-4xl font-medium text-foreground">
            <ProjectIcon iconEmoji={project.iconEmoji} size="lg" />
            <span className="min-w-0 truncate">{project.name}</span>
          </h1>
          {project.description && (
            <div className="mt-3">
              <Markdown>{project.description}</Markdown>
            </div>
          )}
        </div>
        {(deploymentUrl || requestMeetingScope) && (
          <div className="flex flex-wrap items-center gap-2">
            {deploymentUrl && (
              <a
                href={deploymentUrl}
                target="_blank"
                rel="noreferrer"
                className={buttonClasses("secondary", "md")}
              >
                <ExternalLink className="h-4 w-4" /> Open latest build
              </a>
            )}
            {requestMeetingScope && (
              <Button onClick={() => setRequestingMeeting(true)}>
                <CalendarPlus className="h-4 w-4" /> Request a meeting
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="lg:flex lg:items-start lg:gap-8">
        {sections.length > 1 && (
          <SectionNav sections={sections} active={activeSection} />
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-8">
      {wrappedUp && wrapUp && <WrapUpPanels wrapUp={wrapUp} />}
      {/* The roadmap — the project hub's own planning timeline, drawn from the
          same resolver, with the task level hidden. Partners want the shape of
          the work and when it lands, not the card-by-card breakdown. */}
      <section id="roadmap" className="scroll-mt-24">
        <h2 className="mb-3 font-heading text-[19px] font-semibold text-foreground">
          Roadmap
        </h2>
        {timelineEpics.length === 0 ? (
          <div className="rounded-os-card bg-os-card p-5 text-sm text-os-grey">
            Nothing on the roadmap yet. Work will appear here once the team
            plans it.
          </div>
        ) : (
          // `compact` because this is a read-only roadmap sitting among the
          // portal's own os cards, not the planning surface: the grid
          // sizes to its bars rather than holding the planning floor.
          progress ? (
            <PartnerRoadmap
              epics={timelineEpics}
              terms={timelineTerms}
              progress={progress}
              onOpenEpic={setOpenEpicId}
            />
          ) : (
            <EpicsTimeline
              epics={timelineEpics}
              terms={timelineTerms}
              hiddenLevels={["task"]}
              compact
              onEpicClick={setOpenEpicId}
              onStoryClick={(epicId) => setOpenEpicId(epicId)}
            />
          )
        )}
      </section>

      {/* Drive — one shelf for shared documents and shared files, the way the
          project hub's own Drive block reads. Folders hold whatever inside
          them was shared; everything else sits at the root. */}
      <section id="drive" className="scroll-mt-24">
        <h2 className="mb-3 flex items-center gap-2 font-heading text-[19px] font-semibold text-foreground">
          <Folder className="h-4 w-4" /> Drive
        </h2>
        {isDriveEmpty ? (
          <div className="rounded-os-card bg-os-card p-5 text-sm text-os-grey">
            The team hasn't shared any documents or files yet.
          </div>
        ) : (
          <div className="rounded-os-card bg-os-card divide-y divide-os-container">
            {drive.folders.map((f) => (
              <DriveFolderRow
                key={f.id}
                folder={f}
                pageHref={pageHref}
                onPreviewFile={setPreviewFile}
              />
            ))}
            {drive.docs.map((d) => (
              <DriveDocRow key={d.id} doc={d} pageHref={pageHref} />
            ))}
            {drive.files.map((f) => (
              <DriveFileRow key={f.id} file={f} onPreview={setPreviewFile} />
            ))}
          </div>
        )}
      </section>

      {/* Team */}
      {team.length > 0 && (
        <section id="team" className="scroll-mt-24">
          <h2 className="font-heading text-[19px] font-semibold text-foreground mb-3">
            Your DALI team{currentTermCode ? ` · ${termCodeLabel(currentTermCode)}` : ""}
          </h2>
          <div className="rounded-os-card bg-os-card p-5 grid gap-x-6 gap-y-4 sm:grid-cols-2">
            {team.map((m) => (
              <div key={m.name} className="flex items-center gap-3 min-w-0">
                <Avatar photoUrl={m.photoUrl} name={m.name} size="md" />
                <div className="min-w-0">
                  <span className="font-medium text-foreground block truncate">
                    {m.name}
                  </span>
                  <span className="text-xs text-muted-foreground block truncate">
                    {m.domains.join(", ")}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {requestingMeeting && requestMeetingScope && (
        <RequestMeetingModal
          scope={requestMeetingScope}
          onClose={() => setRequestingMeeting(false)}
          onSent={() => revalidator.revalidate()}
        />
      )}

      {previewFile && (
        <SharedFilePreviewModal
          file={previewFile}
          onClose={() => setPreviewFile(null)}
        />
      )}

      {/* The project hub's epic modal, in its read-only state. `canManage`
          false is what makes it read-only — every control it gates is an
          editor — so the write paths below can never fire; they satisfy the
          props rather than doing anything. No collab token either: the epic
          description's room isn't shared with partners, so the modal falls
          back to the plain-text description. */}
      <Modal
        open={openEpic != null}
        onClose={() => setOpenEpicId(null)}
        labelledBy="epic-detail-title"
        containerClassName="w-full max-w-[560px] my-auto os-modal-card"
      >
        {openEpic && (
          <EpicDetail
            projectId={project.id}
            epic={openEpic}
            storyOptions={[]}
            epicOptions={[]}
            timelineTerms={timelineTerms}
            canManage={false}
            busy={false}
            run={() => {}}
            api={async () => {}}
            collabToken={null}
            userName=""
            onClose={() => setOpenEpicId(null)}
            onDeleted={() => setOpenEpicId(null)}
          />
        )}
      </Modal>
        </div>
        <aside className="mt-8 flex flex-col gap-6 lg:mt-0 lg:w-80 lg:flex-shrink-0">
          {managers.length > 0 ? (
            <PartnerPeopleCard title="Project managers" people={managers} />
          ) : (
            <PartnerPeopleCard title="DALI contact" people={daliContact ? [daliContact] : []} />
          )}
          {showMeetings && (
            <PartnerMeetingsSection
              meetings={meetings}
              pendingRequests={pendingMeetingRequests}
              declinedRequests={declinedMeetingRequests}
              onRequestAnother={requestMeetingScope ? () => setRequestingMeeting(true) : undefined}
            />
          )}
        </aside>
      </div>
    </div>
  );
}

function WrapUpPanels({ wrapUp }: { wrapUp: PartnerWrapUp }) {
  const returnFetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const surveyFetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const returnBusy = returnFetcher.state !== "idle";
  const returnError = returnFetcher.data && "error" in returnFetcher.data ? returnFetcher.data.error : null;
  const requested = returnFetcher.data?.ok === true;
  const open = wrapUp.returnOpen || requested;
  const surveyError = surveyFetcher.data && "error" in surveyFetcher.data ? surveyFetcher.data.error : null;

  return (
    <>
      <section className="rounded-os-card bg-os-card p-5">
        <h2 className="mb-2 font-heading text-[19px] font-semibold text-foreground">Continue next term</h2>
        {open ? (
          <p className="text-sm text-foreground">A request for another term is already open.</p>
        ) : wrapUp.returnTerm ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-foreground">
              A request for {termCodeLabel(wrapUp.returnTerm.code)} carries over this project's goals and team size.
            </p>
            <Button
              disabled={returnBusy}
              onClick={() => returnFetcher.submit({ intent: "request-return" }, { method: "post" })}
            >
              Request another term
            </Button>
          </div>
        ) : null}
        {returnError && <p className="mt-2 text-xs text-destructive">{returnError}</p>}
      </section>

      {wrapUp.survey && (
        <section className="rounded-os-card bg-os-card p-5">
          <h2 className="mb-3 font-heading text-[19px] font-semibold text-foreground">Project survey</h2>
          <PartnerSurveyForm
            surveyForm={wrapUp.survey}
            inline
            submitting={surveyFetcher.state !== "idle"}
            serverError={surveyError}
            renderForm={({ children, ...props }) => (
              <surveyFetcher.Form method="post" action={`/partner/survey/${wrapUp.projectPartnerId}`} {...props}>
                {children}
              </surveyFetcher.Form>
            )}
          />
        </section>
      )}
    </>
  );
}

// Inline preview of a shared file (parity with the internal file view).
// Images and PDFs render from the short-lived signed URL; anything else falls
// back to a download prompt. Download stays one click away in the header.
function SharedFilePreviewModal({
  file,
  onClose,
}: {
  file: PartnerDriveFile;
  onClose: () => void;
}) {
  const url = file.downloadUrl ?? undefined;
  const saveUrl = file.saveUrl ?? undefined;
  const cat = categorize({
    fileName: file.fileName ?? file.title ?? "",
    contentType: file.contentType,
  });
  const isImage = cat === "image";
  const isFrame = cat === "pdf" || cat === "text";

  return (
    <Modal
      open
      onClose={onClose}
      labelledBy="shared-file-preview-title"
      containerClassName="os-modal-card max-w-3xl w-full my-auto max-h-[85vh] flex flex-col"
    >
      <div className="flex items-start justify-between gap-3 mb-3">
        <h2
          id="shared-file-preview-title"
          className="text-lg font-semibold text-foreground min-w-0 truncate"
        >
          {file.title}
        </h2>
        <div className="flex items-center gap-3 flex-shrink-0">
          {saveUrl && (
            <a
              href={saveUrl}
              className="inline-flex items-center gap-1 text-sm font-medium text-os-accent hover:underline"
            >
              <Download className="w-4 h-4" />
              Download
            </a>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="text-muted-foreground/70 hover:text-foreground rounded p-1 hover:bg-muted"
          >
            <X className="w-5 h-5" aria-hidden />
          </button>
        </div>
      </div>

      <div className="min-h-0 overflow-auto">
        {isImage ? (
          <img
            src={url}
            alt={file.title}
            className="max-w-full max-h-[70vh] mx-auto rounded-lg border border-border object-contain bg-muted/20"
          />
        ) : isFrame ? (
          <iframe
            src={url}
            title={file.title}
            className="w-full h-[70vh] rounded-lg border border-border bg-white"
          />
        ) : (
          <div className="rounded-lg border border-border bg-muted/20 px-4 py-10 text-center text-sm text-muted-foreground">
            <p>
              No inline preview for this file type
              {file.contentType ? ` (${file.contentType})` : ""}.
            </p>
            {saveUrl && (
              <a
                href={saveUrl}
                className="mt-3 inline-flex items-center gap-1 text-os-accent hover:underline"
              >
                <Download className="w-3.5 h-3.5" />
                Download to view
              </a>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
