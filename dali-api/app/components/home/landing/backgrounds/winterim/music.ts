import { nextTrack, TRACKS } from './tracks'

const VOLUME = 0.4
const FADE_MS = 600

export type PlayerState = { track: number; playing: boolean; progress: number; elapsed: number; duration: number }

export type RecordPlayerSound = {
  play(): void
  pause(): void
  next(): void
  seek(fraction: number): void
  skip(seconds: number): void
  destroy(): void
}

/**
 * Plays the records in order and round again, fading in and out so starting and stopping never
 * clicks. Nothing is downloaded until the first play.
 */
export function createRecordPlayerSound(onChange: (state: PlayerState) => void): RecordPlayerSound {
  const audio = new Audio()
  audio.preload = 'none'
  audio.volume = 0
  let track = 0
  let playing = false
  let fade: ReturnType<typeof setInterval> | null = null
  let pendingSeek: number | null = null

  const length = () => (Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0)

  const report = () => {
    const duration = length()
    const elapsed = audio.currentTime
    onChange({ track, playing, progress: duration ? elapsed / duration : 0, elapsed, duration })
  }

  const seekTo = (fraction: number) => {
    const f = Math.min(1, Math.max(0, fraction))
    if (!length()) {
      pendingSeek = f
      return
    }
    audio.currentTime = Math.min(length() - 0.25, f * length())
    report()
  }

  const fadeTo = (target: number, done?: () => void) => {
    if (fade) clearInterval(fade)
    const from = audio.volume
    const start = Date.now()
    fade = setInterval(() => {
      const t = Math.min(1, (Date.now() - start) / FADE_MS)
      audio.volume = from + (target - from) * t
      if (t < 1) return
      if (fade) clearInterval(fade)
      fade = null
      done?.()
    }, 30)
  }

  const load = (index: number) => {
    track = index
    pendingSeek = null
    audio.src = TRACKS[track].src
  }

  const start = () => {
    if (!audio.src) load(track)
    playing = true
    void audio.play().catch(() => {
      playing = false
      report()
    })
    fadeTo(VOLUME)
    report()
  }

  audio.addEventListener('ended', () => {
    load(nextTrack(track))
    if (playing) start()
    else report()
  })
  audio.addEventListener('timeupdate', report)
  audio.addEventListener('loadedmetadata', () => {
    if (pendingSeek !== null) {
      const f = pendingSeek
      pendingSeek = null
      seekTo(f)
    } else report()
  })

  return {
    play: start,
    pause() {
      if (!playing) return
      playing = false
      report()
      fadeTo(0, () => audio.pause())
    },
    next() {
      load(nextTrack(track))
      if (playing) start()
      else report()
    },
    seek(fraction) {
      if (!audio.src) load(track)
      seekTo(fraction)
    },
    skip(seconds) {
      if (length()) seekTo((audio.currentTime + seconds) / length())
    },
    destroy() {
      if (fade) clearInterval(fade)
      playing = false
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
    },
  }
}
