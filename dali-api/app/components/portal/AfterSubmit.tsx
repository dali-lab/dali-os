import { Link } from "react-router";
import { PageTitle } from "~/components/PageTitle";
import { SectionHeading } from "~/components/SectionHeading";
import { buttonClasses } from "~/components/ui/Button";
import { EMPTY_STATE_ART } from "~/components/ui/empty-state/art";
import { ApplicationSteps } from "~/hiring/components/ApplicationSteps";
import type { DomainAppData } from "~/hiring/components/ApplicationTracker";
import { applicationSteps } from "~/hiring/lib/applicant-status";
import { formatDeadline } from "~/lib/display";

const Art = EMPTY_STATE_ART["signed-page"];

/** What an applicant sees right after they submit. */
export function AfterSubmit({
  firstName,
  confirmationTo,
  cycleId,
  domainApplications,
  interviewMinutes,
}: {
  firstName: string | null;
  /** The address the confirmation went to, or null when none was sent. */
  confirmationTo: string | null;
  cycleId: string;
  domainApplications: DomainAppData[];
  interviewMinutes: number | null;
}) {
  const sent = domainApplications.find((da) => da.submittedAt);
  const steps = sent
    ? applicationSteps({
        status: "Pending",
        open: !!sent.open,
        closeDate: sent.closeDate,
        submittedAt: sent.submittedAt,
        hasInterviews: !!sent.hasInterviews,
        emailsUpdates: true,
      })
    : null;
  const editable = domainApplications.filter(
    (da) => da.open && (da.inferredStatus === "Pending" || da.inferredStatus === "ApplicationOpen"),
  );

  return (
    <div className="flex max-w-reading flex-col gap-8">
      <section className="flex items-center gap-8 rounded-os-card border border-border bg-card px-8 py-6 max-sm:flex-col max-sm:gap-6 max-sm:px-4 max-sm:text-center">
        <div className="os-empty-art shrink-0">
          <Art />
        </div>
        <div className="min-w-0 max-sm:w-full">
          <PageTitle>{firstName ? `Your application is in, ${firstName}` : "Your application is in"}</PageTitle>
          <p className="mt-1 text-sm text-muted-foreground">
            Thank you for taking the time.
            {confirmationTo && (
              <>
                {" "}
                We sent a confirmation to <span className="break-words">{confirmationTo}</span>.
              </>
            )}
          </p>
          <div className="mt-4 flex flex-wrap gap-2 max-sm:flex-col">
            <Link to={`/portal/application?cycle=${cycleId}`} className={buttonClasses("primary")}>
              See your application
            </Link>
            <Link to="/portal" className={buttonClasses("secondary")}>
              Go to Home
            </Link>
          </div>
        </div>
      </section>

      {steps && (
        <section>
          <SectionHeading title="What happens next" className="mb-2" />
          <div className="rounded-os-card border border-border bg-card px-5 py-5">
            <ApplicationSteps label="What happens next" steps={steps} />
            <p className="mt-4 text-sm text-muted-foreground">
              We email you at each step.
              {sent?.hasInterviews && interviewMinutes && ` An interview is ${interviewMinutes} minutes, and you pick the time.`}
            </p>
          </div>
        </section>
      )}

      {editable.length > 0 && (
        <section>
          <SectionHeading title="You can still change it" className="mb-2" />
          <ul className="divide-y divide-border rounded-os-card border border-border bg-card">
            {editable.map((da) => (
              <li key={da.id} className="flex items-center justify-between gap-4 px-5 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">{da.domainName}</p>
                  <p className="text-sm text-muted-foreground">
                    {da.submittedAt
                      ? `Submitted.${da.closeDate ? ` You can edit it until ${formatDeadline(da.closeDate)}.` : ""}`
                      : `Not submitted.${da.missing ? ` ${da.missing}.` : ""}`}
                  </p>
                </div>
                <Link
                  to={`/portal/apply/${cycleId}`}
                  aria-label={da.submittedAt ? `Edit ${da.domainName}` : `Finish and submit ${da.domainName}`}
                  className={buttonClasses("secondary", "sm", "shrink-0")}
                >
                  {da.submittedAt ? "Edit" : "Finish and submit"}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
