import { CalendarDays, Clock3, DoorOpen, Settings } from "lucide-react";
import { useLocation } from "react-router";
import { PageTabRow } from "~/components/os-page";
import { PageBarMenuItems } from "~/components/shell/page-bar-slot";
import type { CalendarAccess } from "~/calendar/lib/calendar-access";
import { dropOneVisitParams } from "~/calendar/lib/one-visit-params";
import { ROOMS_PATH } from "~/rooms/lib/paths";

export type CalendarTab = "calendar" | "rooms" | "timesheet";

/** The Calendar page's tabs. `home` is where the grid lives: /calendar, or the portal's copy of it. */
export function CalendarTabs({
  open,
  access,
  home = "/calendar",
  settingsOpen = false,
}: {
  open: CalendarTab;
  access: CalendarAccess;
  home?: string;
  settingsOpen?: boolean;
}) {
  const { pathname, search } = useLocation();
  const gridHref = (extra: Record<string, string>) => {
    const params = dropOneVisitParams(new URLSearchParams(pathname === home ? search : ""));
    params.delete("tab");
    params.delete("settings");
    for (const [name, value] of Object.entries(extra)) params.set(name, value);
    const query = params.toString();
    return query ? `${home}?${query}` : home;
  };
  const settingsHref = gridHref({ ...(open === "timesheet" && { tab: "timesheet" }), settings: "calendars" });

  return (
    <>
      <PageBarMenuItems
        items={[{ group: "contents", key: "settings", label: "Calendar settings", icon: Settings, to: settingsHref }]}
      />
      <PageTabRow
        label="Calendar"
        tabs={[
          { label: "Calendar", icon: CalendarDays, active: open === "calendar", href: gridHref({}) },
          ...(access.canLogTime
            ? [{ label: "Timesheet", icon: Clock3, active: open === "timesheet", href: gridHref({ tab: "timesheet" }) }]
            : []),
          ...(access.canBookRooms
            ? [{ label: "Rooms", icon: DoorOpen, active: open === "rooms", href: ROOMS_PATH }]
            : []),
        ]}
        settings={{ active: settingsOpen, label: "Calendar settings", href: settingsHref }}
      />
    </>
  );
}
