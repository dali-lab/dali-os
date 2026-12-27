import { quoted } from "~/lib/confirm-copy";
import { PageTitle } from "~/components/PageTitle";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { redirect, useLoaderData, useSearchParams } from "react-router";
import { Loader2, Plus, Repeat } from "lucide-react";
import type { Route } from "./+types/rooms";
import { prisma } from "~/lib/db.server";
import { requireAuth, isLabMemberSession } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { readOnlyRoles } from "~/lib/read-only-roles.server";
import { redirectToLogin } from "~/lib/login-next";
import { DateField } from "~/components/ui/DateField";
import { Tooltip } from "~/components/ui/floating";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { cn } from "~/lib/cn";
import { browserZone } from "~/lib/timezone";
import { BookingDetailPopover, bookingWhen } from "~/rooms/components/BookingDetailPopover";
import { NoRoomsState } from "~/rooms/components/NoRoomsState";
import { BookingModal, type BookingDraft } from "~/rooms/components/BookingModal";
import { repeatTermOptions } from "~/calendar/lib/repeat-terms.server";
import { requestCancel, withoutCancelled, type CancelScope } from "~/rooms/lib/optimistic-cancel";
import { Button } from "~/components/ui/Button";
import { CalendarTabs } from "~/calendar/components/CalendarTabs";
import { CALENDAR_SHEET_CLASS, CalendarHeader } from "~/calendar/components/CalendarHeader";
import { NowLine } from "~/calendar/components/NowLine";
import { formatHour, HOUR_PX } from "~/calendar/lib/event-block";
import { formatDay, formatTimeRange, isRealDay } from "~/lib/display";
import {
  atTime,
  bookingAccess,
  dayKey,
  DAY_END_HOUR,
  DAY_START_HOUR,
  hhmm,
  localDay,
  nextBookableSlot,
  notInPast,
  overlapLanes,
  shiftDay,
  slotForClick,
  SNAP_MIN,
  type ScheduleItem,
} from "~/rooms/lib/timeline";

export const meta: Route.MetaFunction = () => [{ title: "Rooms · DALI OS" }];

export const handle = {
  breadcrumb: () => "Rooms",
  fitViewport: true,
  flushPane: true,
};

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) throw redirectToLogin(request);
  if (!(await isLabMemberSession(auth, request))) throw redirect("/portal");
  if ((await readOnlyRoles(auth.user.sub, request)).hasAlumniView) throw redirect("/community");

  const [rooms, core, repeatTerms] = await Promise.all([
    prisma.room.findMany({
      where: { archivedAt: null },
      select: { id: true, name: true, description: true, capacity: true },
      orderBy: { name: "asc" },
    }),
    isCore(auth.user.sub),
    repeatTermOptions(),
  ]);
  return { rooms, userId: auth.user.sub, core, repeatTerms };
}

// A drag snaps finer than a click, like the iPad timeline.
const DRAG_SNAP_MIN = 15;
// Less movement than this is a click, not a drag.
const DRAG_THRESHOLD_MIN = 10;
// A card this short has no room for its time and organizer.
const SHORT_CARD_PX = 36;

// A room's column and its header share this so they line up; the floor keeps a
// booking's title readable when many rooms sit side by side.
const ROOM_COLUMN = "min-w-[8rem] md:min-w-[11rem] flex-1 basis-0 border-r border-border last:border-r-0";
const AXIS_COLUMN = "sticky left-0 w-14 shrink-0 border-r border-border bg-card";
const MEMBER_ACCESS = { canBookRooms: true, canLogTime: true };

type RoomInfo = { id: string; name: string; description: string | null; capacity: number | null };
type Detail = { item: ScheduleItem; roomId: string; anchor: DOMRect };

const itemKey = (item: ScheduleItem) => `${item.kind}-${item.id}-${item.start}`;
const organizerName = (item: ScheduleItem) => `${item.organizer.firstName} ${item.organizer.lastName}`;

