import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { Link, useNavigate } from "react-router";
import { createLabScene, type LabScene, type RemotePlayerState } from "./scene";
import { INTERACTABLES, OCCLUDERS, type NpcId } from "./lab-data";
import { QuestPhone } from "./QuestPhone";
import { DialogueBox, type DialogueSpec } from "./DialogueBox";
import { brandTitle } from "./AvatarCreator";
import { ActionMenu } from "./ActionMenu";
import { BoardModal } from "./BoardModal";
import { BoardDirectory } from "./BoardDirectory";
import { GameAudio } from "./GameAudio";
import {
  EMOTE_BROADCAST_MS,
  GESTURES,
  gesture,
  boardKeyFor,
  DEFAULT_GREETING,
  receivedLine,
  type Emote,
  type GestureKey,
  type SocialAction,
  type SocialTarget,
} from "./social";
import { useHudScale } from "./hud";
import { LabLoading, usePreload } from "./LabLoading";
import { playSfx } from "./sound";
import { buildAvatarSprite, framePortrait, type AvatarConfig, type AvatarSprites, type Heading } from "./pixel-avatar";
import {
  HEARTBEAT_CHECK_MS,
  heartbeatDelay,
  remotesChanged,
  samePosition,
  type PresenceSnapshot,
  type RemoteSnapshot,
} from "./presence-cadence";
import { ART, AVATAR_ASSETS } from "./assets";
import backIcon from "~/assets/alumni-lab/ui/icon-back.png";
import coinArt from "~/assets/alumni-lab/ui/icon-coin.png";
import { lorieGuideLines, lorieLines } from "./lorie";
import { withNext } from "~/lib/login-next";
import { onboardingExitPath, worthALookItems, type WorthALookItem } from "~/alumni/lib/alumni-onboarding";
import { usePixelNavigate } from "~/components/pixel-transition/PixelTransition";
import { questPercent, type QuestionContext, type QuestProfile } from "~/alumni/lib/quest";
import { LAB_SERVERS, SERVER_CAPACITY, serverStatus, type LabServerId } from "./servers";
import { SpotCodeWatcher } from "~/components/activities/HuntSpot";
import "./alumni-game.css";

const podLabel = (id: string) => INTERACTABLES.find((i) => i.id === id)?.label ?? "the pod";

const reactionFrames = (npc: NpcId) =>
  Object.keys(ART)
    .map((name) => new RegExp(`^${npc}_reaction_(\\d+)\\.png$`).exec(name))
    .filter((m) => m !== null)
    .sort((a, b) => Number(a[1]) - Number(b[1]))
    .map((m) => ART[m[0]]);
const TIM_REACTION = reactionFrames("tim");
const LORIE_REACTION = reactionFrames("lorie");

const SCENE_ART = {
  base: ART["lab-base.png"],
  overlays: {
    "black-fridge": ART["black-fridge-open.png"],
    "ottoman-1": ART["ottoman-open-1.png"],
    "ottoman-2": ART["ottoman-open-2.png"],
    pizza: ART["pizza-open.png"],
    "pod-appa": ART["pod-appa-door.png"],
    "pod-momo": ART["pod-momo-door.png"],
  },
  npcs: { tim: ART["npc-tim.png"], lorie: ART["npc-lorie.png"] },
  reactions: { tim: TIM_REACTION, lorie: LORIE_REACTION },
  occluders: Object.fromEntries(OCCLUDERS.map((o) => [o.id, ART[`occluder-${o.id}.png`]])),
  emotes: Object.fromEntries(GESTURES.map((g) => [g.key, ART[`emote-${g.key}.png`]])),
};

const NPC_NAMES: Record<NpcId, string> = { tim: "Tim", lorie: "Lorie" };

type PresencePlayer = {
  id: string;
  name: string;
  avatar: AvatarConfig;
  x: number;
  y: number;
  sitting?: Heading;
  pod?: string;
  emote?: Emote;
};

