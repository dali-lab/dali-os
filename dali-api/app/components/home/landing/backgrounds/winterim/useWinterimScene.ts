import type { RefObject } from 'react'
import { useEffect } from 'react'
import {
  createGlobeSnow,
  createOutsideSnow,
  GLOBE,
  globeTilt,
  groundY,
  holdAt,
  isGlobeSettled,
  knockGlobe,
  pileOutline,
  restingGlobe,
  shakeStrength,
  stepGlobeBody,
  stepGlobeSnow,
  stepOutsideSnow,
  stirGlobeSnow,
  type Bounds,
  type Flake,
  type GlobeBody,
  type GlobeSnow,
} from './snow'

const VIEW_W = 760
const GLASS_W = 652
const MAX_ACCEL = 16000
const TAP_PX = 6
const IDLE_FRAME_MS = 1000 / 30

export type WinterimRefs = {
  root: RefObject<HTMLDivElement | null>
  stage: RefObject<HTMLDivElement | null>
  globe: RefObject<HTMLDivElement | null>
  handle: RefObject<HTMLButtonElement | null>
  outside: RefObject<HTMLCanvasElement | null>
  inside: RefObject<HTMLCanvasElement | null>
  daylight: RefObject<boolean>
}

function fit(canvas: HTMLCanvasElement, unitsAcross: number) {
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const w = Math.round(canvas.clientWidth * dpr)
  const h = Math.round(canvas.clientHeight * dpr)
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }
  return canvas.width / unitsAcross
}

function glassBounds(canvas: HTMLCanvasElement): Bounds {
  const across = canvas.clientWidth || 1
  return { w: GLASS_W, h: (canvas.clientHeight * GLASS_W) / across }
}

function drawFlakes(ctx: CanvasRenderingContext2D, flakes: Flake[]) {
  ctx.beginPath()
  for (const f of flakes) {
    ctx.moveTo(f.x + f.r, f.y)
    ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2)
  }
  ctx.fill()
}

function drawOutside(canvas: HTMLCanvasElement, flakes: Flake[], daylight: boolean) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const scale = fit(canvas, GLASS_W)
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.fillStyle = daylight ? 'rgba(255, 255, 255, 0.9)' : 'rgba(201, 214, 234, 0.6)'
  drawFlakes(ctx, flakes)
}

function drawInside(canvas: HTMLCanvasElement, snow: GlobeSnow) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const scale = fit(canvas, VIEW_W)
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.save()
  ctx.beginPath()
  ctx.arc(GLOBE.cx, GLOBE.cy, GLOBE.r + 6, 0, Math.PI * 2)
  ctx.clip()

  const top = pileOutline(snow)
  const first = top[0]
  const last = top[top.length - 1]
  ctx.fillStyle = '#FFFFFF'
  ctx.beginPath()
  ctx.moveTo(first.x - 12, groundY(first.x - 12))
  ctx.lineTo(first.x, first.y)
  for (let i = 1; i < top.length; i++) {
    const mid = { x: (top[i - 1].x + top[i].x) / 2, y: (top[i - 1].y + top[i].y) / 2 }
    ctx.quadraticCurveTo(top[i - 1].x, top[i - 1].y, mid.x, mid.y)
  }
  ctx.lineTo(last.x, last.y)
  ctx.lineTo(last.x + 12, groundY(last.x + 12))
  ctx.lineTo(last.x + 12, groundY(last.x + 12) + 4)
  ctx.lineTo(first.x - 12, groundY(first.x - 12) + 4)
  ctx.closePath()
  ctx.fill()

  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)'
  drawFlakes(ctx, snow.flakes)
  ctx.restore()
}

/**
 * Runs the Winterim scene: snow falling outside the window and inside the globe, and the globe
 * itself, which can be grabbed and shaken (or tapped, or pressed with Enter or Space). The loop
 * runs at 30fps while the globe is still and full rate while it moves, stops while the scene is
 * hidden, and never starts with prefers-reduced-motion, which leaves one still frame.
 */
