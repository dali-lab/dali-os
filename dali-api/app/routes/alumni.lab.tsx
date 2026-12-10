import { redirect, useLoaderData } from "react-router";
import type { Route } from "./+types/alumni.lab";
import { requireAuth } from "~/lib/auth";
import { pickSafeLoginNext, redirectToLogin } from "~/lib/login-next";
import { withNext } from "~/alumni/lib/alumni-onboarding";
import { prisma } from "~/lib/db.server";
import { readOnlyRoles } from "~/lib/read-only-roles.server";
import { loadQuestState } from "~/alumni/lib/alumni-game.server";
import { pendingContactCode } from "~/members/lib/contact-email.server";
import { loadWorthALook } from "~/alumni/lib/alumni-onboarding.server";
import { DEFAULT_AVATAR, isAvatarConfig } from "~/components/alumni-game/pixel-avatar";
import { LabSceneView } from "~/components/alumni-game/LabSceneView";

export const meta: Route.MetaFunction = () => [{ title: "The Lab · DALI OS" }];

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const userId = auth.user.sub;
  const roles = await readOnlyRoles(userId, request);
  if (!roles.isLabMember) return redirect("/");

  const next = pickSafeLoginNext(new URL(request.url).searchParams.get("next"));
  const row = await prisma.pixelAvatar.findUnique({
    where: { userId },
    select: {
      skinTone: true,
      eyeColor: true,
      hairColor: true,
      hairstyle: true,
      questAcceptedAt: true,
    },
  });
  const stored = row
    ? { skinTone: row.skinTone, eyeColor: row.eyeColor, hairColor: row.hairColor, hairstyle: row.hairstyle }
    : null;
  let avatar = stored && isAvatarConfig(stored) ? stored : null;
  if (!avatar) {
    const onboarded =
      roles.hasAlumniView &&
      (await prisma.user.findUnique({ where: { id: userId }, select: { alumniOnboardedAt: true } }))?.alumniOnboardedAt;
    if (!onboarded) return redirect(withNext("/alumni/welcome", next));
    avatar = DEFAULT_AVATAR;
  }

  const [{ profile, ctx }, pendingEmailCode, chatLog, worthALook] = await Promise.all([
    loadQuestState(userId),
    pendingContactCode(userId),
    prisma.alumniChatMessage.findMany({
      where: { userId },
      orderBy: { createdAt: "asc" },
      take: 200,
      select: { from: true, text: true },
    }),
    roles.hasAlumniView ? loadWorthALook(userId) : Promise.resolve(null),
  ]);
  return {
    avatar,
    playerName: auth.user.firstName ?? "",
    profile,
    questCtx: { ...ctx, pendingEmailCode },
    questEnabled: roles.hasAlumniView,
    userId,
    questAccepted: row?.questAcceptedAt != null,
    worthALook,
    next,
    chatLog: chatLog.map((m) => ({ from: m.from as "tim" | "you", text: m.text })),
  };
}

export default function AlumniLab() {
  const { avatar, playerName, profile, questCtx, questAccepted, questEnabled, userId, chatLog, next, worthALook } =
    useLoaderData<typeof loader>();
  return (
    <LabSceneView
      avatar={avatar}
      playerName={playerName}
      profile={profile}
      questCtx={questCtx}
      questAccepted={questAccepted}
      questEnabled={questEnabled}
      userId={userId}
      chatLog={chatLog}
      next={next}
      worthALook={worthALook}
    />
  );
}
