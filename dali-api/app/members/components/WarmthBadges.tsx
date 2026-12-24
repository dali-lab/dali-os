import { Tooltip } from "~/components/ui/floating";

/** Small "New" pill in the design's accent, shown on recently-joined active members. */
export function NewBadge() {
  return (
    <Tooltip
      content="Joined the lab within the last 30 days."
      variant="rich"
    >
      <span className="inline-flex items-center rounded-full bg-os-accent-ink/15 text-os-accent-ink px-1.5 py-0.5 text-xs font-semibold flex-shrink-0">
        New
      </span>
    </Tooltip>
  );
}

/** Cake marker shown when today is the member's birthday. */
export function BirthdayBadge() {
  return (
    <Tooltip content="Today is this member's birthday!" variant="rich">
      <span role="img" aria-label="Birthday today" className="flex-shrink-0 text-sm leading-none">
        🎂
      </span>
    </Tooltip>
  );
}

/** A quiet accent dot for recently-joined members — a hint, not a badge. */
export function NewDot() {
  return (
    <Tooltip content="New — joined the lab within the last 30 days." variant="rich">
      <span
        role="img"
        aria-label="New member"
        className="h-1.5 w-1.5 flex-shrink-0 rounded-full bg-os-accent"
      />
    </Tooltip>
  );
}
