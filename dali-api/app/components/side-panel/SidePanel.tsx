import { lazy, Suspense, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { PanelFrame } from "~/components/side-panel/PanelFrame";
import { useAltClickOpensBeside, useCarryPageScroll, useKeepSidePanel, useSidePanel } from "~/components/side-panel/use-side-panel";
import { cn } from "~/lib/cn";
import { formatSidePanel } from "~/lib/side-panel";
import { loadAskPanel } from "~/ask/components/load-ask-panel";
import { PAGE_SCROLLER_ATTR } from "~/drive/lib/page-scroll";

// The editor is heavy and most pages never open a panel, so it loads on demand.
const DocumentPanel = lazy(() => import("~/components/side-panel/DocumentPanel"));
const AskPanel = lazy(loadAskPanel);
const HelpPanel = lazy(() => import("~/components/side-panel/HelpPanel"));

/** The routed page with the side panel beside it, when the url names one. */
export function SidePanelHost({ children }: { children: ReactNode }) {
  const { panel, close } = useSidePanel();
  useAltClickOpensBeside();
  useKeepSidePanel();
  const pageRef = useCarryPageScroll(panel !== null);
  return (
    <div
      className={cn(
        "flex min-h-0 min-w-0 flex-1 items-start",
        panel && "md:h-[calc(100dvh-var(--os-shell-header-h,0px))]",
      )}
    >
      <div
        ref={pageRef}
        {...(panel ? { [PAGE_SCROLLER_ATTR]: "" } : {})}
        className={cn(
          "flex min-h-0 min-w-0 flex-1 flex-col self-stretch",
          panel && "md:overflow-y-auto md:[--os-shell-header-h:0px]",
        )}
      >
        {children}
      </div>
      {panel && (
                <Suspense
          fallback={
            <PanelFrame panel={panel} title="" onClose={close}>
              <div className="flex justify-center py-12">
                <Loader2 className="h-5 w-5 animate-spin text-os-accent motion-reduce:animate-none" />
              </div>
            </PanelFrame>
          }
        >
          {panel.type === "ask" ? (
            <AskPanel panel={panel} onClose={close} />
          ) : panel.type === "help" ? (
            <HelpPanel key={formatSidePanel(panel)} panel={panel} onClose={close} />
          ) : (
            <DocumentPanel key={formatSidePanel(panel)} panel={panel} onClose={close} />
          )}
        </Suspense>
              )}
    </div>
  );
}
