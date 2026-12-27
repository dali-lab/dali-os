import { redirect, useLoaderData } from "react-router";
import type { Route } from "./+types/alumni.lab";
import { requireAuth } from "~/lib/auth";
import { pickSafeLoginNext, redirectToLogin } from "~/lib/login-next";
import { withNext } from "~/alumni/lib/alumni-onboarding";
import { prisma } from "~/lib/db.server";
import { readOnlyRoles } from "~/lib/read-only-roles.server";
import { canEnterPixelLab } from "~/lib/pixel-lab-access.server";
import { loadQuestState } from "~/alumni/lib/alumni-game.server";
import { pendingContactCode } from "~/members/lib/contact-email.server";
import { loadWorthALook } from "~/alumni/lib/alumni-onboarding.server";
import { DEFAULT_AVATAR, storedAvatar, wornItems, type AvatarConfig } from "~/components/alumni-game/pixel-avatar";
import { LabSceneView } from "~/components/alumni-game/LabSceneView";
import { resolveActiveActivitiesForUser } from "~/lib/activities.server";
import { ActivitiesProvider } from "~/components/activities/ActivitiesProvider";

const CHAT_LOG_LIMIT = 200;

export const meta: Route.MetaFunction = () => [{ title: "The Lab · DALI OS" }];

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const userId = auth.user.sub;
  const roles = await readOnlyRoles(userId, request);
  if (!(await canEnterPixelLab(userId, roles, request))) return redirect("/");

  const params = new URL(request.url).searchParams;
  const next = pickSafeLoginNext(params.get("next"));
  const boardParam = params.get("board");
  const openBoard = boardParam && /^[\w:-]{1,64}$/.test(boardParam) ? boardParam : null;
  const row = await prisma.pixelAvatar.findUnique({
    where: { userId },
    select: {
      skinTone: true,
      eyeColor: true,
      hairColor: true,
      hairstyle: true,
      outfit: true,
      bottom: true,
      shoes: true,
      face: true,
      item: true,
      items: true,
      questAcceptedAt: true,
      guideDoneAt: true,
    },
  });
  const stored = row
    ? { skinTone: row.skinTone, eyeColor: row.eyeColor, hairColor: row.hairColor, hairstyle: row.hairstyle, outfit: row.outfit, bottom: row.bottom, shoes: row.shoes, face: row.face, items: wornItems(row) }
    : null;
  let avatar: AvatarConfig | null = storedAvatar(stored);
  if (!avatar) {
    const onboarded =
      roles.hasAlumniView &&
      (await prisma.user.findUnique({ where: { id: userId }, select: { alumniOnboardedAt: true } }))?.alumniOnboardedAt;
    if (!onboarded) return redirect(withNext("/alumni/welcome", next));
    avatar = DEFAULT_AVATAR;
  }

  const [{ profile, ctx }, pendingEmailCode, chatLog, worthALook, activeActivities] = await Promise.all([
    loadQuestState(userId),
    pendingContactCode(userId),
    prisma.alumniChatMessage.findMany({
      where: { userId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: CHAT_LOG_LIMIT,
      select: { from: true, text: true },
    }),
    roles.hasAlumniView ? loadWorthALook(userId) : Promise.resolve(null),
    resolveActiveActivitiesForUser(userId, roles, new Date(), "/alumni/lab"),
  ]);
  return {
    avatar,
    playerName: auth.user.firstName ?? "",
    profile,
    questCtx: { ...ctx, pendingEmailCode },
    alumni: roles.hasAlumniView,
    guideDone: row?.guideDoneAt != null,
    userId,
    questAccepted: row?.questAcceptedAt != null,
    worthALook,
    next,
    openBoard,
    activeActivities,
    chatLog: chatLog.reverse().map((m) => ({ from: m.from as "tim" | "you", text: m.text })),
  };
}

export default function AlumniLab() {
  const { avatar, playerName, profile, questCtx, questAccepted, alumni, guideDone, userId, chatLog, next, worthALook, openBoard, activeActivities } =
    useLoaderData<typeof loader>();
  return (
    <ActivitiesProvider activities={activeActivities}>
      <LabSceneView
        openBoard={openBoard}
        avatar={avatar}
        playerName={playerName}
        profile={profile}
        questCtx={questCtx}
        questAccepted={questAccepted}
        alumni={alumni}
        guideDone={guideDone}
        userId={userId}
        chatLog={chatLog}
        next={next}
        worthALook={worthALook}
      />
    </ActivitiesProvider>
  );
}
