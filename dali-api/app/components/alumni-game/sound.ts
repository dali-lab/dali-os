export type SfxName = "click" | "select" | "coin" | "equip" | "save" | "blip" | "message" | "error" | "winS" | "winA" | "winB";

type Tone = { freq: number; to?: number; dur: number; type: OscillatorType; gain: number };

export const SFX: Record<SfxName, Tone[]> = {
  click: [{ freq: 880, to: 620, dur: 0.045, type: "square", gain: 0.05 }],
  select: [
    { freq: 660, dur: 0.04, type: "square", gain: 0.05 },
    { freq: 990, dur: 0.06, type: "square", gain: 0.05 },
  ],
  coin: [
    { freq: 988, dur: 0.07, type: "square", gain: 0.06 },
    { freq: 1319, dur: 0.2, type: "square", gain: 0.06 },
  ],
  equip: [
    { freq: 523, dur: 0.05, type: "triangle", gain: 0.14 },
    { freq: 659, dur: 0.05, type: "triangle", gain: 0.14 },
    { freq: 784, dur: 0.1, type: "triangle", gain: 0.14 },
  ],
  save: [
    { freq: 523, dur: 0.07, type: "square", gain: 0.05 },
    { freq: 659, dur: 0.07, type: "square", gain: 0.05 },
    { freq: 784, dur: 0.07, type: "square", gain: 0.05 },
    { freq: 1047, dur: 0.22, type: "square", gain: 0.05 },
  ],
  blip: [{ freq: 1180, dur: 0.03, type: "square", gain: 0.03 }],
  message: [
    { freq: 880, dur: 0.06, type: "triangle", gain: 0.14 },
    { freq: 1175, dur: 0.12, type: "triangle", gain: 0.14 },
  ],
  error: [{ freq: 220, to: 140, dur: 0.2, type: "square", gain: 0.05 }],
  winB: [
    { freq: 784, dur: 0.07, type: "square", gain: 0.06 },
    { freq: 1047, dur: 0.22, type: "square", gain: 0.06 },
  ],
  winA: [
    { freq: 659, dur: 0.07, type: "square", gain: 0.06 },
    { freq: 784, dur: 0.07, type: "square", gain: 0.06 },
    { freq: 988, dur: 0.07, type: "square", gain: 0.06 },
    { freq: 1319, dur: 0.32, type: "square", gain: 0.06 },
  ],
  winS: [
    { freq: 523, dur: 0.08, type: "square", gain: 0.06 },
    { freq: 659, dur: 0.08, type: "square", gain: 0.06 },
    { freq: 784, dur: 0.08, type: "square", gain: 0.06 },
    { freq: 1047, dur: 0.16, type: "square", gain: 0.06 },
    { freq: 784, dur: 0.08, type: "square", gain: 0.06 },
    { freq: 1047, dur: 0.08, type: "square", gain: 0.06 },
    { freq: 1568, dur: 0.5, type: "square", gain: 0.07 },
  ],
};

// Eighth notes as MIDI numbers, one row per bar; 0 is a rest.
export const LAB_MELODY: number[][] = [
  [76, 0, 79, 0, 84, 0, 79, 76],
  [81, 0, 76, 0, 72, 0, 76, 0],
  [77, 0, 81, 0, 84, 0, 81, 79],
  [79, 0, 74, 0, 71, 0, 74, 0],
  [76, 79, 84, 0, 83, 0, 79, 0],
  [81, 0, 84, 0, 88, 0, 84, 0],
  [86, 0, 84, 0, 81, 0, 77, 0],
  [79, 0, 0, 83, 0, 86, 0, 0],
];
export const LAB_BASS_ROOTS = [48, 45, 41, 43, 48, 45, 41, 43];
export const LAB_TEMPO = 100;

