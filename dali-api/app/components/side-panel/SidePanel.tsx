import { lazy, Suspense, useSyncExternalStore, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { PanelFrame } from "~/components/side-panel/PanelFrame";
import { SidePanelSlotProvider, useSidePanelSlot } from "~/components/side-panel/slot";
import {
  useAltClickOpensBeside,
  useCarryPageScroll,
  useKeepSidePanel,
  useNamedRecordPanel,
  useSidePanel,
} from "~/components/side-panel/use-side-panel";
import { cn } from "~/lib/cn";
import { formatSidePanel } from "~/lib/side-panel";
import { loadAskPanel } from "~/ask/components/load-ask-panel";
import { PAGE_SCROLLER_ATTR } from "~/drive/lib/page-scroll";

const DocumentPanel = lazy(() => import("~/components/side-panel/DocumentPanel"));
const AskPanel = lazy(loadAskPanel);
const HelpPanel = lazy(() => import("~/components/side-panel/HelpPanel"));

const subscribeNever = () => () => {};

export function SidePanelHost({ children }: { children: ReactNode }) {
  return (
    <SidePanelSlotProvider>
      <SidePanelHostInner>{children}</SidePanelHostInner>
    </SidePanelSlotProvider>
  );
}

function SidePanelHostInner({ children }: { children: ReactNode }) {
  const { panel, close } = useSidePanel();
  const record = useNamedRecordPanel();
  const slot = useSidePanelSlot();
  const hydrated = useSyncExternalStore(subscribeNever, () => true, () => false);
  useAltClickOpensBeside();
  useKeepSidePanel();
  const open = panel !== null || record !== null;
  const pageRef = useCarryPageScroll(open);
  const skeleton = record !== null && !hydrated && !slot?.occupied;
  return (
    <div
      className={cn(
        "flex min-h-0 min-w-0 flex-1 items-start",
        open && "md:h-[calc(100dvh-var(--os-shell-header-h,0px))]",
      )}
    >
      <div
        ref={pageRef}
        data-panel-avoid=""
        {...(open ? { [PAGE_SCROLLER_ATTR]: "" } : {})}
        className={cn(
          "flex min-h-0 min-w-0 flex-1 flex-col self-stretch",
          open && "md:overflow-y-auto md:[--os-shell-header-h:0px]",
          skeleton && "lg:mr-[var(--side-panel-w,480px)]",
        )}
      >
        {children}
      </div>
      {skeleton && record && (
        <PanelFrame panel={record} title="" onClose={close}>
          <div aria-hidden className="h-full" />
        </PanelFrame>
      )}
      {panel && (
        <Suspense
          fallback={
            <PanelFrame panel={panel} title="" onClose={close}>
              <div className="flex justify-center py-12">
                <Loader2 className="h-5 w-5 animate-spin text-os-accent-ink motion-reduce:animate-none" />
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
