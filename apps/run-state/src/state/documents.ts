import type {
  AttemptEnd,
  GraphDocument,
  LegReport,
  PhaseReport,
  PlannedSummary,
  ProjectCoverage,
  ProjectStatus,
  RunHeader,
  TaskReport,
} from '@hyperfrontend/forge/runs'
import type { JsonValue } from '@hyperfrontend/server'

/** The collections of the metadata store the service keeps its documents in. */
export type CollectionName =
  | 'runs'
  | 'attempts'
  | 'plans'
  | 'tasks'
  | 'by-time'
  | 'by-commit'
  | 'by-change'
  | 'planned'
  | 'status'
  | 'coverage'
  | 'graph'
  | 'queued'
  | 'completed'

/** A run: when the service first heard of it, which kind of writer opened it, and the attempts it was told of. */
export interface StoredRun {
  /** When the service first heard of the run, on the service's clock. */
  readonly runReceivedAt: number
  /** The kind of the writer that opened the run. */
  readonly kind: 'main' | 'change'
  /** Every attempt a write named, lowest first. An attempt is listed before its own document is written. */
  readonly attempts: readonly number[]
}

/** What an index, a planned commit, a status and the graph keep of the attempt they are from. */
export interface StoredOrigin {
  /** The service's name for the CI host. */
  readonly host: string
  /** The CI host's id for the run. */
  readonly run: string
  /** Which try of the run. */
  readonly attempt: number
  /** When the service first heard of that run. */
  readonly runReceivedAt: number
}

/** What the ended tasks of one leg come to, kept with the leg so that a list needs no task document. */
export interface Tally {
  /** How many tasks of the leg have ended. */
  readonly ended: number
  /** Whether a task of the leg failed or was skipped. */
  readonly failure: boolean
  /** Whether a task of the leg was cancelled. */
  readonly cancelled: boolean
  /** Whether a task of the leg was reported ended in two ways. */
  readonly conflict: boolean
}

/** A thing that holds at most one end: its mark, and the first report that contradicted what it holds, which is never served. */
export interface Contradictable {
  /** Whether reports contradicted each other. Never cleared. */
  readonly conflict: boolean
  /** The first report that contradicted, for whoever investigates. */
  readonly contradiction: JsonValue | null
}

/** A leg of an attempt. */
export interface StoredLeg extends Contradictable {
  /** The leg's report: that it started, or how it ended. */
  readonly report: LegReport
  /** What its ended tasks come to. */
  readonly tally: Tally
}

/** A phase of an attempt. */
export interface StoredPhase extends Contradictable {
  /** The phase's report. */
  readonly report: PhaseReport
}

/** What an attempt keeps of its plan. */
export interface StoredPlanMark {
  /** The SHA-256 of the plan's canonical JSON, in hexadecimal. */
  readonly digest: string
  /** The little of the plan a page needs. */
  readonly summary: PlannedSummary
  /** How many tasks the plan has on each leg. */
  readonly tasks: Readonly<Record<string, number>>
}

/** An attempt, without its plan and its tasks. */
export interface StoredAttempt extends Contradictable {
  /** What the run is, as the first writer said. */
  readonly header: RunHeader
  /** The kind of the writer that opened it. */
  readonly kind: 'main' | 'change'
  /** When the service first heard of the run. */
  readonly runReceivedAt: number
  /** When the service first heard of the attempt. */
  readonly receivedAt: number
  /** When the attempt last changed. */
  readonly updatedAt: number
  /** When the service received the attempt's end, or null. */
  readonly endedAt: number | null
  /** What it keeps of its plan, or null before the plan is written. */
  readonly plan: StoredPlanMark | null
  /** Its legs, by name. */
  readonly legs: Readonly<Record<string, StoredLeg>>
  /** Its phases, by name. */
  readonly phases: Readonly<Record<string, StoredPhase>>
  /** What ended it, or null. */
  readonly end: AttemptEnd | null
}

/** A task of a leg. */
export interface StoredTask extends Contradictable {
  /** The task's report: that it started, or how it ended. */
  readonly report: TaskReport
}

/** The tasks of one leg of one attempt. A list, since a task's id may be any visible text. */
export interface StoredTasks {
  /** Every task that has a report, in the order the first report of each arrived. */
  readonly tasks: readonly StoredTask[]
}

/** A project's status, with the attempt it is from. */
export interface StoredStatus {
  /** The status as a reader is answered it. */
  readonly status: ProjectStatus
  /** The attempt the status is from. */
  readonly origin: StoredOrigin
}

/** The graph, with the attempt that wrote it. */
export interface StoredGraph {
  /** The document as a reader is answered it. */
  readonly document: GraphDocument
  /** The attempt that wrote it. */
  readonly origin: StoredOrigin
}

/** A project's newest coverage on one leg, under `<leg>/<project>`. */
export interface StoredCoverage {
  /** The coverage as a reader is answered it. */
  readonly coverage: ProjectCoverage
  /** The attempt the coverage is from. */
  readonly origin: StoredOrigin
}

/** A run the host said ended, under `<host>/<run>/<attempt>`, held so that its queued run is not stored again by a delivery that came late. */
export interface StoredCompleted {
  /** When the service was told, on the service's clock. */
  readonly completedAt: number
}
