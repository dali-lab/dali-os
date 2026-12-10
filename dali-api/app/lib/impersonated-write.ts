const deniedWrites = new WeakSet<Request>();

export function markImpersonatedWriteDenied(request: Request): void {
  deniedWrites.add(request);
}

export function isImpersonatedWriteDenied(request: Request): boolean {
  return deniedWrites.has(request);
}

export function impersonatedWriteResponse(): Response {
  return Response.json({ error: "Impersonation is read-only", reason: "impersonating" }, { status: 403 });
}
