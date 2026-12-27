import { prisma } from "~/lib/db.server";
import * as neon from "./neon.server";
import {
  ProtectedResourceError,
  assertFlyAppMutable,
  assertNeonProjectMutable,
  ownNeonEndpointIds,
} from "./guard.server";

export class InfraLinkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InfraLinkError";
  }
}

/** Refuses a protected Neon project, including the one this app's own database lives in. */
export async function assertNeonProjectUsable(neonProjectId: string): Promise<void> {
  assertNeonProjectMutable(neonProjectId);
  const own = ownNeonEndpointIds();
  if (own.length === 0 || !neon.neonConfigured()) return;
  const endpoints = await neon.listEndpoints(neonProjectId);
  if (endpoints.some((e) => own.includes(e.id))) throw new ProtectedResourceError(neonProjectId);
}

export async function assertNotClaimedElsewhere(
  projectId: string,
  link: { neonProjectIds?: string[]; flyAppNames?: string[] },
): Promise<void> {
  const neonIds = link.neonProjectIds ?? [];
  const apps = link.flyAppNames ?? [];
  const or = [
    ...(neonIds.length ? [{ neonProjectIds: { hasSome: neonIds } }] : []),
    ...(apps.length ? [{ flyAppNames: { hasSome: apps } }] : []),
  ];
  if (or.length === 0) return;
  const other = await prisma.project.findFirst({
    where: { id: { not: projectId }, OR: or },
    select: { name: true, neonProjectIds: true, flyAppNames: true },
  });
  if (!other) return;
  const taken = neonIds.find((id) => other.neonProjectIds.includes(id)) ?? apps.find((a) => other.flyAppNames.includes(a));
  throw new InfraLinkError(`${other.name} already has ${taken}.`);
}

/** Every check a Neon project or Fly app must pass before DALI OS links or acts on it for a project. */
export async function assertInfraLinkable(
  projectId: string,
  link: { neonProjectIds?: string[]; flyAppNames?: string[] },
  opts: { linkedNeonIds?: readonly string[] } = {},
): Promise<void> {
  for (const app of link.flyAppNames ?? []) assertFlyAppMutable(app);
  for (const id of link.neonProjectIds ?? []) {
    if (opts.linkedNeonIds?.includes(id)) assertNeonProjectMutable(id);
    else await assertNeonProjectUsable(id);
  }
  await assertNotClaimedElsewhere(projectId, link);
}

export function infraLinkRefusal(err: unknown): string | null {
  if (err instanceof InfraLinkError) return err.message;
  if (err instanceof ProtectedResourceError) return err.message;
  return null;
}
