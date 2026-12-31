import type { Page } from 'playwright-core'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { defineBrowserScene } from '../src/scene/define-scene'

/** Where a koi's body is on the page. */
interface KoiSpot {
  /** Horizontal centre of the body, in page pixels. */
  x: number
  /** Vertical centre of the body, in page pixels. */
  y: number
}

/** A koi's body on the page, with how far it lies from the middle of the frame. */
interface RankedSpot extends KoiSpot {
  /** Squared distance from the middle of the frame, in page pixels. */
  d: number
}

/**
 * Find the koi whose bodies sit in open water, nearest the middle of the frame first.
 *
 * Each koi draws itself into a square canvas centred on its body, inside its own
 * frame, so the canvas's box on the page is where a visitor would reach for it.
 * The frames are read from the pond's own document rather than through the
 * driver's frame handles: attaching to eight frames at once stalls them long
 * enough for the watchdog to call every koi unresponsive.
 *
 * @param page - The pond under recording.
 * @returns Every koi clear of the edges and the shoal panel, nearest the middle first.
 */
async function openWaterKoi(page: Page): Promise<KoiSpot[]> {
  return page.evaluate(() => {
    // why: no named function may be declared in here: the bundler wraps those in a helper the page lacks
    const spots: RankedSpot[] = []
    const frames = document.querySelectorAll<HTMLIFrameElement>('.koi-layer iframe')
    // why: index loops, not for-of or spread: the lib has no DOM iterables, and imports cannot reach the page
    for (let index = 0; index < frames.length; index += 1) {
      const frame = frames[index] as HTMLIFrameElement
      const inner = frame.contentDocument
      let canvas = inner?.querySelector('canvas') ?? null
      // why: the Lit koi renders inside its element's shadow root, where a document query cannot see
      const elements = canvas === null ? inner?.querySelectorAll('*') : undefined
      for (let at = 0; elements !== undefined && canvas === null && at < elements.length; at += 1) {
        canvas = elements[at]?.shadowRoot?.querySelector('canvas') ?? null
      }
      if (canvas !== null) {
        const outer = frame.getBoundingClientRect()
        const box = canvas.getBoundingClientRect()
        const spot = { x: outer.left + box.left + box.width / 2, y: outer.top + box.top + box.height / 2 }
        // why: the shoal panel sits over the right-hand edge, and a body half off screen cannot be held
        if (spot.x > 120 && spot.x < innerWidth - 300 && spot.y > 100 && spot.y < innerHeight - 100) {
          spots.push({ ...spot, d: (spot.x - innerWidth / 2) ** 2 + (spot.y - innerHeight / 2) ** 2 })
        }
      }
    }
    return spots.sort((left, right) => left.d - right.d).map(({ x, y }) => ({ x, y }))
  })
}

/**
 * Press and hold the first koi the pond agrees is under the pointer.
 *
 * The pond hit-tests against the outlines the koi report, so the pointer is
 * offered to each candidate in turn until the shoal panel lights a row.
 *
 * @param page - The pond under recording.
 * @param holdMs - How long the koi is held before it is let go.
 */
async function holdKoi(page: Page, holdMs: number): Promise<void> {
  // why: a koi keeps swimming while the pointer travels to it, so a miss is retried against fresh positions
  for (let round = 0; round < 4; round += 1) {
    for (const spot of await openWaterKoi(page)) {
      await page.mouse.move(spot.x, spot.y)
      await page.waitForTimeout(250)
      if ((await page.locator('.koi-shoal [data-hovered="true"]').count()) > 0) {
        await page.mouse.down()
        await page.waitForTimeout(holdMs)
        await page.mouse.up()
        return
      }
    }
  }
  throw createError('No koi could be held')
}

/**
 * Strike the water just ahead of a koi, so the ripple crosses its frame.
 *
 * @param page - The pond under recording.
 * @param rank - Which koi, nearest the middle first.
 */
async function strikeBeside(page: Page, rank: number): Promise<void> {
  const spots = await openWaterKoi(page)
  const spot = spots.length === 0 ? { x: 400, y: 300 } : (spots[rank % spots.length] ?? { x: 400, y: 300 })
  await page.mouse.click(spot.x + 70, spot.y - 50)
}

export default defineBrowserScene({
  slug: 'koi-pond-tour',
  outputs: ['gif', 'still'],

  // why: the smallest 16:9 frame whose geometric mean, 1008, clears the 1000 that seats all
  // why: eight koi, and exactly twice the width the GIF is drawn at, so it halves cleanly
  viewport: { width: 1344, height: 756 },

  serve: {
    // why: hf serve sends the production COOP/COEP/CSP headers a plain static server does not
    cwd: 'apps/demos/koi-pond/host',
    command: ['npx', 'hf', 'serve', '--root', '{root}', '--port', '{port}'],
    root: 'dist/apps/demos/koi-pond/site',
    readyTimeoutMs: 180_000,
  },

  page: { path: '/' },

  determinism: {
    // why: the scene picks which framework anchors the shoal from the local hour
    clock: { time: '2026-01-01T09:00:00Z', resume: true },
    // why: four cores with eight gigabytes is the middle tier, whose cap of eight is the
    // why: whole opening shoal
    navigator: { hardwareConcurrency: 4, deviceMemory: 8 },
  },

  // why: the pill dot turns green only when every koi in the roster has answered
  ready: { selector: '.koi-shoal-pill .koi-shoal-dot[data-connected="true"]', timeoutMs: 180_000 },

  assert: {
    maxConsoleErrors: 0,
    expect: [{ selector: '.koi-layer', count: 8 }],
  },

  // why: long enough for the curtain to clear and the shoal to swim out of the clump it enters in
  record: { settleMs: 6_000, durationMs: 12_000 },

  // why: two strikes whose rings cross the koi beside them, then one koi held long enough
  // why: for its card to be read, then let go to swim on with the rest
  choreograph: async (page) => {
    await page.waitForTimeout(800)
    await strikeBeside(page, 1)
    await page.waitForTimeout(1_600)
    await strikeBeside(page, 2)
    await page.waitForTimeout(1_400)
    await holdKoi(page, 4_000)
    await page.waitForTimeout(900)
    await strikeBeside(page, 0)
  },

  stills: [
    {
      name: 'poster',
      atMs: 6_800,
      format: 'webp',
      quality: 82,
      width: 672,
      maxBytes: 80_000,
    },
  ],

  // why: a full palette with gentle lossy compression keeps the water gradient, which is
  // why: what gives up first when the palette is cut
  gif: { width: 672, fps: 10, colours: 256, lossy: 30, dither: true, maxBytes: 2_000_000 },
})
