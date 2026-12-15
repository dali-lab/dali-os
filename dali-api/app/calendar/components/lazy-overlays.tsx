import { lazy } from "react";

const load = {
  composer: () => import("~/calendar/components/composer"),
  createEvent: () => import("~/calendar/components/CreateEventModal"),
  editMeeting: () => import("~/calendar/components/EditMeetingModal"),
  settings: () => import("~/calendar/components/CalendarSettingsModal"),
  search: () => import("~/calendar/components/CalendarSearchBar"),
  workingHours: () => import("~/calendar/components/WorkingHoursPopover"),
  classes: () => import("~/calendar/components/ClassesManager"),
};

export const EventComposer = lazy(() => load.composer().then((m) => ({ default: m.EventComposer })));
export const CreateEventModal = lazy(() => load.createEvent().then((m) => ({ default: m.CreateEventModal })));
export const EditMeetingModal = lazy(() => load.editMeeting().then((m) => ({ default: m.EditMeetingModal })));
export const CalendarSettingsModal = lazy(() => load.settings().then((m) => ({ default: m.CalendarSettingsModal })));
export const CalendarSearchBar = lazy(() => load.search().then((m) => ({ default: m.CalendarSearchBar })));
export const WorkingHoursPopover = lazy(() => load.workingHours().then((m) => ({ default: m.WorkingHoursPopover })));
export const ClassesManagerModal = lazy(() => load.classes().then((m) => ({ default: m.ClassesManagerModal })));

/** Fetch every overlay's code ahead of the first click that opens one. */
export function preloadCalendarOverlays(): Promise<unknown> {
  return Promise.all(Object.values(load).map((fn) => fn().catch(() => undefined)));
}
