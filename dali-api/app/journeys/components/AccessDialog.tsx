import { useEffect } from "react";
import { useFetcher } from "react-router";
import { HelpCircle, X } from "lucide-react";
import { Modal } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { SkeletonRows } from "~/components/ui/Skeleton";
import { IconButton } from "~/components/ui/IconButton";
import type { loader as accessLoader } from "~/journeys/routes/journeys.access";
import { accessPath } from "~/journeys/lib/paths";
import { JourneyAccessDetail } from "./JourneyAccess";

/** Who can edit one journey. */
export function AccessDialog({ journeyId, onClose }: { journeyId: string; onClose: () => void }) {
  const fetcher = useFetcher<typeof accessLoader>();
  useEffect(() => {
    fetcher.load(accessPath(journeyId));
    // Load once per journey; the router reloads it after each access change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [journeyId]);
  const loaded = fetcher.data;

  return (
    <Modal open onClose={onClose} labelledBy="journey-access-title" containerClassName={modalCardClass("large")}>
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <h2 id="journey-access-title" className="text-base font-semibold text-foreground">
            Access
          </h2>
          <IconButton
            label="What each role can do"
            tooltip={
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
            icon={HelpCircle}
          />
        </div>
        <IconButton label="Close" icon={X} size="md" onClick={onClose} />
      </div>
      {loaded && "entry" in loaded ? (
        <JourneyAccessDetail entry={loaded.entry} people={loaded.people} viewerId={loaded.viewerId} />
      ) : (
        <SkeletonRows rows={3} />
      )}
    </Modal>
  );
}
