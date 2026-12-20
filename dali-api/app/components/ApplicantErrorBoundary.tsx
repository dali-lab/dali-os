import { isRouteErrorResponse, Link, useRevalidator } from "react-router";
import { Button, buttonClasses } from "~/components/ui/Button";
import { ErrorScreen } from "~/components/ErrorScreen";

type SecondaryAction =
  | { kind: "back-to-portal" }
  | { kind: "reload" }
  | { kind: "none" };

const UNEXPECTED = {
  heading: "Something went wrong",
  description: "We hit an unexpected error loading this page. Try again, or head back home.",
};

export function applicantErrorCopy(error: unknown): { heading: string; description: string; retry: boolean } {
  if (isRouteErrorResponse(error)) {
    if (error.status === 404) {
      return {
        heading: "Page not found",
        description: "We couldn't find that page. The link may be out of date, or the page may have moved.",
        retry: false,
      };
    }
    if (error.status === 403) {
      return {
        heading: "You don't have access to this page",
        description: "Your account can't open this page. If you think it should, ask whoever sent you the link.",
        retry: false,
      };
    }
  }
  return { ...UNEXPECTED, retry: true };
}

export function ApplicantErrorBoundary({
  error,
  secondaryAction = { kind: "back-to-portal" },
  homeHref = "/portal",
}: {
  error: unknown;
  secondaryAction?: SecondaryAction;
  homeHref?: string;
}) {
  const revalidator = useRevalidator();
  const { heading, description: copy, retry } = applicantErrorCopy(error);
  const devError = !isRouteErrorResponse(error) && import.meta.env.DEV && error instanceof Error;
  const description = devError ? error.message : copy;
  const stack = devError ? error.stack : undefined;
  const trying = revalidator.state !== "idle";
  const showHome = secondaryAction.kind === "back-to-portal" || !retry;

  return (
    <ErrorScreen heading={heading} description={description} stack={stack}>
      {retry && (
        <Button
          variant="primary"
          size="md"
          onClick={() => revalidator.revalidate()}
          disabled={trying}
        >
          {trying ? "Trying..." : "Try again"}
        </Button>
      )}
      {showHome && (
        <Link to={homeHref} className={buttonClasses(retry ? "secondary" : "primary", "md")}>
          Back to home
        </Link>
      )}
      {retry && secondaryAction.kind === "reload" && (
        <Button variant="secondary" size="md" onClick={() => window.location.reload()}>
          Reload page
        </Button>
      )}
    </ErrorScreen>
  );
}
