import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { usePresence, type Peer } from "./PresenceProvider";
import { initialsFromName } from "./util";
import { AgentAvatar } from "./AgentAvatar";
import { Tooltip } from "~/components/ui/floating";
import { PageBarPortal, usePageBarSlot } from "~/components/shell/page-bar-slot";

// Short grace period so moving the cursor from the chip across the gap to the
// hover card doesn't briefly drop hover state and dismiss the card.
const HOVER_CLOSE_DELAY_MS = 120;
const DEFAULT_MAX = 4;
const PAGE_BAR_MAX = 5;

interface PresenceBarProps {
  className?: string;
  /**
   * Maximum avatars to show before collapsing into a "+N" chip.
   * Defaults to 4, or 5 in the page bar.
   */
  max?: number;
}

/**
 * Page-level presence indicator: an overlapping avatar stack with photos
 * (initials fallback), a hover card per peer, and click-to-profile.
 *
 * Reads from the surrounding <PresenceProvider>; renders nothing if none is
 * in tree, or if the only peer present is the local user.
 */
export function PresenceBar({ className, max }: PresenceBarProps) {
  const inPageBar = usePageBarSlot();
  const ctx = usePresence();
  const peers = ctx?.peers;

  const visiblePeers = useMemo<Peer[]>(() => {
    if (!peers) return [];
    // Dedupe key prefers userId (stable across tabs/renames). Falls back to
    // name+color for peers broadcast before the infra upgrade landed. Keep
    // the active record over an idle dupe, and the "me" record over others.
    const seen = new Map<string, Peer>();
    for (const p of peers) {
      // An agent shares its owner's userId but is its own presence.
      const key = p.agent
        ? `agent:${p.clientId}`
        : p.userId
          ? `id:${p.userId}`
          : `nc:${p.name}|${p.color}`;
      const existing = seen.get(key);
      if (
        !existing ||
        (existing.idle && !p.idle) ||
        (!existing.isMe && p.isMe)
      ) {
        seen.set(key, p);
      }
    }
    return Array.from(seen.values()).sort((a, b) => {
      if (a.isMe !== b.isMe) return a.isMe ? -1 : 1;
      if (a.idle !== b.idle) return a.idle ? 1 : -1;
      return a.name.localeCompare(b.name);
    });
  }, [peers]);

  if (!ctx) return null;
  // Hide entirely when nobody else is here, even while still connecting —
  // showing a yellow "connecting" dot beside your own avatar is just visual
  // noise on every page that has nobody to be present with.
  const remoteCount = visiblePeers.filter((p) => !p.isMe).length;
  if (remoteCount === 0) return null;

  const shown = visiblePeers.slice(0, max ?? (inPageBar ? PAGE_BAR_MAX : DEFAULT_MAX));
  const overflow = Math.max(0, visiblePeers.length - shown.length);

  const bar = (
    <div
      className={`inline-flex items-center gap-2 text-xs text-muted-foreground/70 ${className ?? ""}`}
    >
      {!ctx.connected && (
        <Tooltip
          content="Reconnecting to the live presence session. Changes are still saving normally."
          variant="rich"
        >
          <span
            className="w-1.5 h-1.5 rounded-full bg-os-amber animate-pulse"
            aria-label="Connecting to presence"
          />
        </Tooltip>
      )}
      <div className="flex items-center -space-x-1.5">
        {shown.map((p) => (
          <PresenceChip
            key={p.clientId}
            peer={p}
            onFollow={ctx.followPeer}
            inPageBar={inPageBar}
          />
        ))}
        {overflow > 0 && (
          <Tooltip content={`${overflow} more ${overflow === 1 ? "person" : "people"} also viewing`}>
            <span
              className={
                inPageBar
                  ? "relative inline-flex h-[26px] items-center justify-center rounded-full bg-popover pl-2.5 text-sm font-semibold text-muted-foreground"
                  : "relative inline-flex items-center justify-center w-6 h-6 rounded-full text-[10px] font-semibold text-muted-foreground bg-muted ring-2 ring-white"
              }
            >
              +{overflow}
            </span>
          </Tooltip>
        )}
      </div>
    </div>
  );

  return inPageBar ? <PageBarPortal slot="presence">{bar}</PageBarPortal> : bar;
}

function ChipAvatar({ peer }: { peer: Peer }) {
  if (peer.agent) return <AgentAvatar kind={peer.agent.kind} />;
  if (peer.photoUrl) {
    return (
      <img
        src={peer.photoUrl}
        alt=""
        className="w-full h-full rounded-full object-cover"
        draggable={false}
      />
    );
  }
  return (
    <span
      className="w-full h-full rounded-full flex items-center justify-center text-white text-xs font-semibold"
      style={{ backgroundColor: peer.color }}
    >
      {initialsFromName(peer.name)}
    </span>
  );
}

