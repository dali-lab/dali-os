import { Sparkles } from "lucide-react";
import { PAGE_BAR_ICON_ON_PHONE, pageBarTextButton } from "~/components/shell/page-bar-slot";
import { cn } from "~/lib/cn";
import { Tooltip } from "~/components/ui/floating";
import { ASK_SHORTCUT } from "~/lib/shortcuts";
import { useEffect } from "react";
import { loadAskPanel } from "./load-ask-panel";
import { useAskShortcut, useOpenAsk } from "./use-ask";

export function AskButton() {
  const { isOpen, toggle } = useOpenAsk();
  useAskShortcut(true, toggle);
  useEffect(() => {
    const idle = window.requestIdleCallback ?? ((fn: () => void) => window.setTimeout(fn, 1));
    const cancel = window.cancelIdleCallback ?? window.clearTimeout;
    const handle = idle(() => void loadAskPanel());
    return () => cancel(handle);
  }, []);
  return (
    <Tooltip content={`Ask DALI · ${ASK_SHORTCUT}`}>
      <button type="button" onClick={toggle} aria-pressed={isOpen} className={cn(pageBarTextButton(isOpen), PAGE_BAR_ICON_ON_PHONE)}>
        <Sparkles className="size-icon" aria-hidden />
        <span className="max-md:sr-only">Ask</span>
      </button>
    </Tooltip>
  );
}
