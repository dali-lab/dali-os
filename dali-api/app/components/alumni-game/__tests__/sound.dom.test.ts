// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LAB_BASS_ROOTS,
  LAB_MELODY,
  SFX,
  getAudioSettings,
  isMusicPlaying,
  labStep,
  midiToFreq,
  playSfx,
  resetAudioForTests,
  setAudioSettings,
  startMusic,
  stopMusic,
  subscribeAudioSettings,
} from "../sound";

const param = () => ({ setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() });
let oscillators: { type: string; frequency: ReturnType<typeof param>; start: ReturnType<typeof vi.fn> }[];
let noise: number;
let resumed: number;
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
  createOscillator() {
    const osc = { type: "", frequency: param(), connect: vi.fn(), start: vi.fn(), stop: vi.fn() };
    oscillators.push(osc);
    return osc;
  }
  createGain() {
    return { gain: param(), connect: vi.fn(), disconnect: vi.fn() };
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
  resumed = 0;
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
