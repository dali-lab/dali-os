import { X } from "lucide-react";
import { Modal } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { StatusChipLabel, StatusText } from "~/projects/progress/PropertyChip";
import type { PartnerEpicDetail } from "~/partners/lib/partner-project-view.server";

const fmtDay = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export function epicDatesLabel(epic: Pick<PartnerEpicDetail, "startsAt" | "endsAt">): string | null {
  if (!epic.startsAt || !epic.endsAt) return null;
  return `${fmtDay(epic.startsAt)} to ${fmtDay(epic.endsAt)}`;
}

export function PartnerEpicModal({ epic, onClose }: { epic: PartnerEpicDetail | null; onClose: () => void }) {
  const dates = epic ? epicDatesLabel(epic) : null;
  return (
    <Modal
      open={epic != null}
      onClose={onClose}
      labelledBy="epic-detail-title"
      containerClassName={modalCardClass("max-w-[560px]")}
    >
      {epic && (
        <div className="max-h-[80vh] overflow-y-auto">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <span className="os-type-badge os-type-badge--epic flex-shrink-0">Epic</span>
              <h2 id="epic-detail-title" className="truncate font-heading text-lg font-bold text-foreground">
                {epic.title}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="rounded p-1 text-muted-foreground/70 hover:bg-muted hover:text-foreground"
            >
              <X className="h-5 w-5" aria-hidden />
            </button>
          </div>
          <dl className="flex flex-col gap-3 text-sm">
            <div className="flex gap-6">
              <div>
                <dt className="os-field-label">Status</dt>
                <dd className="flex items-center gap-1.5 text-foreground">
                  <StatusChipLabel status={epic.status} />
                </dd>
              </div>
              {dates && (
                <div>
                  <dt className="os-field-label">Dates</dt>
                  <dd className="text-foreground">{dates}</dd>
                </div>
              )}
            </div>
            {epic.description && <p className="whitespace-pre-wrap text-foreground">{epic.description}</p>}
          </dl>
          {epic.stories.length > 0 && (
            <section className="mt-5">
              <h3 className="os-field-label mb-2">User stories</h3>
              <ul className="flex flex-col divide-y divide-os-container">
                {epic.stories.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <span className="min-w-0 truncate text-foreground">{s.title}</span>
                    <StatusText status={s.status} />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </Modal>
  );
}
