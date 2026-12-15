import type { MirrorConfig } from '../models/mirror'
import { max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { clamp01, easeInOut, progress } from '../lib/motion'

/** How long a commit takes from the machine to the home. */
export const PUSH_MS = 650

/** How long a landed commit rests in the home before its copy leaves. */
const TURN_MS = 120

/** How long a copy takes from the home to the other host. */
export const COPY_MS = 650

/** How long a copy takes to the place where it waits. */
export const QUEUE_MS = 280

/** How long after the other host is back the first waiting copy leaves, and how far apart the rest follow. */
const CATCH_UP_MS = 300

/** How long a history takes to move down by one row. */
export const SHIFT_MS = 260

/** How long the other host takes to go dark or to come back. */
const FADE_MS = 320

/** How long the frame rests after the last copy has landed, unless a scene says otherwise. */
const REST_MS = 400

/** Every moment of one commit. */
export interface Commit {
  /** When it leaves the machine. */
  pushAtMs: number
  /** When it lands in the home. */
  homeAtMs: number
  /** When its copy leaves the home. */
  copyAtMs: number
  /** When its copy sets off from the place where it waited, or `null` for a copy that never waited. */
  resumeAtMs: number | null
  /** When its copy lands at the other host. */
  mirrorAtMs: number
  /** How many copies were waiting ahead of it. */
  ahead: number
}

/** Every moment of the stage. */
export interface MirrorTimeline {
  /** The commits, in the order they are pushed. */
  commits: readonly Commit[]
  /** Length of the loop. */
  durationMs: number
}

/**
 * Work out every moment of the stage from the pushes and the outage.
 *
 * @param config - The scene's configuration.
 * @returns The commits with their moments, and the length of the loop.
 */
export function mirrorTimeline(config: MirrorConfig): MirrorTimeline {
  const { fromMs, untilMs } = config.outage
  let waiting = 0
  const commits = config.pushes.map(({ atMs }): Commit => {
    const homeAtMs = atMs + PUSH_MS
    const copyAtMs = homeAtMs + TURN_MS
    if (copyAtMs + COPY_MS <= fromMs || copyAtMs >= untilMs) {
      return { pushAtMs: atMs, homeAtMs, copyAtMs, resumeAtMs: null, mirrorAtMs: copyAtMs + COPY_MS, ahead: 0 }
    }
    const ahead = waiting
    waiting += 1
    const resumeAtMs = untilMs + CATCH_UP_MS * (ahead + 1)
    return { pushAtMs: atMs, homeAtMs, copyAtMs, resumeAtMs, mirrorAtMs: resumeAtMs + QUEUE_MS + SHIFT_MS, ahead }
  })
  const lastMs = commits.reduce((latest, commit) => max(latest, commit.mirrorAtMs), untilMs)
  return { commits, durationMs: lastMs + SHIFT_MS + (config.restMs ?? REST_MS) }
}

/**
 * How many commits a history has gained, the one still settling counted in part.
 *
 * @param landings - When each commit lands in it.
 * @param atMs - Offset from the start of the loop.
 * @returns A count that moves smoothly from one whole number to the next.
 */
export function gainedAt(landings: readonly number[], atMs: number): number {
  return landings.reduce((sum, landAtMs) => sum + easeInOut(progress(atMs, landAtMs - SHIFT_MS, SHIFT_MS)), 0)
}

/**
 * How much the other host is there.
 *
 * @param config - The scene's configuration.
 * @param atMs - Offset from the start of the loop.
 * @returns 1 while it answers, 0 while it is dark.
 */
export function presenceAt(config: MirrorConfig, atMs: number): number {
  const { fromMs, untilMs } = config.outage
  return clamp01(1 - progress(atMs, fromMs, FADE_MS) + progress(atMs, untilMs, FADE_MS))
}
