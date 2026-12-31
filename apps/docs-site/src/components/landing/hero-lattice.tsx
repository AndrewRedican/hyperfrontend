'use client'

import { packageAccentHue } from '@/components/package/package-accents'
import { TesseractBackground } from '@/components/tesseract-background'
import { useTheme } from '@/components/theme-provider'
import { PRODUCTS } from '@/lib/products'
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { noop } from '@hyperfrontend/function-utils'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { cos, floor, min, PI, random, sin, sqrt } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { cancelAnimationFrame, requestAnimationFrame } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'

/** The tesseract's sixteen corners, each coordinate ±1, as x, y, z, w. */
const CORNERS: readonly (readonly [number, number, number, number])[] = from({ length: 16 }, (_, i) => [
  i & 1 ? 1 : -1,
  i & 2 ? 1 : -1,
  i & 4 ? 1 : -1,
  i & 8 ? 1 : -1,
])

/** The thirty-two edges: corner pairs one bit apart, with the axis they run along (0 x, 1 y, 2 z, 3 w). */
const EDGES: readonly (readonly [number, number, number])[] = CORNERS.flatMap((_, i) =>
  [0, 1, 2, 3].filter((axis) => !(i & (1 << axis))).map((axis) => [i, i | (1 << axis), axis] as const)
)

/** Distance of the four-dimensional eye from the centre; nearer folds harder. */
const EYE_W = 3.2

/** cos 30°, the isometric projection's horizontal factor, as the cube uses it. */
const COS30 = sqrt(3) / 2

/** A corner once folded and projected: where it lands, and how near the eye it is in w. */
interface Landed {
  /** Screen x */
  x: number
  /** Screen y */
  y: number
  /** 0 farthest to 1 nearest, along w */
  near: number
}

/**
 * Folds every corner through the fourth dimension, then projects it the way
 * the cube is projected, so the lattice shares the cube's axes and only its
 * fourth turns.
 * @param t - Seconds of motion
 * @param cx - Screen x of the centre
 * @param cy - Screen y of the centre
 * @param r - Screen units per unit
 * @returns The landed corners, in corner order
 */
function land(t: number, cx: number, cy: number, r: number): Landed[] {
  const a = t * 0.11
  const b = t * 0.07
  return CORNERS.map(([x0, y, z0, w0]) => {
    const x = x0 * cos(a) - w0 * sin(a)
    const w1 = x0 * sin(a) + w0 * cos(a)
    const z = z0 * cos(b) - w1 * sin(b)
    const w = z0 * sin(b) + w1 * cos(b)
    const k = 2 / (EYE_W - w)
    return { x: cx + r * COS30 * (x - z) * k, y: cy + r * (((x + z) / 2) * k - y * k), near: (w + 2) / 4 }
  })
}

/**
 * The folding tesseract's sixteen corners as points of light on a canvas, each
 * in one of the three product hues, with the edges into the fourth dimension
 * as faint dotted threads. Holds one frame under reduced motion and rests
 * whenever it is out of sight.
 * @returns The canvas
 */
function ConstellationCanvas() {
  const ref = useRef<HTMLCanvasElement>(null)
  const { resolvedTheme } = useTheme()

  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const dark = resolvedTheme === 'dark'
    const hues = PRODUCTS.map((product) => packageAccentHue(product.packageName))
    // why: axis order x, y, z maps to the faces the cube puts each product on: Features right, Workspace top, Forge left.
    const axisHue = [hues[2], hues[0], hues[1]]
    const thread = dark ? `rgba(226, 232, 240, 0.07)` : `rgba(15, 23, 42, 0.06)`
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    let width = 0
    let height = 0
    const measure = () => {
      const box = canvas.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      width = box.width
      height = box.height
      canvas.width = floor(width * dpr)
      canvas.height = floor(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    measure()

    const draw = (t: number) => {
      ctx.clearRect(0, 0, width, height)
      const points = land(t, width * 0.5, height * 0.5, min(width, height) * 0.17)
      ctx.strokeStyle = thread
      ctx.setLineDash([1, 5])
      ctx.lineWidth = 1
      for (const [from, to, axis] of EDGES) {
        if (axis !== 3) continue
        ctx.beginPath()
        ctx.moveTo(points[from].x, points[from].y)
        ctx.lineTo(points[to].x, points[to].y)
        ctx.stroke()
      }
      points.forEach((p, i) => {
        ctx.fillStyle = `hsla(${axisHue[i % 3]}, 75%, ${dark ? 68 : 48}%, ${0.25 + p.near * 0.45})`
        ctx.beginPath()
        ctx.arc(p.x, p.y, 1.6 + p.near * 2.6, 0, PI * 2)
        ctx.fill()
      })
    }

    let request: number | null = null
    let visible = true
    const started = performance.now()
    const tick = (now: number) => {
      request = null
      draw((now - started) / 1000 + 4)
      if (visible && !reduced) request = requestAnimationFrame?.(tick) ?? null
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? true
      if (visible && request === null) request = requestAnimationFrame?.(tick) ?? null
    })
    observer.observe(canvas)
    const resize = () => {
      measure()
      draw((performance.now() - started) / 1000 + 4)
    }
    window.addEventListener('resize', resize)
    draw(4)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', resize)
      if (request !== null) cancelAnimationFrame?.(request)
    }
  }, [resolvedTheme])

  return <canvas ref={ref} aria-hidden="true" className="absolute inset-0 h-full w-full" />
}

/** The two backdrops a visit may get. */
type LatticeLook = 'constellation' | 'echo'

let pickedLook: LatticeLook | null = null

/**
 * This page load's backdrop, drawn once with even odds and kept until the
 * next load, so a client-side return to the page does not swap it.
 * @returns The backdrop
 */
function pickLook(): LatticeLook {
  pickedLook ??= random() < 0.5 ? 'constellation' : 'echo'
  return pickedLook
}

/**
 * Never notifies: the pick does not change while the page is open.
 * @returns The unsubscriber
 */
function holdLook(): () => void {
  return noop
}

/**
 * Behind the hero's copy: a soft wash of light, and a tesseract in one of two
 * hands, chosen at even odds on each visit: its corners alone as points of
 * light folding through the dimension the cube beside it has not got, or the
 * original lattice diving endlessly inward. The server renders neither, so
 * the pick never disagrees with the markup it hydrates.
 * @returns The backdrop, or nothing until the browser has picked
 */
export function HeroLattice() {
  const look = useSyncExternalStore(holdLook, pickLook, () => null)
  if (look === null) return null
  return (
    <div aria-hidden="true" className={`hero-lattice hero-lattice--${look}`}>
      <div className="hero-lattice__wash" />
      <div className="hero-lattice__art">
        {look === 'echo' ? <TesseractBackground dive intensity="subtle" rain={false} interactive={false} /> : <ConstellationCanvas />}
      </div>
    </div>
  )
}
