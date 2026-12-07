import { useState } from "react";
import { Link, redirect, useLoaderData, useNavigate } from "react-router";
import type { Route } from "./+types/alumni.welcome";
import { requireAuth } from "~/lib/auth";
import { pickSafeLoginNext, redirectToLogin } from "~/lib/login-next";
import { onboardingExitPath, withNext } from "~/alumni/lib/alumni-onboarding";
import { prisma } from "~/lib/db.server";
import { readOnlyRoles } from "~/lib/read-only-roles.server";
import { usePixelNavigate } from "~/components/pixel-transition/PixelTransition";
import { AvatarCreator } from "~/components/alumni-game/AvatarCreator";
import { DaliTiles } from "~/components/alumni-game/DaliTiles";
import { AVATAR_ASSETS } from "~/components/alumni-game/assets";
import { isAvatarConfig, type AvatarConfig } from "~/components/alumni-game/pixel-avatar";
import "~/components/alumni-game/alumni-game.css";

export const meta: Route.MetaFunction = () => [{ title: "Welcome back · DALI OS" }];

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const userId = auth.user.sub;
  const roles = await readOnlyRoles(userId, request);
  if (!roles.isLabMemberOrAlum) return redirect("/");

  const avatar = await prisma.pixelAvatar.findUnique({
    where: { userId },
    select: { skinTone: true, eyeColor: true, hairColor: true, hairstyle: true },
  });
  const next = pickSafeLoginNext(new URL(request.url).searchParams.get("next"));
  return { avatar: avatar && isAvatarConfig(avatar) ? avatar : null, next };
}

export default function AlumniWelcome() {
  const { avatar, next } = useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const pixelNavigate = usePixelNavigate();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(config: AvatarConfig) {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/alumni-game/avatar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(config),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !data?.ok) {
        setError(data?.error ?? "Couldn't save your avatar. Try again?");
        return;
      }
      navigate(withNext("/alumni/lab", next));
    } catch {
      setError("Couldn't save your avatar. Try again?");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="ag-page">
      <DaliTiles corner="tr" />
      <DaliTiles corner="bl" />
      <Link
        to={onboardingExitPath(next)}
        className="ag-exit"
        onClick={(e) => {
          e.preventDefault();
          pixelNavigate("leave", onboardingExitPath(next), e.currentTarget);
        }}
      >
        Finish later <span aria-hidden>✕</span>
      </Link>
      <h1>Make your pixel self</h1>
      <AvatarCreator initial={avatar} assets={AVATAR_ASSETS} saving={saving} error={error} onSave={save} />
    </main>
  );
}
