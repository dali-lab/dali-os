import { useEffect, useState } from "react";
import { useFetcher } from "react-router";
import { HelpCircle, ShieldCheck, X } from "lucide-react";
import { Modal } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { buttonClasses } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";
import { Tooltip } from "~/components/ui/floating";
import type { loader as accessLoader } from "~/journeys/routes/journeys.access";
import { accessPath } from "~/journeys/lib/paths";
import { JourneyAccessDetail } from "./JourneyAccess";

/** Who can edit one journey, opened from that journey's Access button. */
export function AccessButton({ journeyId, variant = "icon", size = "sm" }: { journeyId: string; variant?: "icon" | "button"; size?: "sm" | "md" }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {variant === "icon" ? (
        <IconButton label="Access" icon={ShieldCheck} onClick={() => setOpen(true)} />
      ) : (
        <button type="button" onClick={() => setOpen(true)} className={buttonClasses("secondary", size)}>
          <ShieldCheck className={size === "md" ? "h-4 w-4" : "h-3.5 w-3.5"} aria-hidden />
          Access
        </button>
      )}
      {open && <AccessDialog journeyId={journeyId} onClose={() => setOpen(false)} />}
    </>
  );
}

function AccessDialog({ journeyId, onClose }: { journeyId: string; onClose: () => void }) {
  const fetcher = useFetcher<typeof accessLoader>();
  useEffect(() => {
    fetcher.load(accessPath(journeyId));
    // Load once per journey; the router reloads it after each access change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [journeyId]);
  const loaded = fetcher.data;

  return (
    <Modal open onClose={onClose} labelledBy="journey-access-title" containerClassName={modalCardClass("max-w-2xl")}>
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <h2 id="journey-access-title" className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            Access
          </h2>
          <Tooltip
            variant="rich"
            content={
              <dl className="grid max-w-xs gap-2 text-xs leading-5">
                <div>
                  <dt className="font-medium text-foreground">Owner</dt>
                  <dd className="text-muted-foreground">Edits and publishes content, deletes the journey, and manages access.</dd>
                </div>
                <div>
                  <dt className="font-medium text-foreground">Can edit</dt>
                  <dd className="text-muted-foreground">Edits and publishes content.</dd>
                </div>
                <div>
                  <dt className="font-medium text-foreground">Everyone else</dt>
                  <dd className="text-muted-foreground">Takes the journey once it's published.</dd>
                </div>
              </dl>
            }
          >
            <button type="button" aria-label="What each role can do" className="text-os-muted transition-colors hover:text-foreground">
              <HelpCircle className="h-3.5 w-3.5" aria-hidden />
            </button>
          </Tooltip>
        </div>
        <IconButton label="Close" icon={X} onClick={onClose} />
      </div>
      {loaded && "entry" in loaded ? (
        <JourneyAccessDetail entry={loaded.entry} people={loaded.people} viewerId={loaded.viewerId} />
      ) : (
        <p className="py-10 text-center text-sm text-muted-foreground">Loading</p>
      )}
    </Modal>
  );
}
