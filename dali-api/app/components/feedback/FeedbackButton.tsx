import type { ReactElement } from "react";
import { Z } from "~/components/ui/z";
import { createPortal } from "react-dom";
import { MessageSquarePlus, MessagesSquare, PenLine } from "lucide-react";
import { Menu, MenuItem, Tooltip } from "~/components/ui/floating";
import { cn } from "~/lib/cn";
import { useFeedbackComposer } from "./FeedbackComposer";

/**
 * The shell's feedback button. Two paths: open the feature request feed, or
 * write a request, which starts on a drag-to-select screenshot of the page
 * wherever the browser can share the tab.
 */
export function FeedbackButton({
  pagePath,
  onOpenFeed,
  mobileSlot,
}: {
  /** Where the user is, recorded on the request. */
  pagePath: string;
  onOpenFeed: () => void;
  mobileSlot?: HTMLElement | null;
}) {
  const composer = useFeedbackComposer({ pagePath, fetcherKey: "os-feedback-create" });
  const menu = (trigger: ReactElement) => (
    <Menu align="right" ariaLabel="Feedback" trigger={trigger}>
      <MenuItem icon={<MessagesSquare className="size-icon" />} onSelect={onOpenFeed}>
        View requests
      </MenuItem>
      <MenuItem icon={<PenLine className="size-icon" />} onSelect={composer.startWithCapture}>
        Send feedback
      </MenuItem>
    </Menu>
  );

  return (
    <>
      {!composer.capturing && (
        <div
          className={cn(
            "fixed bottom-4 right-4 md:right-[calc(1rem+var(--side-panel-w,0px))] print:hidden",
            Z.chrome,
            mobileSlot && "max-md:hidden",
          )}
        >
          {menu(
            <Tooltip content="Send feedback or view requests" placement="left">
              <button
                type="button"
                aria-label="Feedback"
                className="flex h-12 w-12 items-center justify-center rounded-full border border-border bg-popover text-muted-foreground shadow-[0_8px_24px_var(--color-os-shadow)] transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <MessageSquarePlus className="size-icon-lg" aria-hidden />
              </button>
            </Tooltip>,
          )}
        </div>
      )}
      {mobileSlot &&
        !composer.capturing &&
        createPortal(
          menu(
            <button
              type="button"
              aria-label="Feedback"
              className="inline-flex items-center justify-center p-1.5 text-muted-foreground hover:text-foreground touch:min-h-[40px] touch:min-w-[40px]"
            >
              <MessageSquarePlus className="size-icon-lg" aria-hidden />
            </button>,
          ),
          mobileSlot,
        )}
      {composer.ui}
    </>
  );
}
