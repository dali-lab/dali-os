import { PageTitle } from "~/components/PageTitle";
import { Link } from "react-router";
import { useOsChrome } from "~/components/os-chrome";
import { OfferingApplyForm } from "~/education/components/OfferingApplyForm";
import { MyStatusChip, TypeBadge } from "~/education/components/OfferingCard";
import { buttonClasses } from "~/components/ui/Button";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { applicationNotice } from "~/education/components/ApplicationStatusNotice";
import type { OfferingSurface } from "~/education/lib/offering-surface";

type ApplyViewProps = {
  surface: OfferingSurface;
  offering: { id: string; title: string; type: Parameters<typeof TypeBadge>[0]["type"]; requiresReview: boolean };
  open: boolean;
  myStatus: Parameters<typeof MyStatusChip>[0]["status"];
  questions: Parameters<typeof OfferingApplyForm>[0]["questions"];
  description: Parameters<typeof OfferingApplyForm>[0]["description"];
  defaultAnswers?: Parameters<typeof OfferingApplyForm>[0]["defaultAnswers"];
  versionUpdatedAt?: Parameters<typeof OfferingApplyForm>[0]["versionUpdatedAt"];
};

const FRAME = {
  member: {
    wrapper: "flex flex-col gap-4 max-w-2xl",
    h1: "mt-1",
    card: "bg-card border border-border rounded-lg",
  },
  portal: {
    wrapper: "max-w-2xl mx-auto px-4 sm:px-6 py-8 flex flex-col gap-4",
    h1: "mt-1",
    card: "bg-os-card rounded-os-card border border-os-container",
  },
} as const;

export function ApplyView({
  surface,
  offering,
  open,
  myStatus,
  questions,
  description,
  defaultAnswers,
  versionUpdatedAt,
}: ApplyViewProps) {
  const chrome = useOsChrome();
  const frame = FRAME[surface.kind];
  const notice = myStatus ? applicationNotice(myStatus) : null;
  return (
    <div className={frame.wrapper}>
      <header>
        <div className="flex items-center gap-2">
          <TypeBadge type={offering.type} />
          <MyStatusChip status={myStatus} />
        </div>
        <PageTitle className={frame.h1}>
          {offering.requiresReview ? "Apply to" : "RSVP for"} {offering.title}
        </PageTitle>
      </header>

      {open ? (
        <div className={`${frame.card} p-5`}>
          <OfferingApplyForm
            questions={questions}
            description={description}
            defaultAnswers={defaultAnswers}
            versionUpdatedAt={versionUpdatedAt}
            submitLabel={
              myStatus === "Submitted"
                ? "Update application"
                : offering.requiresReview
                  ? "Submit application"
                  : "RSVP"
            }
          />
        </div>
      ) : (
        <div className={frame.card}>
          <EmptyState
            art={notice ? "application-stack" : "term-calendar"}
            title={notice?.title ?? "Sign-ups aren't open"}
            actions={
              <>
                {myStatus === "Approved" && (
                  <Link to={`${surface.base}/${offering.id}/hub`} className={buttonClasses("primary")}>
                    Open course
                  </Link>
                )}
                <Link to={`${surface.base}/${offering.id}`} className={buttonClasses("secondary")}>
                  Back to offering
                </Link>
              </>
            }
          >
            {notice?.body ?? "The offering page shows when sign-ups open."}
          </EmptyState>
        </div>
      )}
    </div>
  );
}
