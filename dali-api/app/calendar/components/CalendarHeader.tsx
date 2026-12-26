import type { ComponentProps, ReactNode } from "react";
import { CalendarTabs } from "~/calendar/components/CalendarTabs";
import { DateNav } from "~/calendar/components/DateNav";

/** What the grid sits on: a card on a phone, and a sheet that reaches the window's right and bottom edges beside the rail. */
export const CALENDAR_SHEET_CLASS =
  "rounded-os-card border border-border bg-card lg:-mb-3 lg:-mr-5 lg:rounded-b-none lg:rounded-tr-none lg:border-b-0 lg:border-r-0";

/** The date, the tabs and the actions, on one row where there is room and with the tabs on top where there isn't. */
export function CalendarHeader({
  tabs,
  nav,
  actions,
}: {
  tabs: ComponentProps<typeof CalendarTabs>;
  nav: ComponentProps<typeof DateNav>;
  actions: ReactNode;
}) {
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-3">
      <DateNav {...nav} />
      <div className="min-w-0 max-xl:order-first max-xl:basis-full xl:ml-auto">
        <CalendarTabs {...tabs} />
      </div>
      {actions}
    </div>
  );
}
