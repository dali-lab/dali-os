import type { Route } from "./+types/api.mobile.pass";
import { prisma } from "~/lib/db.server";
import { currentTerm } from "~/lib/roles";
import { resolveWalletPassFields } from "~/wallet/lib/wallet-pass-fields.server";
import { ensureWalletSecret, signWalletToken, walletTokensConfigured } from "~/wallet/lib/wallet-token.server";
import { checkInLocation, formatPassDate, passAccessLevel, passDisplayId } from "~/lib/mobile-format";
import { mobileError, mobileJson, requireMobileUser } from "~/lib/mobile-auth.server";

export async function loader({ request }: Route.LoaderArgs) {
  const guard = await requireMobileUser(request);
  if (!guard.ok) return guard.response;
  const { userId } = guard;
  if (!walletTokensConfigured()) return mobileError("Member passes aren't set up on this server", 503);

  const [fields, secret, term, attendance] = await Promise.all([
    resolveWalletPassFields(userId),
    ensureWalletSecret(userId),
    currentTerm(request),
    prisma.meetingAttendance.findMany({
      where: { userId, present: true },
      orderBy: [{ markedAt: "desc" }, { occurrenceStart: "desc" }],
      take: 20,
      select: {
        id: true,
        status: true,
        markedAt: true,
        checkedInAt: true,
        occurrenceStart: true,
        meeting: { select: { title: true, location: true, rooms: { select: { name: true } } } },
      },
    }),
  ]);

  return mobileJson({
    passId: passDisplayId(userId, fields.memberSinceTerm),
    qrPayload: signWalletToken(userId, secret),
    name: fields.name,
    memberSince: fields.memberSinceTerm,
    accessLevel: passAccessLevel(fields),
    validThrough: term ? formatPassDate(term.endDate) : null,
    checkIns: attendance
      .map((a) => ({ a, at: a.checkedInAt ?? a.markedAt ?? a.occurrenceStart }))
      .sort((x, y) => y.at.getTime() - x.at.getTime())
      .map(({ a, at }) => ({
        id: a.id,
        location: checkInLocation(a.meeting),
        at: at.toISOString(),
        status: a.status,
        checkedInAt: a.checkedInAt?.toISOString() ?? null,
      })),
  });
}