// Department store lounge: Cmaj7 Am7 Dm7 G7 / Fmaj7 Em7 Dm7 G7, bossa bass, offbeat chord stabs.
export const STORE_MELODY: number[][] = [
  [76, 0, 79, 83, 0, 81, 79, 0],
  [76, 0, 72, 0, 74, 76, 0, 0],
  [77, 0, 81, 84, 0, 83, 81, 0],
  [79, 0, 77, 74, 0, 71, 74, 0],
  [81, 0, 84, 88, 0, 86, 84, 0],
  [83, 0, 79, 0, 76, 79, 0, 0],
  [77, 81, 84, 0, 83, 81, 77, 0],
  [79, 0, 74, 0, 71, 0, 0, 0],
];
export const STORE_BASS_ROOTS = [48, 45, 50, 43, 41, 40, 50, 43];
export const STORE_CHORDS: number[][] = [
  [60, 64, 67, 71],
  [57, 60, 64, 67],
  [60, 62, 65, 69],
  [59, 62, 65, 67],
  [57, 60, 64, 65],
  [59, 62, 64, 67],
  [60, 62, 65, 69],
  [59, 62, 65, 67],
];
export const STORE_TEMPO = 116;

// Cozy home: slow F major, held melody over a soft broken chord. F Am Bb C / F Dm Gm C7.
export const HOME_MELODY: number[][] = [
  [72, 0, 0, 69, 72, 0, 76, 0],
  [76, 0, 74, 0, 72, 0, 0, 0],
  [74, 0, 0, 70, 74, 0, 77, 0],
  [76, 0, 72, 0, 0, 0, 0, 0],
  [72, 0, 0, 69, 72, 0, 79, 0],
  [77, 0, 76, 0, 74, 0, 72, 0],
  [70, 0, 74, 0, 72, 0, 70, 0],
  [69, 0, 0, 0, 67, 0, 0, 0],
];
export const HOME_BASS_ROOTS = [41, 45, 46, 48, 41, 38, 43, 48];
export const HOME_CHORDS: number[][] = [
  [53, 57, 60, 64],
  [57, 60, 64, 67],
  [58, 62, 65, 69],
  [55, 60, 64, 67],
  [53, 57, 60, 64],
  [57, 62, 65, 69],
  [55, 58, 62, 65],
  [55, 58, 60, 64],
];
export const HOME_TEMPO = 84;
const HOME_ARP = [0, 1, 2, 3, 2, 3, 1, 2];

export type MusicStep = { lead: number; bass: number | null; chord: number[] | null; hat: boolean };
export type TrackName = "lab" | "store" | "home";
type Voice = { type: OscillatorType; gain: number };
type Track = { tempo: number; step: (n: number) => MusicStep; lead: Voice; hold: number; chord: Voice; hat: number };

const BUILDUP_ARP = [0, 4, 7, 12];
const BUILDUP_ROOT = 60;

// Faster, higher and louder each step, until it levels off a few seconds in.
export function buildupStep(step: number): { note: number; gap: number; level: number } {
  return {
    note: BUILDUP_ROOT + BUILDUP_ARP[step % BUILDUP_ARP.length] + 2 * Math.min(Math.floor(step / 8), 6),
    gap: Math.max(0.06, 0.16 * 0.97 ** step),
    level: Math.min(1, 0.35 + step / 40),
  };
}

const LOOKAHEAD_SEC = 0.25;
const SCHEDULE_MS = 60;
const STORAGE_KEY = "dali-lab-audio";

export type AudioSettings = { sfx: boolean; music: boolean };

export function midiToFreq(note: number): number {
  return 440 * 2 ** ((note - 69) / 12);
}

export function labStep(step: number): MusicStep {
  const bar = Math.floor(step / 8) % LAB_MELODY.length;
  const beat = step % 8;
  const root = LAB_BASS_ROOTS[bar];
  return {
    lead: LAB_MELODY[bar][beat],
    bass: beat % 2 === 0 ? root + (beat % 4 === 2 ? 12 : 0) : null,
    chord: null,
    hat: beat % 2 === 1,
  };
}

const BOSSA_BASS: Record<number, number> = { 0: 0, 3: 7, 4: 12, 6: 7 };

