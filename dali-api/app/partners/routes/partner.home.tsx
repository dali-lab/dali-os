import { PageTitle } from "~/components/PageTitle";
import { Link, useLoaderData } from "react-router";
import { cn } from "~/lib/cn";
import { useOsChrome } from "~/components/os-chrome";
import { ArrowUpRight, Home } from "lucide-react";
import type { Route } from "./+types/partner.home";
import { requirePartnerAccount } from "~/partners/lib/partner-auth.server";
import { loadPartnerHome } from "~/partners/lib/partner-home.server";
import { buttonClasses } from "~/components/ui/Button";
import {
  ApplicationRows,
  ProjectCards,
  SectionHeading,
  WaitingOnYou,
} from "~/partners/components/PartnerHomeSections";

export const meta: Route.MetaFunction = () => [
  { title: "Partner Portal · DALI OS" },
];

export const handle = {
  breadcrumbTrail: () => [{ label: "Home", icon: <Home className="h-3.5 w-3.5" /> }],
};

// The DALI Lab's public partners page, linked from the portal home so a
// partner can read the full pitch/case studies without leaving to search.
const DALI_PARTNERS_URL = "https://dali.dartmouth.edu/partners";

export async function loader({ request }: Route.LoaderArgs) {
  const ctx = await requirePartnerAccount(request);
  const home = await loadPartnerHome({
    contactId: ctx.contact.id,
    orgIds: ctx.memberships.map((m) => m.orgId),
  });
  return { firstName: ctx.auth.user.firstName, ...home };
}

const STEPS = [
  { n: 1, title: "Pitch your idea", desc: "Tell us what you want to build." },
  { n: 2, title: "We meet", desc: "Talk through scope and fit with the team." },
  {
    n: 3,
    title: "Team gets staffed",
    desc: "We assemble a student project team.",
  },
  {
    n: 4,
    title: "Build together",
    desc: "Design and development across the term.",
  },
];

function HowItWorks() {
  const chrome = useOsChrome();
  return (
    <section>
      <h2 className={cn(chrome.sectionTitle, "mb-4")}>
        How it works
      </h2>
      <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map((s) => (
          <li key={s.n} className="rounded-os-card bg-os-card p-5 border border-os-container">
            <span className="flex items-center justify-center h-8 w-8 rounded-full bg-os-accent/15 text-os-accent font-heading font-bold text-sm">
              {s.n}
            </span>
            <p className="mt-3 font-heading font-semibold text-foreground">
              {s.title}
            </p>
            <p className="mt-1 text-sm text-os-grey">{s.desc}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function LearnMoreLink({ muted }: { muted?: boolean }) {
  return (
    <a
      href={DALI_PARTNERS_URL}
      target="_blank"
      rel="noreferrer"
      className={`inline-flex items-center gap-1 text-sm font-medium transition ${
        muted
          ? "text-os-muted hover:text-os-accent"
          : "text-os-accent hover:underline"
      }`}
    >
      Learn more about partnering with DALI
      <ArrowUpRight className="w-3.5 h-3.5" />
    </a>
  );
}

export default function PartnerHome() {
  const chrome = useOsChrome();
  const { firstName, applications, projects, waiting } = useLoaderData<typeof loader>();
  const hasProjects = projects.length > 0;
  const hasApplications = applications.length > 0;
  const isFresh = !hasProjects && !hasApplications;

  return (
    <div className="flex max-w-5xl flex-col gap-8">
      <PageTitle>
        Welcome{firstName ? `, ${firstName}` : ""}
      </PageTitle>

      {isFresh && (
        <section className="flex flex-col items-center rounded-os-card bg-os-card p-8 text-center sm:p-10 border border-os-container">
          <h2 className="font-heading text-2xl font-bold text-foreground">
            Have an idea?
          </h2>
          <p className="mt-2 max-w-md text-os-grey">
            Partner with the DALI Lab to design and build software with a student
            team. Pitch a project and we'll take it from there.
          </p>
          <Link to="/partner/apply" className={buttonClasses("primary", "md", "mt-6")}>
            Pitch a project
          </Link>
          <div className="mt-4">
            <LearnMoreLink />
          </div>
        </section>
      )}

      <WaitingOnYou items={waiting} />
      <ProjectCards projects={projects} />

      {hasApplications && (
        <section>
          <SectionHeading
            aside={
              <Link to="/partner/apply" className="text-sm font-medium text-os-accent hover:underline">
                + Pitch a project
              </Link>
            }
          >
            Applications
          </SectionHeading>
          <ApplicationRows applications={applications} />
          {!hasProjects && (
            <p className="mt-3 text-xs text-os-muted">
              Once an application is accepted and a team is staffed, the project
              will appear here.
            </p>
          )}
        </section>
      )}

      {!hasProjects && <HowItWorks />}

      {!isFresh && (
        <div className="pt-2">
          <LearnMoreLink muted />
        </div>
      )}
    </div>
  );
}
