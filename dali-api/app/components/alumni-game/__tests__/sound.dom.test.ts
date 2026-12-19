// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LAB_BASS_ROOTS,
  LAB_MELODY,
  SFX,
  HOME_BASS_ROOTS,
  HOME_CHORDS,
  HOME_MELODY,
  HOME_TEMPO,
  STORE_BASS_ROOTS,
  STORE_CHORDS,
  STORE_MELODY,
  STORE_TEMPO,
  buildupStep,
  disposeAudio,
  getAudioSettings,
  homeStep,
  isBuildupPlaying,
  isMusicPlaying,
  labStep,
  midiToFreq,
  playSfx,
  resetAudioForTests,
  setAudioSettings,
  startBuildup,
  startMusic,
  stopBuildup,
  stopMusic,
  storeStep,
  subscribeAudioSettings,
} from "../sound";

const param = () => ({ setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() });
let oscillators: { type: string; frequency: ReturnType<typeof param>; start: ReturnType<typeof vi.fn> }[];
let noise: number;
let gains: { gain: ReturnType<typeof param>; disconnect: ReturnType<typeof vi.fn> }[];
let resumed: number;
let closed: number;
let state: AudioContextState;
let now: number;

class FakeAudioContext {
  get currentTime() {
    return now;
  }
  sampleRate = 8000;
  destination = {};
  get state() {
    return state;
  }
  resume() {
    resumed += 1;
    return Promise.resolve();
  }
  close() {
    closed += 1;
    return Promise.resolve();
  }
  createOscillator() {
    const osc = { type: "", frequency: param(), connect: vi.fn(), start: vi.fn(), stop: vi.fn() };
    oscillators.push(osc);
    return osc;
  }
  createGain() {
    const g = { gain: param(), connect: vi.fn(), disconnect: vi.fn() };
    gains.push(g);
    return g;
  }
  createBuffer(_c: number, len: number) {
    return { getChannelData: () => new Float32Array(len) };
  }
  createBufferSource() {
    noise += 1;
    return { buffer: null, connect: vi.fn(), start: vi.fn() };
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  oscillators = [];
  noise = 0;
  gains = [];
  resumed = 0;
  closed = 0;
  state = "running";
  now = 0;
  window.localStorage.clear();
  resetAudioForTests();
  vi.stubGlobal("AudioContext", FakeAudioContext);
});

