import { Pill } from "~/components/ui/Pill";
import { Tooltip } from "~/components/ui/floating";
import { applicationNotice } from "~/education/components/ApplicationStatusNotice";
import { OFFERING_TYPE_DESCRIPTIONS, type OfferingType } from "~/education/lib/offering-type";

export function TypeBadge({ type }: { type: OfferingType }) {
  const tip = OFFERING_TYPE_DESCRIPTIONS[type];
  return (
    <Tooltip content={tip} variant="rich" placement="top">
      <span className="inline-flex">
        <Pill>{type}</Pill>
      </span>
    </Tooltip>
  );
}

const MY_STATUS_TIPS: Record<string, string | null> = {
  Waitlisted:
    "You're on the waitlist. If a seat opens before sign-up closes, you move in and get a notification.",
  Submitted: null,
  Approved: null,
  Rejected: null,
  Withdrawn: null,
};

export function MyStatusChip({ status }: { status: string | null }) {
  if (!status) return null;
  const style = applicationNotice(status);
  if (!style) return null;
  const tip = MY_STATUS_TIPS[status] ?? null;
  return (
    <Tooltip content={tip} variant="rich" placement="top">
      <span className="inline-flex">
        <Pill dot={style.dot}>
          {style.label}
        </Pill>
      </span>
    </Tooltip>
  );
}
