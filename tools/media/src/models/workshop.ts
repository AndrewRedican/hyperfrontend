/** One module of the machine: a box on its face, at its place in the drawing's 832 by 440 grid. */
export interface WorkshopModule {
  /** Left edge. */
  x: number
  /** Top edge. */
  y: number
  /** Width. */
  w: number
  /** Height. */
  h: number
  /** Whether the module carries a key on its face, the article's mark for access handed on. */
  key?: boolean
}

/** Everything a scene tells the workshop stage. */
export interface WorkshopConfig {
  /** The modules the machine is built from, back to front. */
  modules: readonly WorkshopModule[]
}
