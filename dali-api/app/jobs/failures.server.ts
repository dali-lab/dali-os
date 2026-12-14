const MAX_SAMPLES = 5;

export type JobFailures = {
  record(label: string, err: unknown): void;
  readonly count: number;
  result(): { failed: number; errors: string[] };
};

export function jobFailures(job: string): JobFailures {
  let count = 0;
  const errors: string[] = [];
  return {
    record(label, err) {
      count += 1;
      console.error(`[jobs] ${job} ${label} failed:`, err);
      if (errors.length < MAX_SAMPLES) errors.push(`${label}: ${describeError(err)}`);
    },
    get count() {
      return count;
    },
    result() {
      return { failed: count, errors: [...errors] };
    },
  };
}

export function describeError(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  if (err.message) return err.message;
  const { status, request } = err as { status?: number; request?: { method?: string; url?: string } };
  return [err.name, status, request?.method, request?.url].filter(Boolean).join(" ");
}
