import { Notice } from "~/components/ui/Notice";
import { Link } from "react-router";
import { Lock } from "lucide-react";
import { buttonClasses } from "~/components/ui/Button";

interface ConfidentialityGateProps {
  cycleId: string;
  /** "no_agreement" or "unsigned". */
  reason: "no_agreement" | "unsigned";
  /** Path to return to after signing. */
  next?: string;
  /** Names the cycle, for pages that show more than one. */
  cycleName?: string;
  className?: string;
}

export function ConfidentialityGate({
  cycleId,
  reason,
  next,
  cycleName,
  className,
}: ConfidentialityGateProps) {
  const href =
    `/hiring/cycles/${cycleId}/confidentiality` +
    (next ? `?next=${encodeURIComponent(next)}` : "");

  if (reason === "no_agreement") {
    return (
      <Notice tone="warning" icon={Lock} className={className}>
        {cycleName
          ? `${cycleName} is hidden until the hiring lead adds a confidentiality agreement.`
          : "This is hidden until the hiring lead adds a confidentiality agreement to the cycle."}
      </Notice>
    );
  }

  return (
    <Notice
      icon={Lock}
      className={className}
      action={
        <Link to={href} className={buttonClasses("primary")}>
          Sign agreement
        </Link>
      }
    >
      {cycleName
        ? `Sign the ${cycleName} confidentiality agreement to see its applications.`
        : "Sign the confidentiality agreement to see this."}
    </Notice>
  );
}
