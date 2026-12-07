import type { Mark } from './banner'

/**
 * The family a raw piece's silhouette is cut from.
 *
 * Three families that share no feature: `shard` is all diagonals, `steps` is
 * all right angles, `pebble` is all curves. None is meant to look like
 * anything; what matters is that no two can be mistaken for each other.
 */
export type AnvilOutline = 'shard' | 'steps' | 'pebble'

/** One piece brought to the anvil. */
export interface AnvilPiece {
  /** The host the piece comes from, set plainly under the place it arrives at. */
  host: string
  /** The silhouette the piece arrives with. */
  outline: AnvilOutline
  /**
   * When the hammer lands on it.
   *
   * Everything else about the piece is counted back or forward from this
   * moment: it arrives after the strike before, hops onto the face in time to
   * be struck, and leaves as a bar once it has cooled. Strikes should be at
   * least 1450 ms apart, and the first at least 800 ms into the loop, so one
   * piece has landed where it waits before it is thrown up to the face.
   */
  strikeAtMs: number
}

/**
 * Everything a scene tells the anvil stage.
 *
 * The pieces are struck in the order given and their bars fill the row from
 * its far end, so no bar ever travels over one already at rest.
 */
export interface AnvilConfig {
  /** The package's mark, drawn on both chips. */
  mark: Mark
  /** The call that reads any host's remote, drawn as a chip under the anvil. */
  reader: string
  /** The one type every piece leaves as, drawn as a chip under the row of bars. */
  shape: string
  /** The pieces, in the order they are struck. */
  pieces: readonly AnvilPiece[]
  /** How long the frame rests once the last bar has landed, before the loop starts again. */
  restMs?: number
}
