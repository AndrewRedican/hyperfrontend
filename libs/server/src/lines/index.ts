/**
 * A process's lines shipped to a private store beside standard output: batched, bounded, timed, and dropped when the store is away.
 *
 * @module @hyperfrontend/server/lines
 */
export type { LineValues } from './open'
export type { LinesAnswer, LinesCall, LineShippingDeps, LineSink, ShipLinesOptions } from './ship'
export type { LineVariables } from './variables'
export { openLines } from './open'
export { shipLines } from './ship'
export { lineVariables } from './variables'
