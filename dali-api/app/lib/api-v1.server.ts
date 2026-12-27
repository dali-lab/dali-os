const CODES: Record<number, string> = {
  400: "invalid_request",
  401: "unauthorized",
  403: "forbidden",
  404: "not_found",
  405: "method_not_allowed",
  409: "conflict",
  413: "payload_too_large",
  429: "rate_limited",
  500: "internal_error",
};

export function apiError(status: number, message: string, headers?: HeadersInit): Response {
  return Response.json({ error: { code: CODES[status] ?? CODES[500], message } }, { status, headers });
}

/** Restates an error Response from a shared helper (safeJson, checkRateLimit) in the /api/v1 error shape. */
export async function asApiError(response: Response): Promise<Response> {
  let message = "Request failed";
  try {
    const body = (await response.clone().json()) as { error?: unknown };
    if (typeof body.error === "string") message = body.error;
  } catch {
    // keep the generic message
  }
  const retryAfter = response.headers.get("Retry-After");
  return apiError(response.status, message, retryAfter ? { "Retry-After": retryAfter } : undefined);
}
