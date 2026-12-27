import { stringSetCodec, type PersistCodec } from "~/hooks/usePersistedState";
import type { TimesheetHoursScope } from "./types";

export const CALENDAR_HIDDEN_CALS_KEY = "dali:calendar:hiddenCals";
export const CALENDAR_ROLE_COLORS_KEY = "dali:calendar:roleColors";
export const CALENDAR_HOURS_SCOPE_KEY = "dali:calendar:hoursScope";

export const isPlainObject = (v: unknown): v is Record<string, string> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export const isHoursScope = (v: unknown): v is TimesheetHoursScope => v === "week" || v === "period";

export const hoursScopeCodec: PersistCodec<TimesheetHoursScope> = {
  parse: (raw) => (raw === "week" ? "week" : "period"),
  serialize: (value) => value,
};
