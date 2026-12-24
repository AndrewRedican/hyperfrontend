import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** Every bound a document of the run-state service is held to. Sizes are bytes of JSON text; times are milliseconds. */
export interface RunBounds {
  /** The most a run's header may weigh. */
  readonly headerBytes: number
  /** The most a leg's report may weigh. */
  readonly legReportBytes: number
  /** The most a phase's report may weigh. */
  readonly phaseReportBytes: number
  /** The most an attempt's end may weigh. */
  readonly endBytes: number
  /** The most a plan may weigh. */
  readonly planBytes: number
  /** The most one write of task reports may weigh: a writer cuts its batches by this, not by their count. */
  readonly taskReportsBytes: number
  /** The most a graph document may weigh. */
  readonly graphBytes: number
  /** How many legs a plan may have. */
  readonly planLegs: number
  /** How many tasks a plan may have on one leg. */
  readonly legTasks: number
  /** How many tasks a plan may have in all. */
  readonly planTasks: number
  /** How many tasks a plan may leave out. */
  readonly skippedTasks: number
  /** How many reasons a task carries. */
  readonly taskReasons: number
  /** How many tasks a task may wait for. */
  readonly taskNeeds: number
  /** How many reports one write of task reports may carry. */
  readonly taskReports: number
  /** How many phases an attempt may have. */
  readonly phases: number
  /** How many tests that passed close to their time limit one task's report may list. */
  readonly nearLimitEntries: number
  /** How many queued runs a list of them may hold. */
  readonly queuedRuns: number
  /** How far ahead of the checker's clock a time may be. */
  readonly aheadMs: number
  /** How far before the attempt a time may be. */
  readonly behindMs: number
  /** How far before the run the end of an inherited task may be: as long as a recorded success stands as a proof, and an hour for two clocks. */
  readonly originBehindMs: number
}

/**
 * The bounds every writer, reader and implementation of the run-state service holds a document to.
 */
export const RUN_BOUNDS: RunBounds = /*#__PURE__*/ freeze({
  headerBytes: 8192,
  legReportBytes: 8192,
  phaseReportBytes: 8192,
  endBytes: 8192,
  planBytes: 4194304,
  taskReportsBytes: 524288,
  graphBytes: 8388608,
  planLegs: 8,
  legTasks: 2000,
  planTasks: 6000,
  skippedTasks: 5000,
  taskReasons: 5,
  taskNeeds: 64,
  taskReports: 500,
  phases: 16,
  nearLimitEntries: 20,
  queuedRuns: 100,
  aheadMs: 300000,
  behindMs: 86400000,
  originBehindMs: 608400000,
})
