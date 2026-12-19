export type SfxName = "click" | "select" | "coin" | "equip" | "save" | "blip" | "message" | "error";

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

const STEP_SEC = 60 / LAB_TEMPO / 2;
const LOOKAHEAD_SEC = 0.25;
const SCHEDULE_MS = 60;
const STORAGE_KEY = "dali-lab-audio";

export type AudioSettings = { sfx: boolean; music: boolean };

export function midiToFreq(note: number): number {
  return 440 * 2 ** ((note - 69) / 12);
}

export function labStep(step: number): { lead: number; bass: number | null; hat: boolean } {
  const bar = Math.floor(step / 8) % LAB_MELODY.length;
  const beat = step % 8;
  const root = LAB_BASS_ROOTS[bar];
  return {
    lead: LAB_MELODY[bar][beat],
    bass: beat % 2 === 0 ? root + (beat % 4 === 2 ? 12 : 0) : null,
    hat: beat % 2 === 1,
  };
}

let ctx: AudioContext | null = null;
let settings: AudioSettings | null = null;
const listeners = new Set<() => void>();
let music: { timer: ReturnType<typeof setInterval>; gain: GainNode } | null = null;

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
  if (!settings.music) stopMusic();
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

function hat(ac: AudioContext, out: AudioNode, at: number) {
  const len = Math.floor(ac.sampleRate * 0.03);
  const buffer = ac.createBuffer(1, len, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ac.createBufferSource();
  const env = ac.createGain();
  src.buffer = buffer;
  env.gain.setValueAtTime(0.025, at);
  src.connect(env);
  env.connect(out);
  src.start(at);
}

export function startMusic() {
  if (music || !getAudioSettings().music) return;
  const ac = context();
  if (!ac) return;
  if (ac.state === "suspended") void ac.resume();
  const gain = ac.createGain();
  gain.gain.setValueAtTime(0.6, ac.currentTime);
  gain.connect(ac.destination);
  let step = 0;
  let nextAt = ac.currentTime + 0.05;
  const schedule = () => {
    while (nextAt < ac.currentTime + LOOKAHEAD_SEC) {
      const s = labStep(step);
      if (s.lead) tone(ac, gain, { freq: midiToFreq(s.lead), dur: STEP_SEC * 0.9, type: "square", gain: 0.035 }, nextAt);
      if (s.bass) tone(ac, gain, { freq: midiToFreq(s.bass), dur: STEP_SEC * 1.8, type: "triangle", gain: 0.12 }, nextAt);
      if (s.hat) hat(ac, gain, nextAt);
      step += 1;
      nextAt += STEP_SEC;
    }
  };
  schedule();
  music = { timer: setInterval(schedule, SCHEDULE_MS), gain };
}

export function stopMusic() {
  if (!music) return;
  clearInterval(music.timer);
  music.gain.disconnect();
  music = null;
}

export function isMusicPlaying(): boolean {
  return music !== null;
}

export function resetAudioForTests() {
  stopMusic();
  ctx = null;
  settings = null;
  listeners.clear();
}
