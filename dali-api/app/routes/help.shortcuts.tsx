import { PageTitle } from "~/components/PageTitle";
import type { Route } from "./+types/help.shortcuts";
import { SHORTCUT_SECTIONS, type ShortcutSection } from "~/lib/shortcuts";
import { requireHelpPage } from "~/help/nav.server";
import { HELP_NAV, HELP_ROOT, locateHelpArticle } from "~/help/nav";
import { HelpLayout } from "~/components/help/HelpLayout";

export const meta: Route.MetaFunction = () => [{ title: "Keyboard shortcuts · Help · DALI OS" }];

export const handle = {
  breadcrumbTrail: (d: unknown) => {
    const page = d as { section?: string | null } | undefined;
    return [
      { label: "Help", to: HELP_ROOT },
      ...(page?.section ? [{ label: page.section }] : []),
      { label: "Keyboard shortcuts" },
    ];
  },
};

export async function loader({ request }: Route.LoaderArgs) {
  const { nav } = await requireHelpPage(request, "shortcuts");
  return { nav, section: locateHelpArticle(HELP_NAV, "shortcuts") };
}

export default function HelpShortcutsPage({ loaderData }: Route.ComponentProps) {
  return (
    <HelpLayout nav={loaderData.nav}>
      <main className="min-w-0 max-w-[760px] flex-1">
        <PageTitle>Keyboard shortcuts</PageTitle>
        <p className="mt-2 text-sm text-muted-foreground">
          On Windows and Linux, use <Kbd>Ctrl</Kbd> wherever <Kbd>⌘</Kbd> is shown and <Kbd>Alt</Kbd> wherever{" "}
          <Kbd>⌥</Kbd> is shown.
        </p>
        {SHORTCUT_SECTIONS.map((section) => (
          <Section key={section.title} section={section} />
        ))}
      </main>
    </HelpLayout>
  );
}

function Section({ section }: { section: ShortcutSection }) {
  return (
    <section className="mt-6">
      <h2 className="text-lg font-semibold text-foreground">{section.title}</h2>
      <table className="mt-3 w-full text-sm">
        <tbody>
          {section.rows.map(({ keys, action }) => (
            <tr key={`${keys} ${action}`} className="border-b border-border last:border-b-0">
              <td className="w-48 py-2 align-top">
                <Kbd>{keys}</Kbd>
              </td>
              <td className="py-2 text-foreground">{action}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="rounded-md border border-border bg-card px-1.5 py-0.5 font-mono text-xs text-foreground">{children}</kbd>
  );
}
