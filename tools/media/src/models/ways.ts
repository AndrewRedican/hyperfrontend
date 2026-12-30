/** The glyph drawn beside a way's name. */
export type WayGlyph = 'file' | 'files' | 'exchange'

/** One way of doing the job, and what it adds to the way before it. */
export interface Way {
  /** What the way is, set in capitals. */
  name: string
  /** The glyph beside the name. */
  glyph: WayGlyph
  /** What this way does that the way before it does not, one row each. */
  adds: readonly string[]
}

/** Everything a scene tells the ways stage. */
export interface WaysConfig {
  /** The ways, each built on the one before it, the simplest first. */
  ways: readonly Way[]
}
