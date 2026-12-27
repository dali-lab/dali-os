// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderDom } from '~/test-utils/render'
import { TRACKS } from '../tracks'
import WinterimBackground from '../WinterimBackground'

function stubBrowser({ reducedMotion }: { reducedMotion: boolean }) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: reducedMotion && query.includes('reduce'), media: query }))
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  vi.stubGlobal('requestAnimationFrame', () => 1)
  vi.stubGlobal('cancelAnimationFrame', () => {})
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
}

function stubAudio() {
  const calls = { play: 0, pause: 0 }
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async () => {
    calls.play += 1
  })
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {
    calls.pause += 1
  })
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
  return calls
}

function litCount(container: HTMLElement) {
  return container.querySelectorAll('.wi-baker-window[data-lit]').length
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('WinterimBackground', () => {
  it('offers the globe as a button to shake', () => {
    stubBrowser({ reducedMotion: false })
    const { container } = renderDom(<WinterimBackground />)
    expect(container.querySelector('button[aria-label="Shake the snow globe"]')).not.toBeNull()
  })

  it('shows an afternoon out the window while it is light in Hanover', () => {
    vi.setSystemTime(new Date('2026-11-28T17:00:00Z'))
    stubBrowser({ reducedMotion: false })
    const { container } = renderDom(<WinterimBackground />)
    expect(container.querySelector('.landing-winterim')?.hasAttribute('data-daylight')).toBe(true)
  })

  it('shows night out the window after dark in Hanover', () => {
    vi.setSystemTime(new Date('2026-11-29T01:00:00Z'))
    stubBrowser({ reducedMotion: false })
    const { container } = renderDom(<WinterimBackground />)
    expect(container.querySelector('.landing-winterim')?.hasAttribute('data-daylight')).toBe(false)
  })

  it('turns to night when Hanover gets dark while the page is open', () => {
    vi.setSystemTime(new Date('2026-11-28T21:15:00Z'))
    stubBrowser({ reducedMotion: false })
    const { container } = renderDom(<WinterimBackground />)
    const root = container.querySelector('.landing-winterim')!
    expect(root.hasAttribute('data-daylight')).toBe(true)
    act(() => vi.advanceTimersByTime(60 * 60_000))
    expect(root.hasAttribute('data-daylight')).toBe(false)
  })

  it('sets Baker clock to Hanover time', () => {
    vi.setSystemTime(new Date('2026-11-28T20:30:00Z'))
    stubBrowser({ reducedMotion: false })
    const { container } = renderDom(<WinterimBackground />)
    const hands = container.querySelectorAll('line[transform^="rotate"]')
    expect([...hands].map((hand) => hand.getAttribute('transform'))).toEqual(['rotate(105)', 'rotate(180)'])
  })

  it('switches one window at a time, now and then', () => {
    stubBrowser({ reducedMotion: false })
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    const { container } = renderDom(<WinterimBackground />)
    const before = [...container.querySelectorAll('.wi-baker-window')].map((w) => w.hasAttribute('data-lit'))
    act(() => vi.advanceTimersByTime(39_000))
    expect([...container.querySelectorAll('.wi-baker-window')].map((w) => w.hasAttribute('data-lit'))).toEqual(before)
    act(() => vi.advanceTimersByTime(2_000))
    const after = [...container.querySelectorAll('.wi-baker-window')].map((w) => w.hasAttribute('data-lit'))
    expect(after.filter((on, i) => on !== before[i])).toHaveLength(1)
  })

  it('changes a string light colour when it is clicked, and only that one', () => {
    stubBrowser({ reducedMotion: false })
    const { container } = renderDom(<WinterimBackground />)
    const colours = () => [...container.querySelectorAll('.wi-bulb-glass')].map((b) => b.getAttribute('fill'))
    const before = colours()
    act(() => {
      container.querySelectorAll('.wi-bulb')[3].dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    const after = colours()
    expect(after[3]).not.toBe(before[3])
    expect(after.filter((c, i) => c !== before[i])).toHaveLength(1)
  })

  const player = (container: HTMLElement) => container.querySelector<HTMLButtonElement>('.wi-record')!
  const nowPlaying = (container: HTMLElement) => container.querySelector('[aria-label="Now playing"]')
  const title = (container: HTMLElement) => container.querySelector('.wi-player-title')?.textContent

  it('plays nothing until the record player is clicked', () => {
    stubBrowser({ reducedMotion: false })
    const audio = stubAudio()
    const { container } = renderDom(<WinterimBackground />)
    expect(player(container).getAttribute('aria-label')).toBe('Play winter songs')
    expect(nowPlaying(container)).toBeNull()
    act(() => vi.advanceTimersByTime(60_000))
    expect(audio.play).toBe(0)
  })

  it('plays the first record and shows what is playing', () => {
    stubBrowser({ reducedMotion: false })
    const audio = stubAudio()
    const { container } = renderDom(<WinterimBackground />)
    act(() => player(container).click())
    expect(audio.play).toBe(1)
    expect(player(container).getAttribute('aria-pressed')).toBe('true')
    expect(title(container)).toBe(TRACKS[0].title)
  })

  it('skips to the next song, and back round to the first after the last', () => {
    stubBrowser({ reducedMotion: false })
    stubAudio()
    const { container } = renderDom(<WinterimBackground />)
    act(() => player(container).click())
    const next = container.querySelector<HTMLButtonElement>('[aria-label="Next song"]')!
    act(() => next.click())
    expect(title(container)).toBe(TRACKS[1].title)
    for (let i = 1; i < TRACKS.length; i++) act(() => next.click())
    expect(title(container)).toBe(TRACKS[0].title)
  })

  it('moves on to the next song when one ends', () => {
    stubBrowser({ reducedMotion: false })
    stubAudio()
    const { container } = renderDom(<WinterimBackground />)
    act(() => player(container).click())
    const audioEl = vi.mocked(HTMLMediaElement.prototype.play).mock.contexts[0] as HTMLAudioElement
    act(() => {
      audioEl.dispatchEvent(new Event('ended'))
    })
    expect(title(container)).toBe(TRACKS[1].title)
  })

  it('pauses from the player, keeping it open, and the turntable turns it off', () => {
    stubBrowser({ reducedMotion: false })
    const audio = stubAudio()
    const { container } = renderDom(<WinterimBackground />)
    act(() => player(container).click())
    act(() => container.querySelector<HTMLButtonElement>('[aria-label="Pause"]')!.click())
    act(() => vi.advanceTimersByTime(1000))
    expect(audio.pause).toBe(1)
    expect(nowPlaying(container)).not.toBeNull()
    expect(container.querySelector('[aria-label="Play"]')).not.toBeNull()
    act(() => player(container).click())
    expect(nowPlaying(container)).toBeNull()
    expect(player(container).getAttribute('aria-pressed')).toBe('false')
  })

  function stubLoadedSong(seconds: number) {
    const position = { now: 0 }
    vi.spyOn(HTMLMediaElement.prototype, 'duration', 'get').mockReturnValue(seconds)
    vi.spyOn(HTMLMediaElement.prototype, 'currentTime', 'get').mockImplementation(() => position.now)
    vi.spyOn(HTMLMediaElement.prototype, 'currentTime', 'set').mockImplementation((v: number) => {
      position.now = v
    })
    return position
  }

  function openSeekBar(container: HTMLElement) {
    act(() => player(container).click())
    const seek = container.querySelector<HTMLElement>('[role="slider"][aria-label="Song position"]')!
    vi.spyOn(seek, 'getBoundingClientRect').mockReturnValue({ left: 100, width: 200 } as DOMRect)
    return seek
  }

  const pointer = (type: string, clientX: number) =>
    Object.assign(new MouseEvent(type, { bubbles: true, clientX }), { pointerId: 1 })

  it('jumps to the part of the song that is clicked', () => {
    stubBrowser({ reducedMotion: false })
    stubAudio()
    const position = stubLoadedSong(120)
    const { container } = renderDom(<WinterimBackground />)
    const seek = openSeekBar(container)
    act(() => {
      seek.dispatchEvent(pointer('pointerdown', 150))
    })
    act(() => {
      seek.dispatchEvent(pointer('pointerup', 150))
    })
    expect(position.now).toBe(30)
    expect(seek.getAttribute('aria-valuetext')).toBe('0:30 of 2:00')
  })

  it('follows a drag along the bar and jumps only on release', () => {
    stubBrowser({ reducedMotion: false })
    stubAudio()
    const position = stubLoadedSong(120)
    const { container } = renderDom(<WinterimBackground />)
    const seek = openSeekBar(container)
    const fill = () => container.querySelector<HTMLElement>('.wi-player-fill')!.style.transform
    act(() => {
      seek.dispatchEvent(pointer('pointerdown', 120))
    })
    act(() => {
      seek.dispatchEvent(pointer('pointermove', 250))
    })
    expect(fill()).toBe('scaleX(0.75)')
    expect(position.now).toBe(0)
    act(() => {
      seek.dispatchEvent(pointer('pointerup', 250))
    })
    expect(position.now).toBe(90)
  })

  it('steps five seconds with the arrow keys and goes back to the start with Home', () => {
    stubBrowser({ reducedMotion: false })
    stubAudio()
    const position = stubLoadedSong(120)
    const { container } = renderDom(<WinterimBackground />)
    const seek = openSeekBar(container)
    const key = (k: string) => act(() => {
      seek.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }))
    })
    key('ArrowRight')
    key('ArrowRight')
    expect(position.now).toBe(10)
    key('ArrowLeft')
    expect(position.now).toBe(5)
    key('Home')
    expect(position.now).toBe(0)
  })

  it('pauses the music when the tab is hidden', () => {
    stubBrowser({ reducedMotion: false })
    const audio = stubAudio()
    const { container } = renderDom(<WinterimBackground />)
    act(() => player(container).click())
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    act(() => vi.advanceTimersByTime(1000))
    expect(audio.pause).toBe(1)
    expect(container.querySelector('[aria-label="Play"]')).not.toBeNull()
  })

  it('stops the music when Home is left', () => {
    stubBrowser({ reducedMotion: false })
    const audio = stubAudio()
    const view = renderDom(<WinterimBackground />)
    act(() => player(view.container).click())
    view.unmount()
    expect(audio.pause).toBe(1)
  })

  it('sends someone across the hill soon after opening, then every few minutes', () => {
    stubBrowser({ reducedMotion: false })
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    const { container } = renderDom(<WinterimBackground />)
    const walker = () => container.querySelector('.wi-walk')
    expect(walker()).toBeNull()
    act(() => vi.advanceTimersByTime(25_000))
    expect(walker()).not.toBeNull()
    act(() => vi.advanceTimersByTime(26_000))
    expect(walker()).toBeNull()
    act(() => vi.advanceTimersByTime(200_000))
    expect(walker()).toBeNull()
    act(() => vi.advanceTimersByTime(10_000))
    expect(walker()).not.toBeNull()
  })

  it('holds still with reduced motion: no shaking, no windows switching, nobody walking past', () => {
    stubBrowser({ reducedMotion: true })
    const { container } = renderDom(<WinterimBackground />)
    expect(container.querySelector('.landing-winterim')?.hasAttribute('data-still')).toBe(true)
    const lit = litCount(container)
    act(() => vi.advanceTimersByTime(10 * 60_000))
    expect(litCount(container)).toBe(lit)
    expect(container.querySelector('.wi-walk')).toBeNull()
  })
})
