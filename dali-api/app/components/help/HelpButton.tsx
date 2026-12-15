import { CircleHelp } from "lucide-react";
import { useLocation } from "react-router";
import { pageBarTextButton } from "~/components/shell/page-bar-slot";
import { useSidePanel } from "~/components/side-panel/use-side-panel";
import { Tooltip } from "~/components/ui/floating";
import { usePageHelp } from "./use-page-help";

export function HelpButton() {
  const { pathname } = useLocation();
  const [best] = usePageHelp(pathname);
  const { panel, open, close } = useSidePanel();
  if (!best) return null;
  const isOpen = panel?.type === "help";
  return (
    <Tooltip content={`Help: ${best.title}`}>
      <button
        type="button"
        onClick={() => (isOpen ? close() : open({ type: "help", id: best.slug }))}
        aria-pressed={isOpen}
        className={pageBarTextButton(isOpen)}
      >
        <CircleHelp className="h-4 w-4" aria-hidden />
        Help
      </button>
    </Tooltip>
  );
}
