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
  slug: 'heartbeat-flatline-host',
  outputs: ['gif', 'still'],

  // why: the stage, the vitals and the three panels under them with the page's own margin
  // why: round them, at the width of the documentation column so the GIF is never resampled;
  // why: the event log grows past the foot of the frame, as it runs on down the page
  viewport: { width: 928, height: 695 },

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
    // why: the event log's times of day are the one thing a pinned clock would have held still
    navigator: { hardwareConcurrency: 4, deviceMemory: 8 },
  },

  // why: the trace draws only once the feature has beaten into the host
  ready: { selector: '#stage iframe', timeoutMs: 60_000 },

  assert: { maxConsoleErrors: 0 },

  // why: the masthead only introduces the page; the asset is the two signals side by side,
  // why: so the stage is scrolled to the top of the frame and the Connection panel sits under it
  prepare: async (page) => {
    await page.evaluate(() => {
      const panel = document.querySelector('.stage-panel')
      if (panel !== null) {
        window.scrollTo(0, panel.getBoundingClientRect().top + window.scrollY - 16)
      }
    })
  },

  // why: long enough for a full sweep of the trace before the first frame is kept
  record: { settleMs: 4_000, durationMs: 12_500 },

  // why: the hold runs long past the flatline so the skull, the flag and a Connection panel
  // why: that never stops reading healthy are all in frame together before the release
  choreograph: async (page) => {
    await page.waitForTimeout(2_400)
    await holdHeart(page, 6_400)
  },

  stills: [
    {
      name: 'poster',
      atMs: 8_200,
      format: 'webp',
      quality: 82,
      width: 928,
      maxBytes: 80_000,
    },
  ],

  // why: drawn at the column's own width so the panel text stays legible, and ten frames
  // why: a second keeps the sweep a line rather than a row of dots
  gif: { width: 928, fps: 10, colours: 64, lossy: 60, dither: true, maxBytes: 2_000_000 },
})
