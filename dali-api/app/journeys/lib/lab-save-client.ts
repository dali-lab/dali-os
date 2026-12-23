type SaveArgs = { request: Request; serverAction: () => Promise<unknown> };

/** A lab save that can't reach the server resolves as offline, so the route's error page doesn't replace the lab. */
export async function labSafeClientAction({ request, serverAction }: SaveArgs): Promise<unknown> {
  const intent = (await request.clone().formData()).get("intent");
  try {
    return await serverAction();
  } catch (err) {
    if (intent !== "lab-files-save" || err instanceof Response) throw err;
    return { ok: false, offline: true };
  }
}
