import { PageTitle } from "~/components/PageTitle";
import { useOsChrome } from "~/components/os-chrome";
import { Link } from "react-router";
import { Compass } from "lucide-react";
import { requireHelpPage } from "~/help/nav.server";
import { HELP_OVERVIEW_SLUG } from "~/help/nav";
import { HelpLayout } from "~/components/help/HelpLayout";
import { buttonClasses } from "~/components/ui/Button";
import type { Route } from "./+types/help._index";

export const meta: Route.MetaFunction = () => [{ title: "Help · DALI OS" }];

export async function loader({ request }: Route.LoaderArgs) {
  const { nav } = await requireHelpPage(request, HELP_OVERVIEW_SLUG);
  return { nav };
}

export default function HelpIndex({ loaderData }: Route.ComponentProps) {
  const { nav } = loaderData;
  const { pageTitle } = useOsChrome();
  const areas = [...nav.sections, ...nav.core];
  const hasGettingStarted = areas.some((a) => a.groups.some((g) => g.pages.some((p) => p.slug === "getting-started")));
  return (
    <HelpLayout nav={nav}>
      <main className="@container min-w-0 max-w-[760px] flex-1">
        <PageTitle hidden>Help</PageTitle>
        <p className="mt-3 text-base leading-relaxed text-muted-foreground">
          How to find your way around DALI OS and get things done in it.{" "}
          {hasGettingStarted ? (
            <>
              New here? Start with{" "}
              <Link to="/help/articles/getting-started" className="font-semibold text-os-accent-ink hover:underline">
                Getting started
              </Link>
              , or take the guided tour of the sidebar.
            </>
          ) : (
            "New here? Take the guided tour of the sidebar."
          )}
        </p>
        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event("dali:start-tour"))}
          className={buttonClasses("secondary", "md", "mt-4")}
        >
          <Compass className="size-icon" aria-hidden />
          Start guide
        </button>
        <div className="mt-8">
          {areas.map((area) => (
            <section
              key={area.key}
              aria-labelledby={`area-${area.key}`}
              className="flex flex-col gap-3 border-t border-border py-5 @xl:flex-row @xl:gap-6"
            >
              <div className="@xl:w-48 @xl:shrink-0">
                <h2 id={`area-${area.key}`} className="text-base font-semibold text-foreground">
                  {area.title}
                </h2>
                {area.description ? <p className="mt-1 text-sm text-os-muted">{area.description}</p> : null}
              </div>
              <ul className="min-w-0 flex-1 columns-1 gap-x-6 @xl:columns-2">
                {area.groups
                  .flatMap((g) => g.pages)
                  .map((page) => (
                    <li key={page.slug} className="break-inside-avoid py-1">
                      <Link to={page.href} className="text-sm font-semibold text-os-accent-ink hover:underline">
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
