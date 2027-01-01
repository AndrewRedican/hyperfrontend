'use client'

import type { Rotation } from '@/lib/brand-cube/geometry'
import type { Motion, MotionInput } from '@/lib/brand-cube/motion'
import type { ProductId } from '@/lib/products'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { drafting } from '@/lib/brand-cube/drafting'
import { INTRO_MS, introFrame, turnYaw } from '@/lib/brand-cube/intro'
import { claimIntro, INTRO_ATTRIBUTE } from '@/lib/brand-cube/intro-gate'
import { CALLOUT_PLACES, CALLOUT_WIDTH, leaderPoints, STAGE_BOX, STAGE_ID, STAGE_VIEW, stagePercent } from '@/lib/brand-cube/layout'
import { MOTION_AT_REST, motionSettled, motionTarget, plateLift, stepMotion } from '@/lib/brand-cube/motion'
import { buildScene, faceAnchor, inlayAnchor } from '@/lib/brand-cube/scene'
import { PRODUCTS } from '@/lib/products'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { max, min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { cancelAnimationFrame, requestAnimationFrame } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { CubeDrawing } from './cube-drawing'
import { ProductCallout } from './product-callout'

/** Where a drag began, and which pointer is making it. */
interface DragStart {
  /** Horizontal client position at the start. */
  x: number
  /** Vertical client position at the start. */
  y: number
  /** The pointer making the drag, so a second finger cannot hijack it. */
  pointer: number
}

/** The core tile's three ways of being attended to. */
interface CoreAttention {
  hover: boolean
  focus: boolean
  pinned: boolean
}

/**
 * The product a pointer or focus event concerns, from the nearest element marked with one.
 * @param target - The event target
 * @returns The product, or null outside every product
 */
function productAt(target: EventTarget | null): ProductId | null {
  const marked = target instanceof Element ? target.closest('[data-cube-product]') : null
  return marked === null ? null : (marked.getAttribute('data-cube-product') as ProductId)
}

/**
 * The hero's picture: the mark drawn into being once per browser session, then
 * three faces that answer the product links beside them, a core tile that
 * lights when attended to, and a frame the reader can turn by dragging. The
 * server renders the resting frame; the construction replays only on a first
 * visit, never under reduced motion or a data saver.
 * @returns The stage
 */
export function CubeStage() {
  const [t, setT] = useState(INTRO_MS)
  const [motion, setMotion] = useState<Motion>(MOTION_AT_REST)
  const [focus, setFocus] = useState<ProductId | null>(null)
  const [drag, setDrag] = useState<Rotation | null>(null)
  const [core, setCore] = useState<CoreAttention>({ hover: false, focus: false, pinned: false })
  const root = useRef<HTMLDivElement>(null)
  const playing = useRef<number | null>(null)
  const reduced = useRef(false)
  const current = useRef<Motion>(MOTION_AT_REST)
  const dragFrom = useRef<DragStart | null>(null)
  const wake = useRef<() => void>(() => undefined)
  const done = t >= INTRO_MS
  const coreOn = core.hover || core.focus || core.pinned
  const input = useMemo<MotionInput>(
    () => ({ focus: done ? focus : null, drag: done ? drag : null, core: done && coreOn }),
    [done, focus, drag, coreOn]
  )
  const latest = useRef(input)

  useLayoutEffect(() => {
    reduced.current = matchMedia('(prefers-reduced-motion: reduce)').matches
    let request: number | null = null
    const tick = (now: number) => {
      request = null
      let animating = false
      if (playing.current !== null) {
        const elapsed = now - playing.current
        setT(min(elapsed, INTRO_MS))
        if (elapsed < INTRO_MS) animating = true
        else playing.current = null
      }
      const target = motionTarget(latest.current)
      const settled = motionSettled(current.current, target)
      current.current = settled || reduced.current ? target : stepMotion(current.current, target, latest.current.drag ? 0.35 : 0.12)
      setMotion(current.current)
      if (!settled) animating = true
      if (animating) request = requestAnimationFrame?.(tick) ?? null
    }
    wake.current = () => {
      request ??= requestAnimationFrame?.(tick) ?? null
    }
    const now = performance.now()
    playing.current = claimIntro(now, INTRO_MS)
    if (playing.current !== null) {
      setT(now - playing.current)
      wake.current()
    }
    delete document.documentElement.dataset[INTRO_ATTRIBUTE]
    return () => {
      if (request !== null) cancelAnimationFrame?.(request)
      wake.current = () => undefined
    }
  }, [])

  useEffect(() => {
    latest.current = input
    wake.current()
  }, [input])

  useEffect(() => {
    const scope = root.current?.closest('section') ?? root.current
    if (!scope) return
    const enter = (event: Event) => setFocus(productAt(event.target))
    const leave = (event: Event) => {
      const next = event instanceof FocusEvent || event instanceof PointerEvent ? productAt(event.relatedTarget) : null
      if (next !== productAt(event.target)) setFocus(next)
    }
    scope.addEventListener('pointerover', enter)
    scope.addEventListener('pointerout', leave)
    scope.addEventListener('focusin', enter)
    scope.addEventListener('focusout', leave)
    return () => {
      scope.removeEventListener('pointerover', enter)
      scope.removeEventListener('pointerout', leave)
      scope.removeEventListener('focusin', enter)
      scope.removeEventListener('focusout', leave)
    }
  }, [])

  const frame = introFrame(t)
  const state = {
    rotation: { yaw: turnYaw(frame.turn) + motion.rotation.yaw, tilt: motion.rotation.tilt },
    explode: frame.explode,
    lift: plateLift(motion),
  }
  const scene = buildScene(state, STAGE_VIEW)
  const leaders = PRODUCTS.map((product) => ({
    product: product.id,
    points: leaderPoints(product.id, faceAnchor(product.id, state, STAGE_VIEW)),
  }))
  const coreAt = inlayAnchor(state, STAGE_VIEW)

  const startDrag = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!done || !event.isPrimary) return
    dragFrom.current = { x: event.clientX, y: event.clientY, pointer: event.pointerId }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const moveDrag = (event: ReactPointerEvent<SVGSVGElement>) => {
    const from = dragFrom.current
    if (from === null || from.pointer !== event.pointerId) return
    setDrag({ yaw: (event.clientX - from.x) * 0.012, tilt: max(-0.7, min(0.7, (event.clientY - from.y) * 0.008)) })
  }
  const endDrag = () => {
    dragFrom.current = null
    setDrag(null)
  }

  return (
    <div ref={root} className="cube-stage relative aspect-680/560 w-full select-none lg:aspect-1000/820">
      <div className="cube-canvas absolute">
        <svg
          viewBox={`0 0 ${STAGE_BOX.width} ${STAGE_BOX.height}`}
          className="absolute inset-0 h-full w-full cursor-grab touch-pan-y overflow-visible active:cursor-grabbing"
          role="img"
          aria-label="The hyperfrontend cube: a face for each solution, Workspace on top, Forge on the left, Features on the right, around the code they serve"
          onPointerDown={startDrag}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          <CubeDrawing
            idPrefix={STAGE_ID}
            frame={frame}
            motion={motion}
            scene={scene}
            drafting={drafting(frame, state.rotation, STAGE_VIEW)}
            leaders={leaders}
            focus={focus}
            view={STAGE_VIEW}
          />
        </svg>
        {done && (
          <>
            <button
              type="button"
              aria-label="Your code"
              className="absolute h-11 w-11 -translate-x-1/2 -translate-y-1/2 rounded-full focus:outline-hidden focus-visible:ring-2 focus-visible:ring-amber-400"
              style={stagePercent(coreAt)}
              onPointerEnter={(event) => event.pointerType === 'mouse' && setCore((prior) => ({ ...prior, hover: true }))}
              onPointerLeave={(event) => event.pointerType === 'mouse' && setCore((prior) => ({ ...prior, hover: false }))}
              onFocus={() => setCore((prior) => ({ ...prior, focus: true }))}
              onBlur={() => setCore({ hover: false, focus: false, pinned: false })}
              onClick={() => setCore((prior) => ({ ...prior, pinned: !prior.pinned }))}
            />
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute translate-x-8 -translate-y-1/2 rounded-full bg-amber-50/90 px-3 py-1 text-sm font-semibold whitespace-nowrap text-amber-900 shadow-sm ring-1 ring-amber-300/70 transition-opacity duration-300 motion-reduce:transition-none dark:bg-amber-950/80 dark:text-amber-100 dark:ring-amber-500/40 ${coreOn ? 'opacity-100' : 'opacity-0'}`}
              style={stagePercent(coreAt)}
            >
              Your code
            </span>
          </>
        )}
        <nav aria-label="Solutions" className="pointer-events-none absolute inset-0 hidden lg:block">
          {PRODUCTS.map((product) => {
            const place = CALLOUT_PLACES[product.id]
            const dimmed = done && focus !== null && focus !== product.id
            return (
              <ProductCallout
                key={product.id}
                product={product}
                className={`pointer-events-auto absolute -m-2.5 p-3.5 ${dimmed ? 'opacity-55' : 'opacity-100'}`}
                style={{
                  ...stagePercent([place.x, place.y]),
                  width: `calc(${(CALLOUT_WIDTH / STAGE_BOX.width) * 100}% + 1.25rem)`,
                  minWidth: 'min-content',
                }}
              />
            )
          })}
        </nav>
      </div>
    </div>
  )
}
