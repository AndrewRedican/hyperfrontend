import type { Mark } from './banner'

/** One commit pushed from the machine on the left. */
export interface MirrorPush {
  /** When the commit leaves the machine. */
  atMs: number
}

/** The stretch of the loop in which the other host answers nobody. */
export interface MirrorOutage {
  /** When the host goes dark. */
  fromMs: number
  /** When it answers again. */
  untilMs: number
}

/**
 * Everything a scene tells the mirror stage.
 *
 * The history both hosts hold repeats every three commits, so a scene makes a
 * whole number of three pushes and the loop ends on the frame it starts from.
 */
export interface MirrorConfig {
  /** The package's mark, drawn on the chip. */
  mark: Mark
  /** What is typed on the machine, set plainly under it. */
  source: string
  /** The command that runs the host in the middle, drawn as a chip under it. */
  home: string
  /** The host that holds the copy, set plainly under it. */
  mirror: string
  /** The pushes, in order, at least 900 ms apart. */
  pushes: readonly MirrorPush[]
  /** When the host that holds the copy is away. */
  outage: MirrorOutage
  /** How long the frame rests once the last copy has landed. */
  restMs?: number
}
