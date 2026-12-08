import { cachedTerms } from "~/lib/reference-cache.server";
import type { RepeatTermDTO } from "~/calendar/lib/types";

export async function repeatTermOptions(): Promise<RepeatTermDTO[]> {
  return (await cachedTerms()).map((t) => ({
    code: t.code,
    startDate: t.startDate.toISOString(),
    endDate: t.endDate.toISOString(),
  }));
}
