/** One stretch of an exchange, drawn as a column of the timeline. */
export interface BoundsPhase {
  /** The stretch's name, over its column. */
  label: string
  /** The column's width, as a share of the timeline. */
  share: number
}

/** One limit, drawn as a row: its option on the left, its bar under the stretch it limits. */
export interface BoundsRow {
  /** The option that sets the limit, set in the mono face. */
  name: string
  /** What the limit waits on, in a few words. */
  note: string
  /** The first phase the bar covers, by index. */
  from: number
  /** The last phase the bar covers, by index. */
  to: number
  /** Whether the limit applies to each pause within the stretch rather than to the whole stretch; drawn dashed. */
  pause?: boolean
  /** Whether a route can set its own value; marked with a pill. */
  route?: boolean
}

/** Everything a scene tells the bounds stage. */
export interface BoundsConfig {
  /** The stretches of one exchange, in the order they happen. */
  phases: readonly BoundsPhase[]
  /** The limits, in the order an exchange meets them. */
  rows: readonly BoundsRow[]
  /** The pill's text, on the rows a route can change. */
  routeTag: string
  /** The legend's three entries: a whole stretch, each pause, and the pill. */
  legend: readonly [string, string, string]
}
