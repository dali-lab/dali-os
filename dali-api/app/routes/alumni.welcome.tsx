import { useState } from "react";
import { Link, redirect, useLoaderData, useNavigate } from "react-router";
import type { Route } from "./+types/alumni.welcome";
import { requireAuth } from "~/lib/auth";
import { pickSafeLoginNext, redirectToLogin } from "~/lib/login-next";
import { onboardingExitPath, withNext } from "~/alumni/lib/alumni-onboarding";
import { prisma } from "~/lib/db.server";
import { readOnlyRoles } from "~/lib/read-only-roles.server";
import { canEnterPixelLab } from "~/lib/pixel-lab-access.server";
import { usePixelNavigate } from "~/components/pixel-transition/PixelTransition";
import closeArt from "~/assets/alumni-lab/ui/icon-close-light.png";
import backArt from "~/assets/alumni-lab/ui/icon-back.png";
import { AvatarCreator } from "~/components/alumni-game/AvatarCreator";
import { GameAudio } from "~/components/alumni-game/GameAudio";
import { AVATAR_ASSETS } from "~/components/alumni-game/assets";
import { STARTING_COINS, storedAvatar, type AvatarConfig, type StoreEntry } from "~/components/alumni-game/pixel-avatar";
import "~/components/alumni-game/alumni-game.css";

export const meta: Route.MetaFunction = () => [{ title: "Welcome back · DALI OS" }];

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const userId = auth.user.sub;
  const roles = await readOnlyRoles(userId, request);
  if (!(await canEnterPixelLab(userId, roles, request))) return redirect("/");

  const avatar = await prisma.pixelAvatar.findUnique({
    where: { userId },
    select: { skinTone: true, eyeColor: true, hairColor: true, hairstyle: true, outfit: true, item: true, coins: true, owned: true },
  });
  const next = pickSafeLoginNext(new URL(request.url).searchParams.get("next"));
  const config = avatar
    ? { skinTone: avatar.skinTone, eyeColor: avatar.eyeColor, hairColor: avatar.hairColor, hairstyle: avatar.hairstyle, outfit: avatar.outfit, item: avatar.item }
    : null;
  return {
    avatar: storedAvatar(config),
    coins: avatar?.coins ?? STARTING_COINS,
    owned: avatar?.owned ?? [],
    next,
  };
}

export default function AlumniWelcome() {
  const { avatar, next, coins: startCoins, owned: startOwned } = useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const pixelNavigate = usePixelNavigate();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wallet, setWallet] = useState({ coins: startCoins, owned: startOwned });
  const [buying, setBuying] = useState<string | null>(null);

  async function buy(entry: StoreEntry) {
    setBuying(entry.id);
    setError(null);
    try {
      const res = await fetch("/api/alumni-game/store", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ item: entry.id }),
      });
      const data = (await res.json().catch(() => null)) as
        | { ok?: boolean; error?: string; coins?: number; owned?: string[] }
        | null;
      if (typeof data?.coins === "number" && Array.isArray(data.owned)) setWallet({ coins: data.coins, owned: data.owned });
      if (!res.ok || !data?.ok) setError(data?.error ?? `Couldn't buy ${entry.label}. Try again?`);
    } catch {
      setError(`Couldn't buy ${entry.label}. Try again?`);
    } finally {
      setBuying(null);
    }
  }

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
    <main className="ag-page ag-page-closet">
      <GameAudio />
      <AvatarCreator
        exit={
          avatar ? (
            <Link to={withNext("/alumni/lab", next)} className="ag-hud ag-closet-exit">
              <img className="ag-back-icon" src={backArt} alt="" /> Back to the lab
            </Link>
          ) : (
            <Link
              to={onboardingExitPath(next)}
              className="ag-hud ag-closet-exit"
              onClick={(e) => {
                e.preventDefault();
                pixelNavigate("leave", onboardingExitPath(next), e.currentTarget);
              }}
            >
              Finish later <img className="ag-px-x" src={closeArt} alt="" />
            </Link>
          )
        }
        title="DALI store"
        initial={avatar}
        assets={AVATAR_ASSETS}
        saving={saving}
        error={error}
        coins={wallet.coins}
        owned={wallet.owned}
        buying={buying}
        onBuy={buy}
        onSave={save}
      />
    </main>
  );
}