function PresenceChip({
  peer,
  onFollow,
  inPageBar = false,
}: {
  peer: Peer;
  onFollow: (clientId: number) => void;
  inPageBar?: boolean;
}) {
  const followable = !peer.isMe && !!peer.currentEditor;
  const linkable = !!peer.userId && !peer.isMe;
  const idleClass = peer.idle ? "opacity-50" : "opacity-100";
  const interactiveClass =
    linkable || peer.isMe
      ? "cursor-pointer hover:z-10 motion-safe:hover:scale-110"
      : "cursor-default";

  // The hover card is driven by explicit pointer state on the chip and the
  // card so the trigger zone is exactly the avatar (not the bounding box of
  // any wrapper), and so moving the cursor onto the card keeps it open. CSS
  // group-hover wrapped both the trigger and the absolutely-positioned card,
  // which made the trigger zone hard to reason about and let stray hover
  // events near the chip obscure adjacent buttons.
  const [open, setOpen] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelClose = useCallback(() => {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }, []);
  const show = useCallback(() => {
    cancelClose();
    setOpen(true);
  }, [cancelClose]);
  const hideSoon = useCallback(() => {
    cancelClose();
    closeTimer.current = setTimeout(() => setOpen(false), HOVER_CLOSE_DELAY_MS);
  }, [cancelClose]);

  const chipInner = (
    <span
      className={`relative inline-flex items-center justify-center rounded-full overflow-hidden ring-2 transition-transform ${
        inPageBar ? "h-[26px] w-[26px] ring-background" : "h-6 w-6 ring-white"
      } ${interactiveClass} ${idleClass}`}
      onPointerEnter={show}
      onPointerLeave={hideSoon}
      onFocus={show}
      onBlur={hideSoon}
    >
      <ChipAvatar peer={peer} />
    </span>
  );

  return (
    <div className="relative">
      {linkable ? (
        <Link
          to={`/members/${peer.userId}`}
          aria-label={peer.agent && peer.subtitle ? `${peer.name}, ${peer.subtitle}` : `View ${peer.name}'s profile`}
          className="block focus:outline-none focus-visible:ring-2 focus-visible:ring-foreground rounded-full"
        >
          {chipInner}
        </Link>
      ) : peer.isMe && peer.userId ? (
        <Link
          to={`/members/${peer.userId}`}
          aria-label="Your profile"
          className="block focus:outline-none focus-visible:ring-2 focus-visible:ring-foreground rounded-full"
        >
          {chipInner}
        </Link>
      ) : (
        chipInner
      )}
      <HoverCard
        peer={peer}
        followable={followable}
        onFollow={onFollow}
        open={open}
        onPointerEnter={show}
        onPointerLeave={hideSoon}
      />
    </div>
  );
}

function HoverCard({
  peer,
  followable,
  onFollow,
  open,
  onPointerEnter,
  onPointerLeave,
}: {
  peer: Peer;
  followable: boolean;
  onFollow: (clientId: number) => void;
  open: boolean;
  onPointerEnter: () => void;
  onPointerLeave: () => void;
}) {
  const meTag = peer.isMe ? " (you)" : "";
  const idleTag = peer.agent ? ` · ${peer.agent.action}` : peer.idle ? " · idle" : "";

  // Clamp the centered card inside the viewport: the presence bar usually
  // sits near the right edge of the page, where a chip-centered card would
  // run off-screen. Measured on open (the card unmounts when closed) and
  // applied as an extra translateX on top of the -50% centering.
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [shiftX, setShiftX] = useState(0);
  useLayoutEffect(() => {
    if (!open) {
      setShiftX(0);
      return;
    }
    const el = cardRef.current;
    if (!el) return;
    const margin = 8;
    const rect = el.getBoundingClientRect();
    if (rect.right > window.innerWidth - margin) {
      setShiftX(window.innerWidth - margin - rect.right);
    } else if (rect.left < margin) {
      setShiftX(margin - rect.left);
    }
  }, [open]);

  // Unmount when closed so the invisible card doesn't intercept clicks on
  // anything below it (the prior implementation kept pointer-events-auto on
  // the inner div even at opacity-0, which could absorb a click meant for
  // a button the card was covering).
  if (!open) return null;

  return (
    <div
      ref={cardRef}
      role="tooltip"
      className="absolute left-1/2 top-full z-20 mt-2 transition-opacity"
      style={{ transform: `translateX(calc(-50% + ${shiftX}px))` }}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    >
      <div className="min-w-[12rem] max-w-[16rem] rounded-lg border border-border bg-popover text-popover-foreground shadow-lg p-2.5 text-left">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 shrink-0 rounded-full overflow-hidden">
            <ChipAvatar peer={peer} />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-medium text-foreground truncate">
              {peer.name}
              <span className="text-muted-foreground font-normal">
                {meTag}
                {idleTag}
              </span>
            </div>
            {peer.subtitle && (
              <div className="text-xs text-muted-foreground truncate">
                {peer.subtitle}
              </div>
            )}
          </div>
        </div>
        {!peer.isMe && (peer.userId || followable) && (
          <div className="mt-2 flex items-center gap-2">
            {peer.userId && (
              <Link
                to={`/members/${peer.userId}`}
                className="text-xs text-foreground underline-offset-2 hover:underline"
              >
                View profile →
              </Link>
            )}
            {followable && (
              <button
                type="button"
                onClick={() => onFollow(peer.clientId)}
                className="text-xs text-foreground underline-offset-2 hover:underline"
              >
                Jump to cursor
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
