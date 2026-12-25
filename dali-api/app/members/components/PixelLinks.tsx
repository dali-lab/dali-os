import type { MouseEvent } from "react";
import { Link } from "react-router";
import { Gamepad2, Shirt, Store } from "lucide-react";
import { PIXEL_LAB_HREF, usePixelNavigate } from "~/components/pixel-transition/PixelTransition";
import { Tooltip } from "~/components/ui/floating";

const LINKS = [
  { label: "My closet", to: "/alumni/closet", icon: Shirt },
  { label: "DALI store", to: "/alumni/welcome", icon: Store },
  { label: "Pixel lab", to: PIXEL_LAB_HREF, icon: Gamepad2 },
];

export function PixelLinks() {
  const pixelNavigate = usePixelNavigate();
  const enterLab = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    pixelNavigate("enter", PIXEL_LAB_HREF, e.currentTarget);
  };
  return (
    <nav aria-label="Pixel character" className="flex items-center gap-1">
      {LINKS.map(({ label, to, icon: Icon }) => (
        <Tooltip key={to} content={label}>
          <Link
            to={to}
            aria-label={label}
            onClick={to === PIXEL_LAB_HREF ? enterLab : undefined}
            className="inline-flex items-center justify-center rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-focus focus-visible:ring-offset-1 touch:min-h-[40px] touch:min-w-[40px]"
          >
            <Icon className="h-4 w-4" aria-hidden />
          </Link>
        </Tooltip>
      ))}
    </nav>
  );
}
