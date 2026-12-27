import { useEffect, useRef, useState } from "react";
import { useFetcher, useRevalidator } from "react-router";
import { FileText, MoreHorizontal, Plus, Upload } from "lucide-react";
import { Modal, ModalCancel, ModalHeader } from "~/components/Modal";
import { modalCardClass, useOsChrome } from "~/components/os-chrome";
import { SectionHeading } from "~/components/SectionHeading";
import { Button } from "~/components/ui/Button";
import { useDialog } from "~/components/ui/dialog";
import { Menu } from "~/components/ui/floating";
import { IconButton } from "~/components/ui/IconButton";
import { Notice } from "~/components/ui/Notice";
import { useToast } from "~/components/ui/toast";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { cn } from "~/lib/cn";
import { formatDateShort } from "~/lib/display";
import type { ProfilePageData } from "~/members/lib/profile-page.server";
import { formatMonthRange, workModeLabel, type WorkExperienceItem } from "~/members/lib/work-experience";
import { ImportWorkHistoryModal } from "./ImportWorkHistoryModal";
import { PROFILE_CARD } from "./profile-styles";
import { WorkExperienceFields, type WorkExperienceFieldValues } from "./WorkExperienceFields";

export function showsWorkCard(experiences: WorkExperienceItem[], canEdit: boolean, resume: ProfilePageData["resume"]) {
  return experiences.length > 0 || canEdit || !!resume;
}

