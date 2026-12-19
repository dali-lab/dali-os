import { useEffect, useRef, useSyncExternalStore } from "react";
import soundOn from "~/assets/alumni-lab/ui/icon-sound-on.png";
import soundOff from "~/assets/alumni-lab/ui/icon-sound-off.png";
import musicOn from "~/assets/alumni-lab/ui/icon-music-on.png";
import musicOff from "~/assets/alumni-lab/ui/icon-music-off.png";
import { useHudScale } from "./hud";
import {
  getAudioSettings,
  playSfx,
  setAudioSettings,
  startMusic,
  stopMusic,
  subscribeAudioSettings,
  type SfxName,
  type TrackName,
} from "./sound";

const SOUNDING = "button, a[href], [role='button'], [role='radio']";
const OFF = { sfx: false, music: false };

export function GameAudio({ music }: { music?: TrackName }) {
  const ref = useRef<HTMLDivElement>(null);
  const hud = useHudScale();
  const settings = useSyncExternalStore(subscribeAudioSettings, getAudioSettings, () => OFF);

  useEffect(() => {
    const root = ref.current?.closest(".ag-page, .ag-lab") ?? document.body;
    const onClick = (e: Event) => {
      const el = (e.target as Element | null)?.closest<HTMLElement>(SOUNDING);
      if (!el || !root.contains(el) || el.getAttribute("aria-disabled") === "true") return;
      const name = el.dataset.sfx ?? "click";
      if (name !== "none") playSfx(name as SfxName);
    };
    root.addEventListener("click", onClick);
    return () => root.removeEventListener("click", onClick);
  }, []);

  useEffect(() => {
    if (!music || !settings.music) return;
    let started = false;
    const begin = () => {
      if (started) return;
      started = true;
      startMusic(music);
    };
    if (navigator.userActivation?.hasBeenActive) begin();
    window.addEventListener("pointerdown", begin);
    window.addEventListener("keydown", begin);
    return () => {
      window.removeEventListener("pointerdown", begin);
      window.removeEventListener("keydown", begin);
      stopMusic();
    };
  }, [music, settings.music]);

  return (
    <div ref={ref} className="ag-audio" style={{ zoom: hud }} role="group" aria-label="Sound">
      <button
        type="button"
        className="ag-audio-toggle"
        aria-label="Sound effects"
        aria-pressed={settings.sfx}
        data-sfx="none"
        onClick={() => {
          const next = !settings.sfx;
          setAudioSettings({ sfx: next });
          if (next) playSfx("click");
        }}
      >
        <img src={settings.sfx ? soundOn : soundOff} alt="" />
      </button>
      {music ? (
        <button
          type="button"
          className="ag-audio-toggle"
          aria-label="Music"
          aria-pressed={settings.music}
          data-sfx="none"
          onClick={() => {
            const next = !settings.music;
            setAudioSettings({ music: next });
            if (next) startMusic(music);
          }}
        >
          <img src={settings.music ? musicOn : musicOff} alt="" />
        </button>
      ) : null}
    </div>
  );
}