afterEach(() => {
  resetAudioForTests();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("sound effects", () => {
  it("plays every tone of an effect, one after another", () => {
    playSfx("save");
    expect(oscillators).toHaveLength(SFX.save.length);
    const starts = oscillators.map((o) => o.start.mock.calls[0][0] as number);
    expect(starts).toEqual([...starts].sort((a, b) => a - b));
    expect(new Set(starts).size).toBe(starts.length);
  });

  it("slides the pitch for effects that bend", () => {
    playSfx("error");
    expect(oscillators[0].frequency.linearRampToValueAtTime).toHaveBeenCalledWith(140, expect.any(Number));
  });

  it("stays silent when sound effects are off", () => {
    setAudioSettings({ sfx: false });
    playSfx("click");
    expect(oscillators).toHaveLength(0);
  });

  it("wakes a context the browser suspended", () => {
    state = "suspended";
    playSfx("click");
    expect(resumed).toBe(1);
  });

  it("does nothing in a browser without Web Audio", () => {
    vi.stubGlobal("AudioContext", undefined);
    expect(() => playSfx("coin")).not.toThrow();
  });
});

describe("settings", () => {
  it("turns everything on by default and remembers changes between visits", () => {
    expect(getAudioSettings()).toEqual({ sfx: true, music: true });
    setAudioSettings({ music: false });
    resetAudioForTests();
    expect(getAudioSettings()).toEqual({ sfx: true, music: false });
  });

  it("falls back to the defaults when the saved value is unreadable", () => {
    window.localStorage.setItem("dali-lab-audio", "{nope");
    expect(getAudioSettings()).toEqual({ sfx: true, music: true });
  });

  it("tells subscribers about changes until they unsubscribe", () => {
    const listener = vi.fn();
    const off = subscribeAudioSettings(listener);
    setAudioSettings({ sfx: false });
    off();
    setAudioSettings({ sfx: true });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("lab music", () => {
  it("loops an 8-bar tune of eighth notes", () => {
    expect(LAB_MELODY).toHaveLength(8);
    expect(LAB_MELODY.every((bar) => bar.length === 8)).toBe(true);
    expect(labStep(64)).toEqual(labStep(0));
  });

  it("plays the bar's root on the beat, an octave up on the backbeat, and a hat off the beat", () => {
    expect(labStep(0)).toMatchObject({ bass: LAB_BASS_ROOTS[0], hat: false });
    expect(labStep(1)).toMatchObject({ bass: null, hat: true });
    expect(labStep(2)).toMatchObject({ bass: LAB_BASS_ROOTS[0] + 12 });
    expect(labStep(8).bass).toBe(LAB_BASS_ROOTS[1]);
  });

  it("tunes A4 to 440 Hz", () => {
    expect(midiToFreq(69)).toBe(440);
    expect(midiToFreq(81)).toBe(880);
  });

  it("schedules notes ahead and stops cleanly", () => {
    startMusic();
    expect(isMusicPlaying()).toBe(true);
    const first = oscillators.length;
    expect(first).toBeGreaterThan(0);
    now = 2;
    vi.advanceTimersByTime(60);
    expect(oscillators.length).toBeGreaterThan(first);
    expect(noise).toBeGreaterThan(0);
    stopMusic();
    const scheduled = oscillators.length;
    vi.advanceTimersByTime(1000);
    expect(oscillators).toHaveLength(scheduled);
    expect(isMusicPlaying()).toBe(false);
  });

  it("starts only once and not at all when music is off", () => {
    startMusic();
    const first = oscillators.length;
    startMusic();
    expect(oscillators).toHaveLength(first);
    stopMusic();
    setAudioSettings({ music: false });
    startMusic();
    expect(isMusicPlaying()).toBe(false);
  });

  it("stops the music when it's turned off", () => {
    startMusic();
    setAudioSettings({ music: false });
    expect(isMusicPlaying()).toBe(false);
  });
});

describe("store music", () => {
  it("loops an 8-bar lounge tune with a four-note chord per bar", () => {
    expect(STORE_MELODY).toHaveLength(8);
    expect(STORE_MELODY.every((bar) => bar.length === 8)).toBe(true);
    expect(STORE_CHORDS.every((chord) => chord.length === 4)).toBe(true);
    expect(storeStep(64)).toEqual(storeStep(0));
  });

  it("plays a bossa bass and stabs the chord off the beat", () => {
    const bar = [0, 1, 2, 3, 4, 5, 6, 7].map(storeStep);
    const root = STORE_BASS_ROOTS[0];
    expect(bar.map((s) => s.bass)).toEqual([root, null, null, root + 7, root + 12, null, root + 7, null]);
    expect(bar.map((s) => s.chord !== null)).toEqual([false, false, true, false, false, true, false, false]);
    expect(storeStep(8 + 2).chord).toEqual(STORE_CHORDS[1]);
  });

  it("switches tracks without doubling up", () => {
    startMusic("lab");
    startMusic("store");
    expect(isMusicPlaying("store")).toBe(true);
    expect(isMusicPlaying("lab")).toBe(false);
    const before = oscillators.length;
    startMusic("store");
    expect(oscillators).toHaveLength(before);
    expect(gains[0].disconnect).toHaveBeenCalled();
  });

  it("plays chords on the store track", () => {
    startMusic("store");
    now = 1;
    vi.advanceTimersByTime(60);
    const freqs = oscillators.map((o) => o.frequency.setValueAtTime.mock.calls[0][0] as number);
    for (const note of STORE_CHORDS[0]) expect(freqs).toContainEqual(midiToFreq(note));
  });
});

describe("home music", () => {
  it("loops an 8-bar tune, slower than the store", () => {
    expect(HOME_MELODY).toHaveLength(8);
    expect(HOME_MELODY.every((bar) => bar.length === 8)).toBe(true);
    expect(homeStep(64)).toEqual(homeStep(0));
    expect(HOME_TEMPO).toBeLessThan(STORE_TEMPO);
  });

  it("breaks each bar's chord into one note per step, with bass on beats one and three and no hat", () => {
    const bar = [0, 1, 2, 3, 4, 5, 6, 7].map(homeStep);
    expect(bar.every((s) => s.chord?.length === 1 && HOME_CHORDS[0].includes(s.chord[0]))).toBe(true);
    expect(new Set(bar.map((s) => s.chord![0])).size).toBe(4);
    expect(bar.map((s) => s.bass)).toEqual([HOME_BASS_ROOTS[0], null, null, null, HOME_BASS_ROOTS[0] + 7, null, null, null]);
    expect(bar.some((s) => s.hat)).toBe(false);
  });

  it("plays without a hat", () => {
    startMusic("home");
    now = 2;
    vi.advanceTimersByTime(60);
    expect(isMusicPlaying("home")).toBe(true);
    expect(oscillators.length).toBeGreaterThan(0);
    expect(noise).toBe(0);
  });
});

describe("lucky draw build-up", () => {
  it("plays a fanfare for every rank, longer for rarer ones", () => {
    const length = (name: "winS" | "winA" | "winB") => SFX[name].reduce((sum, t) => sum + t.dur, 0);
    expect(length("winS")).toBeGreaterThan(length("winA"));
    expect(length("winA")).toBeGreaterThan(length("winB"));
  });

  it("speeds up, climbs and gets louder, then levels off", () => {
    expect(buildupStep(10).gap).toBeLessThan(buildupStep(0).gap);
    expect(buildupStep(8).note).toBeGreaterThan(buildupStep(0).note);
    expect(buildupStep(20).level).toBeGreaterThan(buildupStep(0).level);
    expect(buildupStep(500)).toEqual({ note: buildupStep(48).note, gap: 0.06, level: 1 });
  });

  it("keeps playing until it's stopped", () => {
    startBuildup();
    expect(isBuildupPlaying()).toBe(true);
    const first = oscillators.length;
    now = 3;
    vi.advanceTimersByTime(60);
    expect(oscillators.length).toBeGreaterThan(first);
    expect(noise).toBeGreaterThan(0);
    stopBuildup();
    const scheduled = oscillators.length;
    vi.advanceTimersByTime(1000);
    expect(oscillators).toHaveLength(scheduled);
    expect(isBuildupPlaying()).toBe(false);
  });

  it("turns the lab music down while it plays and back up after", () => {
    startMusic();
    const lab = gains[0].gain.setValueAtTime;
    startBuildup();
    expect(lab).toHaveBeenLastCalledWith(0.15, expect.any(Number));
    stopBuildup();
    expect(lab).toHaveBeenLastCalledWith(0.6, expect.any(Number));
  });

  it("stays silent when music is off, and stops when music is turned off", () => {
    setAudioSettings({ music: false });
    startBuildup();
    expect(isBuildupPlaying()).toBe(false);
    setAudioSettings({ music: true });
    startBuildup();
    setAudioSettings({ music: false });
    expect(isBuildupPlaying()).toBe(false);
  });
});

describe("disposing", () => {
  it("stops the music and the build-up and closes the context", () => {
    startMusic("store");
    startBuildup();
    disposeAudio();
    expect(isMusicPlaying()).toBe(false);
    expect(isBuildupPlaying()).toBe(false);
    expect(closed).toBe(1);
    const scheduled = oscillators.length;
    now = 5;
    vi.advanceTimersByTime(1000);
    expect(oscillators).toHaveLength(scheduled);
  });

  it("starts fresh on a new context afterwards", () => {
    startMusic("store");
    disposeAudio();
    startMusic("home");
    expect(isMusicPlaying("home")).toBe(true);
    expect(closed).toBe(1);
  });
});
