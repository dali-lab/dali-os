import { useEffect, useRef } from "react";
import { Search } from "lucide-react";
import { Tooltip } from "~/components/ui/floating";

export function SearchEventsButton({
  open,
  onToggle,
  shortcutEnabled,
  className,
}: {
  open: boolean;
  onToggle: (anchor: DOMRect | null) => void;
  shortcutEnabled: boolean;
  className: string;
}) {
  const ref = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!shortcutEnabled || open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (!ref.current) return;
      e.preventDefault();
      onToggle(ref.current.getBoundingClientRect());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shortcutEnabled, open, onToggle]);

  return (
    <Tooltip content="Search events (/)">
      <button
        ref={ref}
        type="button"
        onClick={(e) => onToggle(open ? null : e.currentTarget.getBoundingClientRect())}
        aria-label="Search events"
        aria-expanded={open}
        aria-keyshortcuts="/"
        className={className}
      >
        <Search className="size-icon" />
      </button>
    </Tooltip>
  );
}
