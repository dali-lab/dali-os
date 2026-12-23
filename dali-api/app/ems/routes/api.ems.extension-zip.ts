import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { forbidden, requireAuth } from "~/lib/auth";
import { isCore } from "~/lib/roles";

export const EXTENSION_ZIP_PATH = resolve(process.cwd(), "app/ems/extension/ems-extension.zip");

export async function loader({ request }: { request: Request }) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  if (!(await isCore(auth.user.sub, request))) return forbidden(request);
  const zip = await readFile(EXTENSION_ZIP_PATH);
  return new Response(new Uint8Array(zip), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": 'attachment; filename="dali-ems-extension.zip"',
      "Cache-Control": "private, no-store",
    },
  });
}
