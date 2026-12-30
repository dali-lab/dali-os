import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { withNext } from "~/lib/login-next";
import { onboardingExitPath } from "~/alumni/lib/alumni-onboarding";
import type { WardrobeData } from "~/alumni/lib/avatar-wardrobe.server";
import { usePixelNavigate } from "~/components/pixel-transition/PixelTransition";
import closeArt from "~/assets/alumni-lab/ui/icon-close-light.png";
import backArt from "~/assets/alumni-lab/ui/icon-back.png";
import { AvatarCreator } from "./AvatarCreator";
import type { DrawPrize, DrawResult } from "./LuckyDraw";
import { GameAudio } from "./GameAudio";
import { AVATAR_ASSETS } from "./assets";
import type { AvatarConfig, StoreEntry } from "./pixel-avatar";
import "./alumni-game.css";

export function WardrobePage({ data, view }: { data: WardrobeData; view: "store" | "closet" }) {
  const { avatar, next, coins: startCoins, owned: startOwned } = data;
  const inCloset = view === "closet";
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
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

  async function draw(): Promise<DrawResult> {
    setError(null);
    try {
      const res = await fetch("/api/alumni-game/draw", { method: "POST" });
      const data = (await res.json().catch(() => null)) as
        | { ok?: boolean; error?: string; coins?: number; owned?: string[]; prize?: DrawPrize }
        | null;
      if (typeof data?.coins === "number" && Array.isArray(data.owned)) setWallet({ coins: data.coins, owned: data.owned });
      if (res.ok && data?.prize) return { prize: data.prize };
      const message = data?.error ?? "Couldn't draw. Try again?";
      setError(message);
      return { error: message };
    } catch {
      setError("Couldn't draw. Try again?");
      return { error: "Couldn't draw. Try again?" };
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
    <main className={`ag-page ag-page-closet ag-page-${view}`}>
      <GameAudio music={inCloset ? "home" : "store"} />
      <AvatarCreator
        startOnEarn={searchParams.get("tab") === "earn"}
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
        title={inCloset ? "My closet" : "DALI store"}
        view={view}
        closetLink={
          avatar ? (
            <Link to={withNext(inCloset ? "/alumni/welcome" : "/alumni/closet", next)} className="ag-hud ag-closet-switch">
              {inCloset ? "Go to the store" : "Go to my closet"}
            </Link>
          ) : null
        }
        initial={avatar}
        assets={AVATAR_ASSETS}
        saving={saving}
        error={error}
        coins={wallet.coins}
        owned={wallet.owned}
        buying={buying}
        onBuy={buy}
        onDraw={draw}
        onSave={save}
      />
    </main>
  );
}
