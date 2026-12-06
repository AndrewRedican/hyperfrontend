import type {
  AttemptEnd,
  AttemptRef,
  AttemptState,
  GraphDocument,
  LegReport,
  LegResults,
  LegState,
  PhaseReport,
  ProjectStatus,
  RunHeader,
  RunPlan,
  RunSummary,
  TaskReport,
} from './model'

/** The writes of one run. Each is safe to send twice. */
export interface RunStatusWriter {
  /** Says what a run is: the first write of an attempt. */
  open(ref: AttemptRef, header: RunHeader): Promise<void>
  /** Writes the plan of an attempt, once. */
  plan(ref: AttemptRef, plan: RunPlan): Promise<void>
  /** Says a leg started, or how it ended. */
  leg(ref: AttemptRef, report: LegReport): Promise<void>
  /** Says which tasks of a leg started and how others ended. */
  tasks(ref: AttemptRef, leg: string, reports: readonly TaskReport[]): Promise<void>
  /** Says a job that is no leg started, or how it ended. */
  phase(ref: AttemptRef, report: PhaseReport): Promise<void>
  /** Ends an attempt: the last write, sent by the job that always runs. */
  close(ref: AttemptRef, end: AttemptEnd): Promise<void>
}

/** The state of a run while it goes: written as it goes, asked a few questions and read whole. */
export interface RunStatus {
  /** Null where the caller holds no credential that may write: a fork's run, a job that may not ask for a token, a developer's machine. */
  readonly write: RunStatusWriter | null
  /** One attempt, without its plan. */
  attempt(ref: AttemptRef): Promise<AttemptState | null>
  /** The plan of an attempt, which never changes once written. */
  plan(ref: AttemptRef): Promise<RunPlan | null>
  /** Of the given commits, those a main run published a plan for, in the order given. */
  planned(commits: readonly string[]): Promise<readonly string[]>
  /** The legs of an attempt, own and carried, in plan order. */
  legs(ref: AttemptRef): Promise<readonly LegState[]>
  /** Whether a project's newest main run passed. */
  project(name: string): Promise<ProjectStatus>
}

/** Which runs a list is asked for. A commit, a change request and a kind may not be combined with each other. */
export interface RunQuery {
  /** Only runs for this commit. */
  readonly commit?: string
  /** Only runs that check this change request, by its id. */
  readonly change?: string
  /** Only runs of this kind of writer. */
  readonly kind?: 'main' | 'change'
  /** What an earlier page answered as `next`. */
  readonly after?: string
  /** How many runs a page holds at most. */
  readonly limit?: number
}

/** One page of a list of runs. */
export interface RunPage {
  /** The runs, newest first by when the service first heard of each. */
  readonly runs: readonly RunSummary[]
  /** What to ask the next page with. Opaque, and null on the last page. */
  readonly next: string | null
}

/** The same state, kept: the record of a run. */
export interface RunRecords {
  /** Runs, newest first by when the service first heard of each. `next` is opaque, and null on the last page. */
  runs(query: RunQuery): Promise<RunPage>
  /** One ended leg's results, own or carried, or null while the leg has not ended. */
  results(ref: AttemptRef, leg: string): Promise<LegResults | null>
  /** The graph the newest main run planned from, or null where none is held. */
  graph(): Promise<GraphDocument | null>
  /** Null where the caller may not write. */
  readonly putGraph: ((ref: AttemptRef, document: GraphDocument) => Promise<void>) | null
}

/** One thing a host shows beside a commit. */
export interface SinkItem {
  /** The commit the item is shown beside. */
  readonly commit: string
  /** The item's name, which with the commit says which item it is. */
  readonly name: string
  /** What the item shows. */
  readonly state: 'running' | 'success' | 'failure' | 'cancelled'
  /** One line for a reader. */
  readonly title: string
  /** Markdown. A sink shortens or drops what its host cannot hold. Nothing reads it back. */
  readonly body: string
  /** Where the item links to, or null. */
  readonly url: string | null
  /** What an earlier `show` of the same item answered, when the caller kept it. */
  readonly handle?: string
}

/** A provider's display of a run's state. */
export interface RunSink {
  /**
   * Shows or rewrites the item, and answers a handle that finds it again from another process.
   * Showing the state an item already has is not an error. A rejection of kind `refused` means the caller
   * stops using the sink for the run; any other costs that one call.
   */
  show(item: SinkItem): Promise<string>
}
