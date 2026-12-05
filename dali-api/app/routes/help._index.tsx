import { Link } from "react-router";
import { Compass } from "lucide-react";
import { requireHelpPage } from "~/help/nav.server";
import { HELP_OVERVIEW_SLUG } from "~/help/nav";
import { HelpLayout } from "~/components/help/HelpLayout";
import type { Route } from "./+types/help._index";

export const meta: Route.MetaFunction = () => [{ title: "Help · DALI OS" }];

export async function loader({ request }: Route.LoaderArgs) {
  const { nav } = await requireHelpPage(request, HELP_OVERVIEW_SLUG);
  return { nav };
}

export default function HelpIndex({ loaderData }: Route.ComponentProps) {
  const { nav } = loaderData;
  const areas = [...nav.sections, ...nav.core];
  const hasGettingStarted = areas.some((a) => a.groups.some((g) => g.pages.some((p) => p.slug === "getting-started")));
  return (
    <HelpLayout nav={nav}>
      <main className="min-w-0 max-w-[760px] flex-1">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-os-fg">Help</h1>
            <p className="mt-2 text-sm text-os-grey">
              How to find your way around DALI OS and get things done in it.{" "}
              {hasGettingStarted ? (
                <>
                  New here? Start with{" "}
                  <Link to="/help/articles/getting-started" className="text-os-accent hover:underline">
                    Getting started
                  </Link>
                  , or take the guided tour of the sidebar.
                </>
              ) : (
                "New here? Take the guided tour of the sidebar."
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event("dali:start-tour"))}
            className="inline-flex items-center gap-2 rounded-md border border-border bg-card px-3 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-muted"
          >
            <Compass className="h-4 w-4" />
            Start guide
          </button>
        </div>
        <div className="mt-8">
          {areas.map((area) => (
            <section key={area.key} aria-labelledby={`area-${area.key}`} className="border-t border-os-container py-5">
              <h2 id={`area-${area.key}`} className="text-base font-semibold text-os-fg">
                {area.title}
              </h2>
              {area.description ? <p className="mt-1 text-sm text-os-grey">{area.description}</p> : null}
              <ul className="mt-3 columns-1 gap-x-8 sm:columns-2">
                {area.groups
                  .flatMap((g) => g.pages)
                  .map((page) => (
                    <li key={page.slug} className="break-inside-avoid py-0.5">
                      <Link to={page.href} className="text-sm text-os-accent hover:underline">
                        {page.title}
                      </Link>
                    </li>
                  ))}
              </ul>
            </section>
          ))}
        </div>
      </main>
    </HelpLayout>
  );
}
