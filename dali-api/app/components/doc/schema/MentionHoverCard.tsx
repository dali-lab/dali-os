import { Skeleton } from "~/components/ui/Skeleton";
import { useEffect, useRef, useState } from "react";
import { cn } from "~/lib/cn";
import { Z } from "~/components/ui/z";
import { initialsFromName } from "~/lib/display";
import { OS_SURFACE_CLASS } from "~/components/ui/floating/styles";

// Hover card for an @handle chip. A handle alone often doesn't identify anyone
// — this puts the face and full name behind it without leaving the document.
//
// Fetched on first hover rather than embedded in the mention node: the stored
// node is {id, label} by design (see mention.tsx), and a name snapshotted into
// the document would go stale the moment someone changed theirs.

type CardMember = { id: string; name: string; handle: string | null; photoUrl: string | null };

// Module-level cache: a document can repeat the same mention many times, and
// re-fetching per hover would be needless traffic for data that rarely moves.
const cache = new Map<string, CardMember | null>();
const inflight = new Map<string, Promise<CardMember | null>>();

function loadMember(id: string): Promise<CardMember | null> {
  if (cache.has(id)) return Promise.resolve(cache.get(id)!);
  const existing = inflight.get(id);
  if (existing) return existing;

  const p = (async () => {
    try {
      const res = await fetch(`/api/mentions/card?id=${encodeURIComponent(id)}`, {
        credentials: "include",
      });
      if (res.status === 404) cache.set(id, null);
      if (!res.ok) return null;
      const { member = null } = (await res.json()) as { member?: CardMember };
      cache.set(id, member);
      return member;
    } catch {
      return null;
    } finally {
      inflight.delete(id);
    }
  })();
  inflight.set(id, p);
  return p;
}

/** Small delay so passing the cursor over a chip on the way elsewhere doesn't
 *  flash a card. */
const OPEN_DELAY_MS = 250;

export function MentionHoverCard({
  userId,
  label,
  children,
  className,
  ...rest
}: {
  userId: string;
  label: string;
  children: React.ReactNode;
  className?: string;
} & React.HTMLAttributes<HTMLSpanElement>) {
  const [open, setOpen] = useState(false);
  const [member, setMember] = useState<CardMember | null>(null);
  const [failed, setFailed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  function show() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setOpen(true);
      if (member) return;
      if (!userId) return setFailed(true);
      void loadMember(userId).then((found) => {
        setMember(found);
        setFailed(found === null);
      });
    }, OPEN_DELAY_MS);
  }

  function hide() {
    if (timer.current) clearTimeout(timer.current);
    setOpen(false);
  }

  const name = member?.name ?? (failed ? label : null);

  return (
    <span
      className={`relative inline-block ${className ?? ""}`}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      {...rest}
    >
      {children}
      {open && (
        <span
          role="tooltip"
          // contentEditable={false} keeps the card out of the document's own
          // content — without it the editor treats this markup as text and the
          // caret can land inside the popup.
          contentEditable={false}
          className={cn("absolute left-0 top-full mt-1 flex w-max max-w-[260px] items-center gap-2.5 p-2.5", Z.chromeTop, OS_SURFACE_CLASS)}
        >
          {member?.photoUrl ? (
            <img
              src={member.photoUrl}
              alt=""
              className="h-9 w-9 flex-shrink-0 rounded-full object-cover"
            />
          ) : (
            <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-os-accent-ink/15 text-xs font-semibold text-os-accent-ink">
              {name?.trim() ? initialsFromName(name) : "·"}
            </span>
          )}
          <span className="flex min-w-0 flex-col leading-tight">
            <span className="truncate text-sm font-medium text-foreground">
              {name ?? <Skeleton className="h-3 w-24" />}
            </span>
            {member?.handle && (
              <span className="truncate text-xs text-os-accent-ink">@{member.handle}</span>
            )}
          </span>
        </span>
      )}
    </span>
  );
}