export default function RoomsPage() {
  const { rooms, userId, core, repeatTerms } = useLoaderData<typeof loader>();
  const toast = useToast();
  const dialog = useDialog();
  const [params, setParams] = useSearchParams();

  const todayKey = dayKey(new Date());
  const asked = params.get("date");
  const dateKey = asked && isRealDay(asked) ? asked : todayKey;

  const [itemsByRoom, setItemsByRoom] = useState<Record<string, ScheduleItem[]> | null>(null);
  const [draft, setDraft] = useState<BookingDraft | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);

  const setDate = (value: string) => {
    const next = new URLSearchParams(params);
    next.set("date", value);
    setParams(next, { replace: true });
  };

  // Flipping days quickly overlaps requests; only the latest one lands.
  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    const { start, end } = localDay(dateKey);
    const qs = new URLSearchParams({ start: start.toISOString(), end: end.toISOString() });
    const results = await Promise.all(
      rooms.map(async (r) => {
        const res = await fetch(`/api/rooms/${r.id}/schedule?${qs}`, { credentials: "include" }).catch(
          () => null,
        );
        const json = await res?.json().catch(() => null);
        return res?.ok && Array.isArray(json?.items) ? (json.items as ScheduleItem[]) : null;
      }),
    );
    if (seq !== loadSeq.current) return;
    if (results.some((r) => r === null)) toast.error("Couldn't load every room's schedule.");
    setItemsByRoom(Object.fromEntries(rooms.map((r, i) => [r.id, results[i] ?? []])));
  }, [rooms, dateKey, toast]);

  useEffect(() => {
    setItemsByRoom(null);
    setDetail(null);
    void load();
  }, [load]);

  const openDraftAt = (roomId: string, start: Date, end: Date) => {
    setDraft({ date: dateKey, roomId, start: hhmm(start), end: hhmm(end) });
  };

  const openDraftNext = () => {
    const slot = nextBookableSlot(dateKey, new Date());
    setDraft({ date: slot.date, roomId: rooms[0]!.id, start: hhmm(slot.start), end: hhmm(slot.end) });
  };

  const editBooking = async ({ item, roomId }: Detail) => {
    setDetail(null);
    let scope: "this" | "all" | null = null;
    if (item.recurring) {
      const picked = await dialog.choice({
        title: "Edit repeating booking",
        options: [
          { value: "this", label: "This time only", description: "Change when this one happens." },
          { value: "all", label: "Whole series", description: "Change the room, name or time of every date." },
        ],
        cancelLabel: "Keep it",
      });
      if (!picked) return;
      scope = picked as "this" | "all";
    }
    const start = new Date(item.start);
    setDraft({
      date: dayKey(start),
      roomId,
      start: hhmm(start),
      end: hhmm(new Date(item.end)),
      edit: { item, scope },
    });
  };

  const cancelBooking = async (item: ScheduleItem) => {
    setDetail(null);
    const underway = new Date(item.start) <= new Date();

    const hide = (scope: CancelScope) => {
      const now = new Date();
      setItemsByRoom((prev) =>
        prev &&
        Object.fromEntries(Object.entries(prev).map(([roomId, list]) => [roomId, withoutCancelled(list, item, scope, now)])),
      );
    };
    const restore = (error: string) => {
      toast.error(error);
      void load();
    };

    if (item.recurring) {
      const scope = await dialog.choice({
        title: "Cancel repeating booking",
        options: [
          { value: "this", label: "This time only", description: "The rest of the series stays." },
          { value: "following", label: "This and following", description: "Earlier times stay." },
          { value: "all", label: "Whole series" },
        ],
        cancelLabel: "Keep it",
      });
      if (!scope) return;
      hide(scope as CancelScope);
      const outcome = await requestCancel(item.id, { scope: scope as CancelScope, occurrenceStart: item.occurrenceStart });
      if (!outcome.ok) {
        restore(outcome.error);
        return;
      }
      if (scope === "this") toast.success(underway ? "Booking ended." : "Booking cancelled.");
      else if (scope === "following") toast.success("Series cancelled from here.");
      else toast.success("Series cancelled.");
      void load();
      return;
    }

    const ok = await dialog.confirm({
      title: `${underway ? "End" : "Cancel"} ${quoted(item.title, "this booking")}${underway ? " now" : ""}?`,
      description: underway ? "The rest of the slot frees up for others." : undefined,
      confirmLabel: underway ? "End now" : "Cancel booking",
      cancelLabel: "Keep it",
      tone: "destructive",
    });
    if (!ok) return;
    hide("this");
    const outcome = await requestCancel(item.id);
    if (!outcome.ok) {
      restore(outcome.error);
      return;
    }
    toast.success(underway ? "Booking ended." : "Booking cancelled.");
    void load();
  };

  if (rooms.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <PageTitle hidden>Rooms</PageTitle>
        <CalendarTabs open="rooms" access={MEMBER_ACCESS} />
        <NoRoomsState />
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <PageTitle hidden>Rooms</PageTitle>
      <CalendarHeader
        tabs={{ open: "rooms", access: MEMBER_ACCESS }}
        nav={{
          step: "day",
          onStep: (delta) => setDate(shiftDay(dateKey, delta)),
          onToday: () => setDate(todayKey),
          onTodayNow: dateKey === todayKey,
          children: (
            <>
              <DateField
                mode="date"
                size="sm"
                ariaLabel="Day"
                value={dateKey}
                onChange={(v) => v && setDate(v)}
                formatValue={(v) => formatDay(v, "UTC")}
                className="w-36 md:w-44"
                buttonClassName="w-full"
              />
              {itemsByRoom === null && (
                <Loader2
                  role="status"
                  aria-label="Loading bookings"
                  className="size-icon animate-spin text-muted-foreground motion-reduce:animate-none"
                />
              )}
            </>
          ),
        }}
        actions={
          <Button className="max-xl:ml-auto" onClick={openDraftNext}>
            <Plus className="size-icon" />
            Book room
          </Button>
        }
      />

      <section
        aria-busy={itemsByRoom === null}
        className={cn(
          CALENDAR_SHEET_CLASS,
          "flex flex-col overflow-hidden transition-opacity md:min-h-0 md:flex-1",
          itemsByRoom === null && "opacity-60",
        )}
      >
        <DayTimeline
          dateKey={dateKey}
          rooms={rooms}
          itemsByRoom={itemsByRoom}
          selectedKey={detail ? itemKey(detail.item) : null}
          onPickSlot={openDraftAt}
          onOpen={(item, roomId, anchor) => setDetail({ item, roomId, anchor })}
        />
      </section>

      {detail && (
        <BookingDetailPopover
          item={detail.item}
          roomName={rooms.find((r) => r.id === detail.roomId)?.name ?? ""}
          anchor={detail.anchor}
          access={bookingAccess(detail.item, { userId, core }, new Date())}
          onClose={() => setDetail(null)}
          onEdit={() => void editBooking(detail)}
          onCancel={() => void cancelBooking(detail.item)}
        />
      )}

      <BookingModal
        rooms={rooms}
        terms={repeatTerms}
        initial={draft}
        onClose={() => setDraft(null)}
        onSaved={(date) => {
          setDraft(null);
          if (date === dateKey) void load();
          else setDate(date);
        }}
      />
    </div>
  );
}

