/** How a display mode is drawn: the feature in the host's page, over it, in a window of its own, or in a tab of its own. */
export type DisplayModeSketch = 'inline' | 'pane' | 'window' | 'tab'

/** One display mode: the value a host passes, a sketch of where the feature appears, and two lines under it. */
export interface DisplayModePanel {
  /** The mode as the host writes it, set in the mono face. */
  name: string
  /** Where the feature appears. */
  sketch: DisplayModeSketch
  /** What the mode is, in a few words. */
  label: string
  /** Who owns the feature's size in this mode. */
  note: string
}

/** A run of neighbouring modes that share a trait, named above them. */
export interface DisplayModeGroup {
  /** The trait, set in capitals. */
  name: string
  /** How many modes the group spans, from where the previous group ends. */
  span: number
}

/** Everything a scene tells the display-modes stage. */
export interface DisplayModesConfig {
  /** The modes, left to right. */
  modes: readonly DisplayModePanel[]
  /** The groups above the modes, left to right; their spans add up to the number of modes. */
  groups: readonly DisplayModeGroup[]
}
