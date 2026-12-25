import { useEffect } from "react";
import { useFetcher } from "react-router";
import { HelpCircle } from "lucide-react";
import { Modal, ModalHeader } from "~/components/Modal";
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
      <ModalHeader
        titleId="journey-access-title"
        title="Access"
        onClose={onClose}
        actions={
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
        }
      />
      {loaded && "entry" in loaded ? (
        <JourneyAccessDetail entry={loaded.entry} people={loaded.people} viewerId={loaded.viewerId} />
      ) : (
        <SkeletonRows rows={3} />
      )}
    </Modal>
  );
}