// Every room's day side by side: one shared hour axis, then a column per room.
// The grid is its own scroller (the shell's page scroll can't hold a sticky
// row), so the room names stay put while the hours scroll under them, and the
// hour axis stays put when many rooms scroll sideways.
function DayTimeline({
  dateKey,
  rooms,
  itemsByRoom,
  selectedKey,
  onPickSlot,
  onOpen,
}: {
  dateKey: string;
  rooms: RoomInfo[];
  itemsByRoom: Record<string, ScheduleItem[]> | null;
  selectedKey: string | null;
  onPickSlot: (roomId: string, start: Date, end: Date) => void;
  onOpen: (item: ScheduleItem, roomId: string, anchor: DOMRect) => void;
}) {
  // Unset until mounted: the server renders in its own timezone, and React
  // keeps a server-rendered style through hydration, so a "now" line placed
  // there would sit hours off until the next tick.
  const [mountedNow, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  const hours = useMemo(
    () => Array.from({ length: DAY_END_HOUR - DAY_START_HOUR + 1 }, (_, i) => DAY_START_HOUR + i),
    [],
  );

  return (
    <div className="isolate overflow-auto max-md:max-h-[calc(100dvh-14rem)] md:min-h-0 md:flex-1">
      <div className="min-w-fit">
        <div className="sticky top-0 z-[4] flex border-b border-border bg-card">
          <div className={cn(AXIS_COLUMN, "z-[1]")} />
          {rooms.map((r) => (
            <div key={r.id} className={cn(ROOM_COLUMN, "px-3 py-2")}>
              <h2 className="truncate text-sm font-semibold text-foreground">{r.name}</h2>
              <p className="truncate text-xs text-muted-foreground" title={r.description ?? undefined}>
                {r.capacity ? `Seats ${r.capacity}` : null}
                {r.description && (
                  <span className="max-md:hidden">
                    {r.capacity ? ", " : ""}
                    {r.description}
                  </span>
                )}
                {"\u00a0"}
              </p>
            </div>
          ))}
        </div>
        <div className="relative flex" style={{ height: (DAY_END_HOUR - DAY_START_HOUR) * HOUR_PX }}>
          <div className={cn(AXIS_COLUMN, "z-[4]")}>
            {hours.slice(0, -1).map((h) => (
              <span
                key={h}
                className="absolute inset-x-0 whitespace-nowrap px-2 pt-1 text-right text-xs text-muted-foreground"
                style={{ top: (h - DAY_START_HOUR) * HOUR_PX }}
              >
                {formatHour(h)}
              </span>
            ))}
          </div>
          {rooms.map((r) => (
            <RoomColumn
              key={r.id}
              dateKey={dateKey}
              hours={hours}
              items={itemsByRoom ? (itemsByRoom[r.id] ?? []) : null}
              selectedKey={selectedKey}
              mountedNow={mountedNow}
              onPickSlot={(start, end) => onPickSlot(r.id, start, end)}
              onOpen={(item, anchor) => onOpen(item, r.id, anchor)}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function RoomColumn({
  dateKey,
  hours,
  items,
  selectedKey,
  mountedNow,
  onPickSlot,
  onOpen,
}: {
  dateKey: string;
  hours: number[];
  items: ScheduleItem[] | null;
  selectedKey: string | null;
  mountedNow: number | null;
  onPickSlot: (start: Date, end: Date) => void;
  onOpen: (item: ScheduleItem, anchor: DOMRect) => void;
}) {
  const now = mountedNow ?? Date.now();

  const dayStart = atTime(dateKey, `${DAY_START_HOUR}:00`).getTime();
  const dayEnd = atTime(dateKey, `${DAY_END_HOUR}:00`).getTime();
  const yFor = (t: number) =>
    ((Math.min(Math.max(t, dayStart), dayEnd) - dayStart) / 3_600_000) * HOUR_PX;

  // Minutes past DAY_START_HOUR, measured from the top of the timeline column.
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const dayMinutes = (DAY_END_HOUR - DAY_START_HOUR) * 60;
  const minutesAt = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return Math.min(Math.max(((e.clientY - rect.top) / HOUR_PX) * 60, 0), dayMinutes);
  };
  const dragging = drag !== null && Math.abs(drag.to - drag.from) >= DRAG_THRESHOLD_MIN;
  const dragRange = drag && {
    from: Math.floor(Math.min(drag.from, drag.to) / DRAG_SNAP_MIN) * DRAG_SNAP_MIN,
    to: Math.ceil(Math.max(drag.from, drag.to) / DRAG_SNAP_MIN) * DRAG_SNAP_MIN,
  };
  const at = (minutes: number) => new Date(dayStart + minutes * 60_000);

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const m = minutesAt(e);
    setDrag({ from: m, to: m });
  };

  const endDrag = () => {
    if (!drag || !dragRange) return;
    setDrag(null);
    const clock = new Date();
    if (dragging) {
      const start = notInPast(at(dragRange.from), clock);
      if (start >= at(dragRange.to)) return;
      onPickSlot(start, at(dragRange.to));
      return;
    }
    const slot = at(Math.floor(drag.from / SNAP_MIN) * SNAP_MIN);
    if (slot.getTime() + SNAP_MIN * 60_000 < clock.getTime()) return;
    const { start, end } = slotForClick(slot, items ?? [], clock);
    onPickSlot(start, end);
  };

  const lanes = overlapLanes(items ?? []);

  return (
    <div
      role="presentation"
      className={cn(ROOM_COLUMN, "relative cursor-pointer select-none")}
      onPointerDown={startDrag}
      onPointerMove={(e) => drag && setDrag({ ...drag, to: minutesAt(e) })}
      onPointerUp={endDrag}
      onPointerCancel={() => setDrag(null)}
    >
      {hours.slice(1, -1).map((h) => (
        <div
          key={h}
          className="pointer-events-none absolute inset-x-0 border-t border-foreground/10"
          style={{ top: (h - DAY_START_HOUR) * HOUR_PX }}
        />
      ))}

      {items?.map((item, index) => {
        const start = new Date(item.start).getTime();
        const end = new Date(item.end).getTime();
        if (end <= dayStart || start >= dayEnd) return null;
        const top = yFor(start);
        const height = Math.max(yFor(end) - top, 22);
        const short = height <= SHORT_CARD_PX;
        const when = formatTimeRange(item.start, item.end, browserZone());
        const { lane, lanes: laneCount } = lanes[index]!;
        const selected = selectedKey === itemKey(item);
        return (
          <Tooltip
            key={itemKey(item)}
            variant="rich"
            placement="right"
            content={
              short && !selected ? (
                <>
                  <span className="block font-medium">{item.title}</span>
                  {bookingWhen(item)}
                  <span className="block text-muted-foreground">{organizerName(item)}</span>
                </>
              ) : null
            }
          >
            <button
              type="button"
              aria-haspopup="dialog"
              aria-label={`${item.title}, ${when}, ${organizerName(item)}`}
              onClick={(e) => onOpen(item, e.currentTarget.getBoundingClientRect())}
              className={cn(
                "absolute flex cursor-pointer flex-col overflow-hidden rounded-md bg-os-accent-ink/15 px-2.5 text-left text-xs text-foreground transition-colors hover:bg-os-accent-ink/25 hover:z-[1] focus:outline-none focus-visible:z-[1] focus-visible:ring-2 focus-visible:ring-ring",
                short ? "justify-center py-0.5" : "justify-start py-1.5",
                selected && "z-[1] ring-2 ring-os-accent-ink",
              )}
              style={{
                top,
                height,
                left: `calc(3px + ${lane} * (100% - 6px) / ${laneCount})`,
                width: `calc((100% - 6px) / ${laneCount} - ${laneCount > 1 ? 2 : 0}px)`,
              }}
            >
              <span className="flex min-w-0 items-center gap-1">
                <span className="min-w-0 truncate font-semibold">{item.title}</span>
                {item.recurring && <Repeat className="size-icon-sm shrink-0 text-muted-foreground" aria-label="Repeats" />}
              </span>
              {!short && (
                <span className="block truncate text-muted-foreground">
                  <span className="max-md:hidden">{organizerName(item)}, </span>
                  {when}
                </span>
              )}
            </button>
          </Tooltip>
        );
      })}

      {dragging && dragRange && (
        <div
          className="pointer-events-none absolute inset-x-[3px] z-[2] rounded-md border border-os-accent-ink bg-os-accent-ink/15 px-2.5 py-1 text-xs font-semibold text-foreground"
          style={{ top: (dragRange.from / 60) * HOUR_PX, height: ((dragRange.to - dragRange.from) / 60) * HOUR_PX }}
        >
          {formatTimeRange(at(dragRange.from), at(dragRange.to), browserZone())}
        </div>
      )}

      {mountedNow !== null && dateKey === dayKey(new Date()) && now > dayStart && now < dayEnd && (
        <NowLine top={yFor(now)} />
      )}
    </div>
  );
}