export function storeStep(step: number): MusicStep {
  const bar = Math.floor(step / 8) % STORE_MELODY.length;
  const beat = step % 8;
  const bass = BOSSA_BASS[beat];
  return {
    lead: STORE_MELODY[bar][beat],
    bass: bass === undefined ? null : STORE_BASS_ROOTS[bar] + bass,
    chord: beat === 2 || beat === 5 ? STORE_CHORDS[bar] : null,
    hat: true,
  };
}

export function homeStep(step: number): MusicStep {
  const bar = Math.floor(step / 8) % HOME_MELODY.length;
  const beat = step % 8;
  const root = HOME_BASS_ROOTS[bar];
  return {
    lead: HOME_MELODY[bar][beat],
    bass: beat === 0 ? root : beat === 4 ? root + 7 : null,
    chord: [HOME_CHORDS[bar][HOME_ARP[beat]]],
    hat: false,
  };
}

const STAB: Voice = { type: "square", gain: 0.012 };

const TRACKS: Record<TrackName, Track> = {
  lab: { tempo: LAB_TEMPO, step: labStep, lead: { type: "square", gain: 0.035 }, hold: 0.9, chord: STAB, hat: 0.025 },
  store: { tempo: STORE_TEMPO, step: storeStep, lead: { type: "triangle", gain: 0.1 }, hold: 0.9, chord: STAB, hat: 0.012 },
  home: { tempo: HOME_TEMPO, step: homeStep, lead: { type: "triangle", gain: 0.09 }, hold: 1.8, chord: { type: "triangle", gain: 0.035 }, hat: 0 },
};

let ctx: AudioContext | null = null;
let settings: AudioSettings | null = null;
const listeners = new Set<() => void>();
let music: { timer: ReturnType<typeof setInterval>; gain: GainNode; track: TrackName } | null = null;
let buildup: { timer: ReturnType<typeof setInterval>; gain: GainNode } | null = null;
const MUSIC_LEVEL = 0.6;
const DUCKED_LEVEL = 0.15;

function context(): AudioContext | null {
  if (ctx) return ctx;
  const Ctor =
    typeof window === "undefined"
      ? undefined
      : (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
  if (!Ctor) return null;
  ctx = new Ctor();
  return ctx;
}

export function getAudioSettings(): AudioSettings {
  if (settings) return settings;
  settings = { sfx: true, music: true };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AudioSettings>;
      settings = { sfx: parsed.sfx !== false, music: parsed.music !== false };
    }
  } catch {
    // Unreadable storage keeps the defaults.
  }
  return settings;
}

export function setAudioSettings(next: Partial<AudioSettings>) {
  settings = { ...getAudioSettings(), ...next };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Private mode can refuse writes; the setting still holds for this visit.
  }
  if (!settings.music) {
    stopMusic();
    stopBuildup();
  }
  for (const l of listeners) l();
}

