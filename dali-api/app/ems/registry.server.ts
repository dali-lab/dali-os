import { educationSource } from "./sources/education.server";
import type { EmsBookingSource } from "./sources/types";

export const EMS_SOURCES: Record<string, EmsBookingSource> = {
  [educationSource.kind]: educationSource,
};

export function getEmsSource(kind: string | undefined): EmsBookingSource | null {
  return kind && Object.hasOwn(EMS_SOURCES, kind) ? EMS_SOURCES[kind]! : null;
}
