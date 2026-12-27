import { DocsLayout } from "~/components/docs/DocsLayout";
import type { OutlineItem } from "~/docs/model";
import type { HelpNavModel } from "~/help/nav";

export function HelpLayout({
  nav,
  outline = [],
  children,
}: {
  nav: HelpNavModel;
  outline?: OutlineItem[];
  children: React.ReactNode;
}) {
  return (
    <DocsLayout
      nav={nav.sections}
      outline={outline}
      navExtras={{
        label: "Help",
        links: nav.links,
        after: [
          { heading: "For Core", sections: nav.core },
          { heading: "For developers", sections: nav.developer },
        ],
      }}
    >
      {children}
    </DocsLayout>
  );
}
