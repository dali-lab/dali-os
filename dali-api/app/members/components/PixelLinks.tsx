import type { MouseEvent } from "react";
import { Link } from "react-router";
import { PIXEL_LAB_HREF, usePixelNavigate } from "~/components/pixel-transition/PixelTransition";
import "./pixel-links.css";

const LINKS = [
  { label: "My closet", to: "/alumni/closet" },
  { label: "DALI store", to: "/alumni/welcome" },
  { label: "Pixel lab", to: PIXEL_LAB_HREF },
];

export function PixelLinks() {
  const pixelNavigate = usePixelNavigate();
  const enterLab = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    pixelNavigate("enter", PIXEL_LAB_HREF, e.currentTarget);
  };
  return (
    <nav aria-label="Pixel character" className="order-last flex w-full gap-1.5 lg:order-none lg:w-auto lg:shrink-0 lg:flex-col">
      {LINKS.map(({ label, to }) => (
        <Link
          key={to}
          to={to}
          onClick={to === PIXEL_LAB_HREF ? enterLab : undefined}
          className="pixel-link flex-1 px-0 sm:flex-none sm:px-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-focus focus-visible:ring-offset-1"
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
