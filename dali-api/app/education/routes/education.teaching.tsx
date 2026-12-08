import { Link, redirect, useLoaderData } from "react-router";
import { ChevronRight, Plus } from "lucide-react";
import type { Route } from "./+types/education.teaching";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { getUserRoles } from "~/lib/roles";
import { listTeaching } from "~/education/lib/offerings.server";
import { OFFERING_STAGES, offeringStage, teachingNextAction } from "~/education/lib/studio-model";
import { OfferingTypeTile } from "~/education/components/OfferingTypeTile";
import { TypeBadge } from "~/education/components/OfferingCard";
import { buttonClasses } from "~/components/ui/Button";
import { formatDateShort } from "~/lib/display";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { cn } from "~/lib/cn";

export const meta: Route.MetaFunction = () => [{ title: "Teaching · DALI OS" }];

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const roles = await getUserRoles(auth.user.sub, request);
  if (!roles.isCore && !roles.isInstructor) return redirect("/education/offerings");
  return { rows: await listTeaching(auth.user.sub), isCore: roles.isCore };
}

export default function Teaching() {
  const { rows, isCore } = useLoaderData<typeof loader>();
  const tz = useUserTimeZone();

  const meta = (o: (typeof rows)[number], stage: (typeof OFFERING_STAGES)[number]) => {
    switch (stage) {
      case "Draft":
        return `${o.sessionCount} ${o.sessionCount === 1 ? "session" : "sessions"} · registration opens ${formatDateShort(o.registrationOpensAt, tz)}`;
      case "Registration open":
        return `${o.approvedCount} of ${o.capacity} approved · closes ${formatDateShort(o.registrationClosesAt, tz)}`;
      case "Running":
        return `Session ${o.pastSessionCount} of ${o.sessionCount} · ${o.approvedCount} ${o.approvedCount === 1 ? "student" : "students"}`;
      case "Ended":
        return o.endsAt ? `Ended ${formatDateShort(o.endsAt, tz)}` : "Ended";
      case "Closed out":
        return o.closedOutAt ? `Closed out ${formatDateShort(o.closedOutAt, tz)}` : "Closed out";
    }
  };

  const staged = OFFERING_STAGES.map((stage) => ({
    stage,
    rows: rows.filter((o) => offeringStage(o) === stage),
  })).filter((g) => g.rows.length > 0);

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-heading text-2xl font-semibold text-foreground">Teaching</h1>
          <p className="mt-1.5 text-sm text-os-grey">What you teach, and what each one needs from you.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/education/offerings" className={buttonClasses("ghost", "sm")}>
            Browse offerings
          </Link>
          {isCore && (
            <>
              <Link to="/education/certificate-templates" className={buttonClasses("secondary", "sm")}>
                Certificate templates
              </Link>
              <Link to="/education/manage/new" className={buttonClasses("primary", "sm")}>
                <Plus className="h-4 w-4" aria-hidden />
                New offering
              </Link>
            </>
          )}
        </div>
      </header>

      {rows.length === 0 && (
        <p className="rounded-os-card bg-os-card px-6 py-5 text-sm italic text-os-grey">
          Nothing to teach yet. Offerings you instruct show up here.
        </p>
      )}

      {staged.map(({ stage, rows: group }) => (
        <section key={stage} className="flex flex-col gap-2.5">
          <h2 className="flex items-baseline gap-2 text-sm font-semibold text-foreground">
            {stage === "Ended" ? "Ended · needs close-out" : stage}
            <span className="text-xs font-medium text-os-muted">{group.length}</span>
          </h2>
          <ul className="flex flex-col divide-y divide-os-container overflow-hidden rounded-os-card bg-os-card">
            {group.map((o) => {
              const action = teachingNextAction({
                stage,
                setupLeft: o.setupLeft,
                pendingCount: o.pendingCount,
                unmarkedPastSession: o.unmarkedPastSession,
              });
              return (
                <li
                  key={o.id}
                  className={cn("flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:px-5", stage === "Closed out" && "opacity-70")}
                >
                  <Link to={`/education/manage/${o.id}`} className="group flex min-w-0 flex-1 items-center gap-3 text-left">
                    <OfferingTypeTile type={o.type} iconEmoji={o.iconEmoji} />
                    <span className="min-w-0">
                      <span className="flex items-center gap-1 truncate font-semibold text-foreground">
                        {o.title}
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-os-muted opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
                      </span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-os-grey">
                        <TypeBadge type={o.type} />
                        {meta(o, stage)}
                      </span>
                    </span>
                  </Link>
                  {action ? (
                    <Link
                      to={`/education/manage/${o.id}?tab=${action.section}`}
                      className={buttonClasses(action.urgent ? "primary" : "secondary", "sm", "self-start sm:self-auto")}
                    >
                      {action.label}
                    </Link>
                  ) : (
                    stage !== "Closed out" && <span className="text-xs text-os-muted">Nothing needed</span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