export function subscribeAudioSettings(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function tone(ac: AudioContext, out: AudioNode, t: Tone, at: number) {
  const osc = ac.createOscillator();
  const env = ac.createGain();
  osc.type = t.type;
  osc.frequency.setValueAtTime(t.freq, at);
  if (t.to) osc.frequency.linearRampToValueAtTime(t.to, at + t.dur);
  env.gain.setValueAtTime(t.gain, at);
  env.gain.linearRampToValueAtTime(0.0001, at + t.dur);
  osc.connect(env);
  env.connect(out);
  osc.start(at);
  osc.stop(at + t.dur + 0.01);
}

export function playSfx(name: SfxName) {
  if (!getAudioSettings().sfx) return;
  const ac = context();
  if (!ac) return;
  if (ac.state === "suspended") void ac.resume();
  let at = ac.currentTime;
  for (const t of SFX[name]) {
    tone(ac, ac.destination, t, at);
    at += t.dur;
  }
}

function hat(ac: AudioContext, out: AudioNode, at: number, level = 0.025) {
  const len = Math.floor(ac.sampleRate * 0.03);
  const buffer = ac.createBuffer(1, len, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ac.createBufferSource();
  const env = ac.createGain();
  src.buffer = buffer;
  env.gain.setValueAtTime(level, at);
  src.connect(env);
  env.connect(out);
  src.start(at);
}

export function startMusic(name: TrackName = "lab") {
  if (music?.track === name || !getAudioSettings().music) return;
  stopMusic();
  const ac = context();
  if (!ac) return;
  if (ac.state === "suspended") void ac.resume();
  const gain = ac.createGain();
  gain.gain.setValueAtTime(buildup ? DUCKED_LEVEL : MUSIC_LEVEL, ac.currentTime);
  gain.connect(ac.destination);
  const track = TRACKS[name];
  const stepSec = 60 / track.tempo / 2;
  let step = 0;
  let nextAt = ac.currentTime + 0.05;
  const schedule = () => {
    while (nextAt < ac.currentTime + LOOKAHEAD_SEC) {
      const s = track.step(step);
      if (s.lead) tone(ac, gain, { freq: midiToFreq(s.lead), dur: stepSec * track.hold, ...track.lead }, nextAt);
      if (s.bass) tone(ac, gain, { freq: midiToFreq(s.bass), dur: stepSec * 1.8, type: "triangle", gain: 0.12 }, nextAt);
      for (const note of s.chord ?? []) tone(ac, gain, { freq: midiToFreq(note), dur: stepSec * 0.6, ...track.chord }, nextAt);
      if (s.hat) hat(ac, gain, nextAt, track.hat);
      step += 1;
      nextAt += stepSec;
    }
  };
  schedule();
  music = { timer: setInterval(schedule, SCHEDULE_MS), gain, track: name };
}

export function stopMusic() {
  if (!music) return;
  clearInterval(music.timer);
  music.gain.disconnect();
  music = null;
}

export function startBuildup() {
  if (buildup || !getAudioSettings().music) return;
  const ac = context();
  if (!ac) return;
  if (ac.state === "suspended") void ac.resume();
  music?.gain.gain.setValueAtTime(DUCKED_LEVEL, ac.currentTime);
  const gain = ac.createGain();
  gain.gain.setValueAtTime(1, ac.currentTime);
  gain.connect(ac.destination);
  let step = 0;
  let nextAt = ac.currentTime + 0.02;
  const schedule = () => {
    while (nextAt < ac.currentTime + LOOKAHEAD_SEC) {
      const s = buildupStep(step);
      tone(ac, gain, { freq: midiToFreq(s.note), dur: s.gap * 0.8, type: "square", gain: 0.04 * s.level }, nextAt);
      if (step % 4 === 0) tone(ac, gain, { freq: midiToFreq(s.note - 24), dur: s.gap * 3.5, type: "triangle", gain: 0.12 * s.level }, nextAt);
      hat(ac, gain, nextAt, 0.04 * s.level);
      step += 1;
      nextAt += s.gap;
    }
  };
  schedule();
  buildup = { timer: setInterval(schedule, SCHEDULE_MS), gain };
}

export function stopBuildup() {
  if (!buildup) return;
  clearInterval(buildup.timer);
  buildup.gain.disconnect();
  buildup = null;
  if (music && ctx) music.gain.gain.setValueAtTime(MUSIC_LEVEL, ctx.currentTime);
}

export function isBuildupPlaying(): boolean {
  return buildup !== null;
}

export function isMusicPlaying(name?: TrackName): boolean {
  return music !== null && (name === undefined || music.track === name);
}

// Silences everything and lets the browser free the audio context.
export function disposeAudio() {
  stopBuildup();
  stopMusic();
  void ctx?.close?.();
  ctx = null;
}

// A hot reload brings in a fresh copy of this module; the old one's timers would keep playing beside it.
import.meta.hot?.dispose(disposeAudio);

export function resetAudioForTests() {
  stopBuildup();
  stopMusic();
  ctx = null;
  settings = null;
  listeners.clear();
}