const PRELOAD = [
  SCENE_ART.base,
  ...Object.values(SCENE_ART.overlays),
  ...Object.values(SCENE_ART.npcs),
  ...TIM_REACTION,
  ...LORIE_REACTION,
  ...Object.values(SCENE_ART.occluders),
  ...Object.values(SCENE_ART.emotes),
].filter(Boolean);

export function LabSceneView({
  avatar,
  playerName,
  profile: initialProfile,
  questCtx,
  questAccepted: initiallyAccepted,
  questEnabled = true,
  alumni = true,
  guideDone: initiallyGuided = true,
  userId,
  chatLog,
  next = null,
  worthALook = null,
  openBoard = null,
}: {
  avatar: AvatarConfig;
  playerName: string;
  profile: QuestProfile;
  questCtx: QuestionContext;
  questAccepted: boolean;
  questEnabled?: boolean;
  alumni?: boolean;
  guideDone?: boolean;
  userId: string;
  chatLog: { from: "tim" | "you"; text: string }[];
  next?: string | null;
  worthALook?: { connect: { title: string; detail: string }; peers: { detail: string; to?: string } } | null;
  openBoard?: string | null;
}) {
  const pixelNavigate = usePixelNavigate();
  const worthItems: WorthALookItem[] = worthALook ? worthALookItems(worthALook) : [];
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<LabScene | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [inPod, setInPod] = useState<string | null>(null);
  const [flavor, setFlavor] = useState<string | null>(null);
  const flavorTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const remoteSprites = useRef(new Map<string, AvatarSprites>());
  const portraitOf = (id: string) => {
    const frame = remoteSprites.current.get(id)?.frames[0];
    return frame ? framePortrait(frame) : ART["npc-lorie.png"];
  };
  const [menu, setMenu] = useState<{ target: SocialTarget; at: { x: number; y: number } } | null>(null);
  const [boardFor, setBoardFor] = useState<string | null>(openBoard);
  const [directory, setDirectory] = useState(false);
  const [toast, setToast] = useState<{ text: string; icon: string } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const outgoing = useRef<(Emote & { until: number }) | null>(null);
  const seenEmotes = useRef(new Map<string, number>());
  const showToast = (text: string, kind: GestureKey) => {
    setToast({ text, icon: ART[`emote-${kind}.png`] });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3200);
  };
  const fridgeCodeRef = useRef<string | null>(null);
  const showFlavor = (text: string, interactableId?: string, ms = 3800) => {
    const code = interactableId === "fridge" ? fridgeCodeRef.current : null;
    setFlavor(code ? `${text} One of them has a hunt code on it: ${code}` : text);
    clearTimeout(flavorTimer.current);
    flavorTimer.current = setTimeout(() => setFlavor(null), code ? 10_000 : ms);
  };
  const podTakenDialogue = (pod: string, occupant: { id: string; name: string }): DialogueSpec => ({
    name: occupant.name,
    portrait: portraitOf(occupant.id),
    lines: [`${occupant.name} is already in ${podLabel(pod)}. Kick them out and go in?`],
    choices: [
      {
        label: "yes, kick them out",
        onPick: () => {
          setDialogue(null);
          void fetch("/api/alumni-game/presence", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ intent: "kick", server: serverRef.current, pod }),
          })
            .catch(() => undefined)
            .finally(() => sceneRef.current?.enterPod(pod));
        },
      },
      { label: "never mind", onPick: () => setDialogue(null) },
    ],
  });
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [accepted, setAccepted] = useState(initiallyAccepted);
  const [profile, setProfile] = useState(initialProfile);
  const [rolesRound, setRolesRound] = useState(questCtx.rolesRound ?? null);
  const [pendingEmailCode, setPendingEmailCode] = useState(questCtx.pendingEmailCode ?? null);
  const [sprite, setSprite] = useState<AvatarSprites | null>(null);
  const hud = useHudScale();
  const art = usePreload(PRELOAD);
  const [dialogue, setDialogue] = useState<DialogueSpec | null>(null);
  const [metTim, setMetTim] = useState(false);
  const [guided, setGuided] = useState(initiallyGuided);
  const guidedRef = useRef(guided);
  guidedRef.current = guided;
  const navigate = useNavigate();
  const [log, setLog] = useState(chatLog);
  const appendMessages = (ms: { from: "tim" | "you"; text: string }[]) =>
    setLog((prev) => [...prev, ...ms]);
  const [server, setServer] = useState<LabServerId>("lab-1");
  const serverRef = useRef(server);
  serverRef.current = server;
  const [counts, setCounts] = useState<Record<string, number>>({});
  const spriteCache = useRef(new Map<string, AvatarSprites>());
  const spriteBuilds = useRef(new Map<string, Promise<void>>());
  const applyLatest = useRef<(() => void) | null>(null);
  const acceptedRef = useRef(accepted);
  acceptedRef.current = accepted;
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const percent = questPercent(profile);
  const lastPercent = useRef(percent);
  useEffect(() => {
    if (percent > lastPercent.current) playSfx("coin");
    lastPercent.current = percent;
  }, [percent]);
  const lastLog = useRef(log.length);
  useEffect(() => {
    if (log.length > lastLog.current && log[log.length - 1]?.from === "tim") playSfx("message");
    lastLog.current = log.length;
  }, [log]);

  async function acceptQuest() {
    setDialogue(null);
    try {
      const res = await fetch("/api/alumni-game/quest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ intent: "accept" }),
      });
      const data = (await res.json().catch(() => null)) as {
        messages?: { from: "tim" | "you"; text: string }[];
      } | null;
      if (data?.messages) appendMessages(data.messages);
    } catch {
      // The phone's own fallback greeting covers a failed accept call.
    }
    setAccepted(true);
    setPhoneOpen(true);
  }

  function timDialogue(): DialogueSpec {
    const portrait = ART["npc-tim.png"];
    const portraitFrames = TIM_REACTION;
    const first = playerName || "there";
    if (!questEnabled) {
      return { name: "Tim", portrait, portraitFrames, lines: [`hi ${first}!  good to see you around the lab`] };
    }
    if (!alumni && questPercent(profileRef.current) >= 100) {
      return {
        name: "Tim",
        portrait,
        portraitFrames,
        lines: [`hi ${first}!  your profile is all filled in, so you're good to go!!`, "have fun in the lab!"],
      };
    }
    if (questPercent(profileRef.current) >= 100) {
      return {
        name: "Tim",
        portrait,
        portraitFrames,
        lines: [
          "your profile is all set!  thanks for all your efforts!!",
          "so great to have you back around the lab",
        ],
      };
    }
    if (acceptedRef.current) {
      return {
        name: "Tim",
        portrait,
        portraitFrames,
        lines: ["ready to pick up where we left off?"],
        choices: [
          { label: "open the phone", onPick: () => { setDialogue(null); setPhoneOpen(true); } },
          { label: "later!", onPick: () => setDialogue(null) },
        ],
      };
    }
    if (!alumni) {
      return {
        name: "Tim",
        portrait,
        portraitFrames,
        lines: [
          `hi ${first}!  so glad you made it to the lab!`,
          "your profile has a few blanks.  can you help me fill them in so everyone knows who you are?",
        ],
        choices: [
          { label: "sure, let's do it!", onPick: acceptQuest },
          { label: "maybe later", onPick: () => setDialogue(null) },
        ],
      };
    }
    return {
      name: "Tim",
      portrait,
      portraitFrames,
      lines: [
        `hi ${first}!  I wanted to reach out and welcome you back to DALI!`,
        "thanks for all your efforts over the years!!",
        "tell me how you have been!  and let me know what your hopes and dreams are!",
      ],
      choices: [
        { label: "sure, let's catch up!", onPick: acceptQuest },
        { label: "maybe later", onPick: () => setDialogue(null) },
      ],
    };
  }

  useEffect(() => {
    let cancelled = false;
    buildAvatarSprite(avatar, AVATAR_ASSETS)
      .then((built) => {
        if (!cancelled) setSprite(built);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // Avatar identity is stable for the visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !sprite) return;
    const scene = createLabScene(
      canvas,
      SCENE_ART,
      sprite,
      playerName,
      {
        onHint: setHint,
        onBoards: () => setDirectory(true),
        onPod: setInPod,
        onPodTaken: (pod, occupant) => setDialogue(podTakenDialogue(pod, occupant)),
        onFlavor: showFlavor,
        onNpc: talkTo,
        onSelect: (picked, at) => {
          const target: SocialTarget =
            picked.kind === "npc"
              ? { kind: "npc", id: picked.id, name: NPC_NAMES[picked.id] }
              : picked.kind === "player"
                ? { kind: "player", id: picked.id, name: picked.name }
                : { kind: "self", id: userId, name: playerName };
          setMenu({ target, at });
        },
      },
    );
    sceneRef.current = scene;
    return () => {
      scene.destroy();
      sceneRef.current = null;
    };
    // The scene owns its own loop; it mounts once the sprite is built.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sprite]);

  useEffect(() => {
    sceneRef.current?.setPaused(phoneOpen || dialogue !== null || boardFor !== null || directory);
  }, [phoneOpen, dialogue, boardFor, directory]);

  const closeMenu = useCallback(() => {
    setMenu(null);
    sceneRef.current?.clearHighlight();
  }, []);
  const closeBoard = useCallback(() => {
    setBoardFor(null);
    setDirectory(false);
  }, []);
  const backToDirectory = useCallback(() => setBoardFor(null), []);

  function talkTo(id: NpcId) {
    if (id === "tim") {
      setMetTim(true);
      setDialogue(timDialogue());
    } else {
      setDialogue(lorieDialogue());
    }
  }

  function lorieDialogue(): DialogueSpec {
    const base = { name: "Lorie", portrait: ART["npc-lorie.png"], portraitFrames: LORIE_REACTION };
    if (guidedRef.current) {
      const timWaiting = questEnabled && !acceptedRef.current && questPercent(profileRef.current) < 100;
      return { ...base, lines: lorieLines(alumni, timWaiting) };
    }
    return {
      ...base,
      lines: lorieGuideLines(playerName, alumni),
      choices: [
        { label: "show me how to earn coins", onPick: () => void finishGuide("/alumni/welcome?tab=earn") },
        { label: "got it, thanks!", onPick: () => void finishGuide(null) },
      ],
    };
  }

  async function finishGuide(to: string | null) {
    setDialogue(null);
    setGuided(true);
    const res = await fetch("/api/alumni-game/guide", { method: "POST" }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as { rewarded?: number } | null;
    if (data?.rewarded) {
      playSfx("coin");
      setToast({ text: `+${data.rewarded} coins`, icon: coinArt });
      clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => setToast(null), 3200);
    }
    if (to) navigate(withNext(to, next));
  }

  async function hearGreeting(id: string, name: string) {
    const res = await fetch(`/api/alumni-game/greeting?user=${encodeURIComponent(id)}`).catch(() => null);
    const data = (await res?.json().catch(() => null)) as { greeting?: string | null } | null;
    playSfx("message");
    setDialogue({
      name,
      portrait: portraitOf(id),
      lines: [data?.greeting || DEFAULT_GREETING],
    });
  }

  function broadcast(kind: GestureKey, target?: string) {
    const id = `${userId}:${Date.now().toString(36)}`;
    outgoing.current = { id, kind, ...(target ? { target } : {}), until: Date.now() + EMOTE_BROADCAST_MS };
    lastActivityAt.current = Date.now();
  }

  function act(target: SocialTarget, action: SocialAction) {
    setMenu(null);
    const scene = sceneRef.current;
    if (!scene) return;
    if (action.key === "board") {
      setBoardFor(boardKeyFor(target, userId));
      return;
    }
    if (action.key === "follow") {
      scene.follow(target.id);
      showFlavor(`Following ${target.name}. Move to stop.`);
      return;
    }
    if (action.key === "talk") {
      if (target.kind === "npc") scene.approach({ kind: "npc", id: target.id }, () => talkTo(target.id));
      if (target.kind === "player") scene.approach({ kind: "player", id: target.id }, () => void hearGreeting(target.id, target.name));
      return;
    }
    const g = gesture(action.gesture)!;
    const perform = () => {
      playSfx(g.key === "hug" || g.key === "highfive" ? "coin" : "select");
      if (target.kind === "self") {
        scene.playEmote("me", g.key);
        broadcast(g.key);
      } else if (target.kind === "npc") {
        scene.playEmote("me", g.key, target.id);
        const reply = g.npcReplies[Math.floor(Math.random() * g.npcReplies.length)];
        setTimeout(() => sceneRef.current?.say(target.id, reply), 500);
      } else {
        scene.playEmote("me", g.key, target.id);
        broadcast(g.key, target.id);
      }
    };
    if (g.together && target.kind !== "self") {
      scene.approach(target.kind === "npc" ? { kind: "npc", id: target.id } : { kind: "player", id: target.id }, perform);
    } else perform();
  }

  // Tim carries the quest "?" until the player accepts.
  useEffect(() => {
    sceneRef.current?.setMarker("tim", questEnabled && !accepted && percent < 100);
    sceneRef.current?.setMarker("lorie", !guided);
  }, [accepted, sprite, questEnabled, percent, guided]);

  const lastActivityAt = useRef(0);

  // Presence heartbeat: reports our position, learns everyone else's on this
  // server, and keeps the per-server head counts fresh. One request at a time,
  // every 600 ms while anyone is moving and slower when the room is still.
  useEffect(() => {
    if (!sprite) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastSentAt = 0;
    let lastSent: PresenceSnapshot | null = null;
    let lastRemotes: RemoteSnapshot[] | null = null;
    let latest: PresencePlayer[] = [];

    const applyPlayers = (list: PresencePlayer[]): Set<string> => {
      const players: RemotePlayerState[] = [];
      const liveKeys = new Set<string>();
      for (const p of list) {
        const key = JSON.stringify(p.avatar);
        liveKeys.add(key);
        const sprites = spriteCache.current.get(key) ?? remoteSprites.current.get(p.id);
        if (!spriteCache.current.has(key)) buildSprite(key, p.avatar);
        if (!sprites) continue;
        players.push({ id: p.id, name: p.name, sprites, x: p.x, y: p.y, sitting: p.sitting, pod: p.pod });
        remoteSprites.current.set(p.id, sprites);
      }
      const ids = new Set(list.map((p) => p.id));
      for (const id of remoteSprites.current.keys()) if (!ids.has(id)) remoteSprites.current.delete(id);
      for (const key of spriteCache.current.keys()) if (!liveKeys.has(key)) spriteCache.current.delete(key);
      sceneRef.current?.setRemotePlayers(players);
      return new Set(players.map((p) => p.id));
    };

    const showPlayers = (list: PresencePlayer[]) => {
      const shown = applyPlayers(list);
      const now = Date.now();
      for (const [id, seenAt] of seenEmotes.current) {
        if (now - seenAt > EMOTE_BROADCAST_MS * 2) seenEmotes.current.delete(id);
      }
      for (const p of list) {
        if (!p.emote || !shown.has(p.id) || seenEmotes.current.has(p.emote.id)) continue;
        seenEmotes.current.set(p.emote.id, now);
        const forMe = p.emote.target === userId;
        sceneRef.current?.playEmote(p.id, p.emote.kind, forMe ? "me" : p.emote.target);
        const g = gesture(p.emote.kind);
        if (forMe && g) {
          showToast(receivedLine(g, p.name), g.key);
          playSfx("message");
        }
      }
    };

    const buildSprite = (key: string, config: AvatarConfig) => {
      if (spriteBuilds.current.has(key)) return;
      const build = buildAvatarSprite(config, AVATAR_ASSETS)
        .then((built) => {
          spriteCache.current.set(key, built);
          applyLatest.current?.();
        })
        .catch(() => undefined)
        .finally(() => spriteBuilds.current.delete(key));
      spriteBuilds.current.set(key, build);
    };

    const send = async () => {
      const scene = sceneRef.current;
      if (!scene) return;
      const position = scene.getPosition();
      lastSent = position;
      lastSentAt = Date.now();
      try {
        const res = await fetch("/api/alumni-game/presence", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            server,
            avatar,
            ...position,
            ...(outgoing.current && outgoing.current.until > Date.now()
              ? { emote: { id: outgoing.current.id, kind: outgoing.current.kind, target: outgoing.current.target } }
              : {}),
          }),
        });
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          server?: LabServerId;
          counts?: Record<string, number>;
          players?: PresencePlayer[];
          kickedFrom?: string;
        } | null;
        if (cancelled || !data) return;
        if (data.counts) setCounts(data.counts);
        if (!data.ok || !data.players) return;
        if (data.kickedFrom) {
          sceneRef.current?.leavePod();
          showFlavor(`Someone else needed ${podLabel(data.kickedFrom)}, so you stepped out.`);
        }
        if (data.server && data.server !== server) {
          setServer(data.server);
          return;
        }
        if (remotesChanged(lastRemotes, data.players)) lastActivityAt.current = Date.now();
        lastRemotes = data.players;
        latest = data.players;
        showPlayers(data.players);
      } catch {
        // Offline heartbeat: try again next tick.
      }
    };

    const check = async () => {
      if (cancelled) return;
      const now = Date.now();
      const position = sceneRef.current?.getPosition();
      if (position && !samePosition(lastSent, position)) lastActivityAt.current = now;
      const hidden = typeof document !== "undefined" && document.visibilityState === "hidden";
      if (now - lastSentAt >= heartbeatDelay({ now, lastActivityAt: lastActivityAt.current, hidden })) await send();
      if (!cancelled) timer = setTimeout(check, HEARTBEAT_CHECK_MS);
    };
    applyLatest.current = () => showPlayers(latest);
    lastActivityAt.current = Date.now();
    void check();
    return () => {
      cancelled = true;
      applyLatest.current = null;
      clearTimeout(timer);
    };
    // avatar identity is stable for the visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sprite, server]);

  useEffect(
    () => () => {
      navigator.sendBeacon?.(
        "/api/alumni-game/presence",
        new Blob([JSON.stringify({ intent: "leave" })], { type: "application/json" }),
      );
    },
    [],
  );

  return (
    <div className="ag-lab" style={{ "--ag-hud": hud } as CSSProperties}>
      <GameAudio music="lab" />
      <canvas ref={canvasRef} className="ag-lab-canvas" />
      <LabLoading progress={(art.loaded + (sprite ? 1 : 0)) / (art.total + 1)} />
      <div className="ag-lab-topbar">
        <Link
          to={onboardingExitPath(next)}
          className="ag-lab-exit"
          onClick={(e) => {
            e.preventDefault();
            pixelNavigate("leave", onboardingExitPath(next), e.currentTarget);
          }}
        >
          <img className="ag-back-icon" src={backIcon} alt="" />
          Leave the lab
        </Link>
        <Link to={withNext("/alumni/welcome", next)} className="ag-lab-exit ag-lab-store" aria-label="DALI store">
          {brandTitle("DALI store")}
        </Link>
      </div>
      <div className="ag-lab-bottomleft">
        <div className="ag-server-panel" role="radiogroup" aria-label="Lab server">
          {LAB_SERVERS.map((s) => {
            const count = counts[s.id] ?? 0;
            const status = serverStatus(count);
            return (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={s.id === server}
                data-active={s.id === server || undefined}
                disabled={s.id !== server && status === "full"}
                onClick={() => {
                  if (s.id === server) return;
                  sceneRef.current?.setRemotePlayers([]);
                  setServer(s.id);
                }}
              >
                <i className="ag-server-dot" data-status={status} />
                {s.label}
                <em>
                  {count}/{SERVER_CAPACITY}
                </em>
              </button>
            );
          })}
        </div>
      </div>
      {inPod && !phoneOpen && !dialogue ? (
        <button type="button" className="ag-pod-leave" onClick={() => sceneRef.current?.leavePod()}>
          Leave {podLabel(inPod)}
        </button>
      ) : null}
      <SpotCodeWatcher spot="pixel-fridge" onCode={(code) => (fridgeCodeRef.current = code)} />
      <SpotCodeWatcher
        spot="pixel-lorie-note"
        recheck={boardFor}
        onCode={(code) => {
          if (code) showFlavor(`Lorie left a reply on her board: hunt code ${code}`, undefined, 10_000);
        }}
      />
      {flavor && !phoneOpen && !dialogue ? (
        <div className="ag-lab-hint ag-lab-hint--flavor">{flavor}</div>
      ) : hint && !phoneOpen && !dialogue ? (
        <div className="ag-lab-hint">{hint}</div>
      ) : null}
      {questEnabled && !accepted && !metTim && sprite ? (
        <div className="ag-find-tim" role="status">
          Tim has questions about your {alumni ? "alumni profile" : "profile"}.
        </div>
      ) : null}
      {questEnabled && accepted && percent < 100 ? (
        <button type="button" className="ag-quest-tracker" onClick={() => setPhoneOpen(true)}>
          <span className="ag-quest-tracker-mark">?</span>
          <span className="ag-quest-tracker-label">
            Tim's onboarding quest
            <span className="ag-quest-tracker-progress">
              <span className="ag-quest-tracker-bar">
                <i style={{ width: `${percent}%` }} />
              </span>
              <span className="ag-quest-tracker-percent">{percent}%</span>
            </span>
          </span>
        </button>
      ) : null}
      {menu ? (
        <ActionMenu target={menu.target} at={menu.at} onPick={(a) => act(menu.target, a)} onClose={closeMenu} />
      ) : null}
      {toast ? (
        <div className="ag-social-toast" role="status">
          <img src={toast.icon} alt="" />
          {toast.text}
        </div>
      ) : null}
      {boardFor ? (
        <BoardModal boardKey={boardFor} onClose={closeBoard} onBack={directory ? backToDirectory : undefined} />
      ) : directory ? (
        <BoardDirectory onPick={setBoardFor} onClose={closeBoard} />
      ) : null}
      {dialogue && !phoneOpen ? (
        <DialogueBox
          spec={dialogue}
          onClose={() => {
            setDialogue(null);
            sceneRef.current?.clearHighlight();
          }}
        />
      ) : null}
      {phoneOpen && questEnabled ? (
        <QuestPhone
          userId={userId}
          profile={profile}
          ctx={{ ...questCtx, rolesRound, pendingEmailCode }}
          accepted={accepted}
          messages={log}
          appendMessages={appendMessages}
          onAccepted={() => setAccepted(true)}
          onProfileChange={setProfile}
          onRoundChange={setRolesRound}
          onAwaitingCodeChange={setPendingEmailCode}
          onClose={() => setPhoneOpen(false)}
          worthALook={worthItems}
          exitTo={onboardingExitPath(next)}
          onLeave={(to, from) => pixelNavigate("leave", to, from)}
        />
      ) : null}
    </div>
  );
}
