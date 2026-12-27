import type { MouseEvent } from "react";
import { ExternalLink } from "lucide-react";
import { desktopVersion } from "~/lib/desktop";
import { useToast } from "./toast";
import { IconLink } from "./IconButton";

type Props = {
  href: string;
  // The desktop app has no tabs and only hands cross-origin URLs to the browser.
  externalHref?: () => Promise<string>;
  iconClassName?: string;
};

export function OpenInNewTab({ href, externalHref, iconClassName }: Props) {
  const toast = useToast();

  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (!externalHref || desktopVersion() == null) return;
    e.preventDefault();
    externalHref().then(
      (url) => window.location.assign(url),
      () => toast.error("The file couldn't be opened. Try again."),
    );
  };

  return (
    <IconLink
      label="Open in a new tab"
      icon={ExternalLink}
      size="md"
      iconClassName={iconClassName}
      href={href}
      target="_blank"
      rel="noreferrer"
      onClick={onClick}
    />
  );
}
