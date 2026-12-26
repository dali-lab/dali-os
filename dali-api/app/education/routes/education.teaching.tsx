import { PageTitle } from "~/components/PageTitle";
import { Link, redirect, useLoaderData } from "react-router";
import { Plus } from "lucide-react";
import type { Route } from "./+types/education.teaching";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { getUserRoles } from "~/lib/roles";
import { listTeaching } from "~/education/lib/offerings.server";
import { manageCoursePath, OFFERING_STAGES, offeringStage, teachingNextAction } from "~/education/lib/studio-model";
import { OfferingTypeTile } from "~/education/components/OfferingTypeTile";
import { SectionHeading } from "~/components/SectionHeading";
import { ROWS_CLASS, ROW_CLASS } from "~/components/ui/Table";
import { NoTeachingState } from "~/education/components/EducationEmptyStates";
import { buttonClasses } from "~/components/ui/Button";
import { formatDateShort } from "~/lib/display";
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

  const detail = (o: (typeof rows)[number], stage: (typeof OFFERING_STAGES)[number]) => {
    switch (stage) {
      case "Draft":
        return `${o.sessionCount} ${o.sessionCount === 1 ? "session" : "sessions"}, sign-up opens ${formatDateShort(o.registrationOpensAt)}`;
      case "Open for sign-up":
        return new Date(o.registrationOpensAt) > new Date()
          ? `sign-up opens ${formatDateShort(o.registrationOpensAt)}`
          : `${o.approvedCount} of ${o.capacity} seats filled, sign-up closes ${formatDateShort(o.registrationClosesAt)}`;
      case "Running":
        return `${o.pastSessionCount} of ${o.sessionCount} sessions held, ${o.approvedCount} ${o.approvedCount === 1 ? "student" : "students"}`;
      case "Ended":
        return o.endsAt ? `ended ${formatDateShort(o.endsAt)}` : "";
      case "Closed out":
        return o.closedOutAt ? `closed out ${formatDateShort(o.closedOutAt)}` : "";
    }
  };

  const staged = OFFERING_STAGES.map((stage) => ({
    stage,
    rows: rows.filter((o) => offeringStage(o) === stage),
  })).filter((g) => g.rows.length > 0);

  return (
    <div className="flex flex-col gap-6">
      <PageTitle hidden>Teaching</PageTitle>
      {isCore && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Link to="/education/certificate-templates" className={buttonClasses("secondary")}>
            Certificate templates
          </Link>
          <Link to="/education/manage/new" className={buttonClasses("primary")}>
            <Plus className="size-icon" aria-hidden />
            New offering
          </Link>
        </div>
      )}

      {rows.length === 0 && <NoTeachingState />}

      {staged.map(({ stage, rows: group }) => (
        <section key={stage} className="flex flex-col gap-3">
          <SectionHeading title={stage} count={group.length} />
          <ul className={ROWS_CLASS}>
            {group.map((o) => {
              const action = teachingNextAction({
                stage,
                setupLeft: o.setupLeft,
                pendingCount: o.pendingCount,
                unmarkedPastSession: o.unmarkedPastSession,
              });
              return (
                <li key={o.id} className={cn(ROW_CLASS, "flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-3")}>
                  <Link to={manageCoursePath(o.id)} className="group flex min-w-0 flex-1 basis-60 items-center gap-3">
                    <OfferingTypeTile type={o.type} iconEmoji={o.iconEmoji} />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-foreground group-hover:underline">{o.title}</span>
                      <span className="block text-xs text-muted-foreground">{[o.type, o.termCode, detail(o, stage)].filter(Boolean).join(", ")}</span>
                    </span>
                  </Link>
                  {action ? (
                    <Link to={manageCoursePath(o.id, action.search)} className={buttonClasses("secondary")}>
                      {action.label}
                    </Link>
                  ) : (
                    stage !== "Closed out" && <span className="text-xs text-muted-foreground">Nothing to do</span>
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