export function useWinterimScene(refs: WinterimRefs) {
  useEffect(() => {
    const root = refs.root.current
    const stage = refs.stage.current
    const globeEl = refs.globe.current
    const handle = refs.handle.current
    const outsideCanvas = refs.outside.current
    const insideCanvas = refs.inside.current
    if (!root || !stage || !globeEl || !handle || !outsideCanvas || !insideCanvas) return

    const rand = Math.random
    let snow = createGlobeSnow(rand)
    let outside = createOutsideSnow(rand, glassBounds(outsideCanvas))
    let body: GlobeBody = restingGlobe()
    let t = 0

    const draw = () => {
      drawOutside(outsideCanvas, outside, refs.daylight.current)
      drawInside(insideCanvas, snow)
      const px = stage.clientWidth / VIEW_W
      globeEl.style.transform = `translate(${body.x * px}px, ${body.y * px}px) rotate(${globeTilt(body)}deg)`
    }

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      root.dataset.still = ''
      draw()
      const redraw = new ResizeObserver(draw)
      redraw.observe(stage)
      redraw.observe(outsideCanvas)
      return () => redraw.disconnect()
    }

    let frame = 0
    let last = 0
    let lastDraw = 0
    let visible = true

    const tick = (now: number) => {
      frame = 0
      const dt = Math.min(1 / 30, last ? (now - last) / 1000 : 1 / 60)
      last = now
      const moving = !isGlobeSettled(body)
      if (moving || now - lastDraw >= IDLE_FRAME_MS) {
        const step = moving ? dt : (now - lastDraw) / 1000
        const elapsed = Math.min(1 / 30, step)
        let accel = { x: 0, y: 0 }
        const substeps = Math.max(1, Math.ceil(elapsed * 60))
        for (let i = 0; i < substeps; i++) {
          const next = stepGlobeBody(body, elapsed / substeps)
          body = next.body
          accel = next.accel
        }
        const size = Math.hypot(accel.x, accel.y)
        if (size > MAX_ACCEL) accel = { x: (accel.x / size) * MAX_ACCEL, y: (accel.y / size) * MAX_ACCEL }
        snow = stepGlobeSnow(snow, elapsed, accel, rand)
        const stir = shakeStrength(size) * elapsed
        if (stir > 0) snow = stirGlobeSnow(snow, stir, rand)
        t += elapsed
        outside = stepOutsideSnow(outside, elapsed, t, glassBounds(outsideCanvas))
        draw()
        lastDraw = now
      }
      if (visible && !document.hidden) frame = requestAnimationFrame(tick)
    }

    const start = () => {
      if (frame || !visible || document.hidden) return
      last = 0
      frame = requestAnimationFrame(tick)
    }
    const stop = () => {
      cancelAnimationFrame(frame)
      frame = 0
    }

    const seen = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      if (visible) start()
      else stop()
    })
    seen.observe(root)
    const onVisibility = () => (document.hidden ? stop() : start())
    document.addEventListener('visibilitychange', onVisibility)

    let grab: { id: number; x: number; y: number; moved: number; lastX: number; lastY: number; at: number; speed: number } | null = null
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return
      handle.setPointerCapture(e.pointerId)
      grab = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0, lastX: e.clientX, lastY: e.clientY, at: e.timeStamp, speed: 0 }
      body = { ...body, held: { x: body.x, y: body.y } }
      start()
    }
    const onMove = (e: PointerEvent) => {
      if (!grab || e.pointerId !== grab.id) return
      const px = stage.clientWidth / VIEW_W
      const dx = e.clientX - grab.x
      const dy = e.clientY - grab.y
      grab.moved = Math.max(grab.moved, Math.hypot(dx, dy))
      const since = Math.max(1, e.timeStamp - grab.at) / 1000
      const instant = Math.hypot(e.clientX - grab.lastX, e.clientY - grab.lastY) / px / since
      grab.speed += (instant - grab.speed) * Math.min(1, since * 12)
      grab.lastX = e.clientX
      grab.lastY = e.clientY
      grab.at = e.timeStamp
      body = { ...body, held: holdAt(dx / px, dy / px, grab.speed) }
    }
    const onUp = (e: PointerEvent) => {
      if (!grab || e.pointerId !== grab.id) return
      const tapped = grab.moved < TAP_PX
      grab = null
      body = { ...body, held: null }
      if (tapped) {
        const box = handle.getBoundingClientRect()
        body = knockGlobe(body, e.clientX < box.left + box.width / 2 ? 1 : -1)
        snow = stirGlobeSnow(snow, 0.45, rand)
      }
      start()
    }
    let side: 1 | -1 = 1
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' && e.key !== ' ') return
      e.preventDefault()
      side = side === 1 ? -1 : 1
      body = knockGlobe(body, side)
      snow = stirGlobeSnow(snow, 0.45, rand)
      start()
    }
    handle.addEventListener('pointerdown', onDown)
    handle.addEventListener('pointermove', onMove)
    handle.addEventListener('pointerup', onUp)
    handle.addEventListener('pointercancel', onUp)
    handle.addEventListener('keydown', onKey)

    draw()
    start()

    return () => {
      stop()
      seen.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      handle.removeEventListener('pointerdown', onDown)
      handle.removeEventListener('pointermove', onMove)
      handle.removeEventListener('pointerup', onUp)
      handle.removeEventListener('pointercancel', onUp)
      handle.removeEventListener('keydown', onKey)
    }
  }, [refs])
}