export function WorkExperienceCard({
  memberId,
  experiences,
  canEdit,
  isSelf,
  resume,
}: {
  memberId: string;
  experiences: WorkExperienceItem[];
  canEdit: boolean;
  isSelf: boolean;
  resume: ProfilePageData["resume"];
}) {
  const [editing, setEditing] = useState<WorkExperienceItem | "new" | null>(null);
  const [importing, setImporting] = useState(false);
  const remove = useFetcher();
  const { confirm } = useDialog();

  async function onDelete(w: WorkExperienceItem) {
    const ok = await confirm({
      title: `Remove ${w.position} at ${w.company}?`,
      confirmLabel: "Remove",
      tone: "destructive",
    });
    if (ok) void remove.submit({ intent: "delete-experience", experienceId: w.id }, { method: "post" });
  }

  if (!showsWorkCard(experiences, canEdit, resume)) return null;

  return (
    <article className={cn("@container", PROFILE_CARD)}>
      <SectionHeading
        title="Work experience"
        actions={
          canEdit && (
            <>
              {isSelf && (
                <Button variant="secondary" size="sm" onClick={() => setImporting(true)}>
                  <Upload className="size-icon-sm" aria-hidden />
                  Import
                </Button>
              )}
              <Button variant="secondary" size="sm" onClick={() => setEditing("new")}>
                <Plus className="size-icon-sm" aria-hidden />
                Add
              </Button>
            </>
          )
        }
      />
      {resume && <ResumeLine memberId={memberId} resume={resume} isSelf={isSelf} />}
      {experiences.length === 0 && <p className="text-sm text-muted-foreground">No work experience yet.</p>}
      <ul className="flex flex-col empty:hidden">
        {experiences.map((w) => {
          const place = [w.location, workModeLabel(w.workMode)].filter(Boolean).join(" · ");
          return (
            <li key={w.id} className="flex flex-col gap-2 border-b border-border py-3 last:border-b-0 last:pb-0">
              <div className="flex items-start gap-3">
                <div className="flex min-w-0 flex-1 flex-col gap-0.5 wrap-anywhere">
                  <div className="flex flex-col @xs:flex-row @xs:items-baseline @xs:justify-between @xs:gap-4">
                    <p className="min-w-0 text-sm font-semibold text-foreground">{w.position}</p>
                    <p className="shrink-0 text-sm tabular-nums text-muted-foreground">{formatMonthRange(w.startMonth, w.endMonth)}</p>
                  </div>
                  <div className="flex flex-col text-sm text-muted-foreground @xs:flex-row @xs:items-baseline @xs:justify-between @xs:gap-4">
                    <p className="min-w-0">{w.company}</p>
                    {place && <p className="@xs:max-w-[55%] @xs:text-right">{place}</p>}
                  </div>
                </div>
                {canEdit && (
                  <Menu
                    align="right"
                    ariaLabel={`${w.position} actions`}
                    trigger={<IconButton label={`Change ${w.position}`} tooltip="Change job" icon={MoreHorizontal} />}
                  >
                    <Menu.Item onSelect={() => setEditing(w)}>Edit</Menu.Item>
                    <Menu.Item destructive onSelect={() => void onDelete(w)}>
                      Remove
                    </Menu.Item>
                  </Menu>
                )}
              </div>
              {w.description && <p className="whitespace-pre-line text-sm text-foreground wrap-anywhere">{w.description}</p>}
            </li>
          );
        })}
      </ul>
      {editing && <WorkExperienceModal experience={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {importing && <ImportWorkHistoryModal memberId={memberId} existing={experiences} onClose={() => setImporting(false)} />}
    </article>
  );
}

const RESUME_ACTION_CLASS = "font-semibold text-muted-foreground hover:text-foreground transition-colors";

function ResumeLine({
  memberId,
  resume,
  isSelf,
}: {
  memberId: string;
  resume: NonNullable<ProfilePageData["resume"]>;
  isSelf: boolean;
}) {
  const revalidator = useRevalidator();
  const { confirm } = useDialog();
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const endpoint = `/api/members/${memberId}/resume`;
  const timeZone = useUserTimeZone();

  async function send(init: RequestInit): Promise<void> {
    setBusy(true);
    try {
      const res = await fetch(endpoint, init);
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        toast.error(data?.error ?? "Something went wrong. Try again.");
        return;
      }
      void revalidator.revalidate();
    } finally {
      setBusy(false);
    }
  }

  function replace(file: File | undefined) {
    if (!file) return;
    const body = new FormData();
    body.set("file", file);
    void send({ method: "POST", body });
  }

  async function remove() {
    const ok = await confirm({
      title: "Remove your resume?",
      description: resume.fileName,
      confirmLabel: "Remove",
      tone: "destructive",
    });
    if (ok) void send({ method: "DELETE" });
  }

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
      <span className="flex min-w-0 flex-1 basis-40 items-center gap-2">
        <FileText className="size-icon shrink-0" aria-hidden />
        <span className="min-w-0 truncate text-foreground" title={resume.fileName}>
          {resume.fileName}
        </span>
      </span>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span>Uploaded {formatDateShort(resume.uploadedAt, timeZone)}</span>
      <a href={endpoint} target="_blank" rel="noreferrer" className={RESUME_ACTION_CLASS}>
        View
      </a>
      {isSelf && (
        <>
          <button type="button" disabled={busy} onClick={() => inputRef.current?.click()} className={RESUME_ACTION_CLASS}>
            Replace
          </button>
          <button type="button" disabled={busy} onClick={() => void remove()} className={RESUME_ACTION_CLASS}>
            Remove
          </button>
          <input
            ref={inputRef}
            type="file"
            accept=".pdf"
            aria-label="Replace resume"
            className="sr-only"
            onChange={(e) => {
              replace(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </>
      )}
      </span>
    </div>
  );
}

function WorkExperienceModal({
  experience,
  onClose,
}: {
  experience: WorkExperienceItem | null;
  onClose: () => void;
}) {
  const fetcher = useFetcher<{ error?: string } | null>();
  const { formClass } = useOsChrome();
  const [values, setValues] = useState<WorkExperienceFieldValues>({
    company: experience?.company ?? "",
    position: experience?.position ?? "",
    description: experience?.description ?? "",
    location: experience?.location ?? "",
    workMode: experience?.workMode ?? "",
    startMonth: experience?.startMonth ?? "",
    endMonth: experience?.endMonth ?? "",
    current: experience ? experience.endMonth === null : false,
  });
  const busy = fetcher.state !== "idle";

  // The action answers null on success and { error } otherwise.
  const submitted = useRef(false);
  useEffect(() => {
    if (fetcher.state !== "idle") {
      submitted.current = true;
    } else if (submitted.current) {
      submitted.current = false;
      if (!fetcher.data?.error) onClose();
    }
  }, [fetcher.state, fetcher.data, onClose]);

  return (
    <Modal
      open
      onClose={onClose}
      labelledBy="work-experience-title"
      disableEscape={busy}
      containerClassName={modalCardClass("medium")}
    >
      <ModalHeader
        titleId="work-experience-title"
        title={experience ? "Edit job" : "Add job"}
        onClose={onClose}
      />
      <fetcher.Form method="post" className={cn("flex flex-col gap-4", formClass)}>
        <input type="hidden" name="intent" value="save-experience" />
        {experience && <input type="hidden" name="experienceId" value={experience.id} />}
        {fetcher.data?.error && (
          <Notice tone="danger">
            {fetcher.data.error}
          </Notice>
        )}

        <WorkExperienceFields
          value={values}
          onChange={(patch) => setValues((v) => ({ ...v, ...patch }))}
        />

        <div className="flex justify-end gap-2">
          <ModalCancel onCancel={onClose} disabled={busy} />
          <Button type="submit" pending={busy}>
            Save
          </Button>
        </div>
      </fetcher.Form>
    </Modal>
  );
}
