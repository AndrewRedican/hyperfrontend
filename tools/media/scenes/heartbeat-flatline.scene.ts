import type { Page } from 'playwright-core'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { defineBrowserScene } from '../src/scene/define-scene'

/**
 * Press the heart inside the feature's frame and keep it pressed.
 *
 * The press goes through the host page at the heart's position, as a visitor's
 * would: the host's effects layer passes pointers through to the frame below.
 *
 * @param page - The host page under recording.
 * @param holdMs - How long the press lasts before it is released.
 */
async function holdHeart(page: Page, holdMs: number): Promise<void> {
  const box = await page.locator('#stage iframe').contentFrame().locator('svg.heart').boundingBox()
  if (box === null) {
    throw createError('The heart is not on screen')
  }
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(holdMs)
  await page.mouse.up()
}

export default defineBrowserScene({
  slug: 'heartbeat-flatline',
  outputs: ['gif', 'still'],

  // why: the stage alone, with the page's own margin round it: 360 pixels of stage, its
  // why: border, and sixteen pixels either side, at a width where the heart fills the height
  viewport: { width: 720, height: 394 },

  serve: {
    cwd: 'apps/demos/heartbeat',
    command: ['npx', 'hf', 'serve', '--root', '{root}', '--port', '{port}'],
    root: 'dist/apps/demos/heartbeat/app',
    readyTimeoutMs: 120_000,
  },

  page: { path: '/host/' },

  determinism: {
    // why: no clock is pinned: the rhythm is paced by timers, and under a pinned clock they
    // why: run slow enough that the heart reads 55 bpm instead of the 72 it beats at, while
    // why: nothing in this frame shows the time of day a pinned clock would hold still
    navigator: { hardwareConcurrency: 4, deviceMemory: 8 },
  },

  // why: the trace draws only once the feature has beaten into the host
  ready: { selector: '#stage iframe', timeoutMs: 60_000 },

  assert: { maxConsoleErrors: 0 },

  // why: the masthead and the panels are the host page's business; this asset is the
  // why: heart and the trace over it, so the stage is scrolled to the top of the frame
  prepare: async (page) => {
    await page.evaluate(() => {
      const panel = document.querySelector('.stage-panel')
      if (panel !== null) {
        window.scrollTo(0, panel.getBoundingClientRect().top + window.scrollY - 16)
      }
    })
  },

  // why: long enough for a full sweep of the trace before the first frame is kept
  record: { settleMs: 4_000, durationMs: 14_000 },

  // why: a steady rhythm, then a hold: the rhythm stops at once, flatlines three seconds
  // why: into the hold while the skull rises, and recovers on release, ending back on the
  // why: rhythm the loop opens with
  choreograph: async (page) => {
    await page.waitForTimeout(3_000)
    await holdHeart(page, 5_400)
  },

  stills: [
    {
      name: 'poster',
      atMs: 8_000,
      format: 'webp',
      quality: 82,
      width: 720,
      maxBytes: 60_000,
    },
  ],

  // why: the trace's glow is a red gradient on near-black, which banding shows first,
  // why: and ten frames a second keeps the sweep a line rather than a row of dots
  gif: { width: 560, fps: 10, colours: 64, lossy: 60, dither: true, maxBytes: 1_200_000 },
})
