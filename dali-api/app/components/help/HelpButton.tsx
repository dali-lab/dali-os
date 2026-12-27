import { CircleHelp } from "lucide-react";
import { useLocation } from "react-router";
import { PageBarMenuItems, pageBarTextButton } from "~/components/shell/page-bar-slot";
import { cn } from "~/lib/cn";
import { useSidePanel } from "~/components/side-panel/use-side-panel";
import { useIsMobile } from "~/hooks/useIsMobile";
import { Tooltip } from "~/components/ui/floating";
import { usePageHelp } from "./use-page-help";

export function HelpButton() {
  const { pathname } = useLocation();
  const [best] = usePageHelp(pathname);
  const { panel, open, close } = useSidePanel();
  const narrow = useIsMobile();
  if (!best) return null;
  const isOpen = panel?.type === "help";
  const toggle = () => (isOpen ? close() : open({ type: "help", id: best.slug }));
  if (narrow) {
    return <PageBarMenuItems items={[{ group: "link", key: "help", label: "Help", icon: CircleHelp, onSelect: toggle }]} />;
  }
  return (
    <Tooltip content={`Help: ${best.title}`}>
      <button
        type="button"
        onClick={toggle}
        aria-pressed={isOpen}
        className={cn(pageBarTextButton(isOpen), "max-md:hidden")}
      >
        <CircleHelp className="size-icon" aria-hidden />
        Help
      </button>
    </Tooltip>
  );
}
