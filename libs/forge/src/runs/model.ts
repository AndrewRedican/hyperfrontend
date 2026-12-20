/** Every document the service takes or answers carries the schema it is written in. */
export interface Wire {
  /** The schema the document is written in. */
  readonly schema: 1
}

/** What a task ended as. */
export type RunTaskOutcome = 'success' | 'failure' | 'skipped' | 'cancelled'

/** What an attempt, or a leg of one, ended as. `incomplete` is an end nobody reported in full. */
export type AttemptOutcome = 'success' | 'failure' | 'cancelled' | 'incomplete'

/** What started a run: the same five values a CI host names a run's trigger by. */
export type RunTrigger = 'push' | 'change' | 'manual' | 'schedule' | 'other'

/** One try of one run. */
export interface AttemptRef {
  /** The service's name for the CI host that ran it: a client is constructed with it, and a list answers it. */
  readonly host: string
  /** The CI host's id for the run. */
  readonly run: string
  /** Which try of the run, from 1. */
  readonly attempt: number
}

/** A change request a run is about. */
export interface ChangeLink {
  /** The host's name for the change request, as text. */
  readonly id: string
  /** Its title, or null where the writer did not know it. */
  readonly title: string | null
  /** The short name of the branch that holds the change; absent or null where the writer did not know it. */
  readonly branch?: string | null
}

/** What a run is. Written once per attempt; which attempt is in the path, never in the body. */
export interface RunHeader extends Wire {
  /** The commit the run's state belongs to. */
  readonly commit: string
  /** The full ref the run started for, or null. */
  readonly ref: string | null
  /** What started the run. */
  readonly trigger: RunTrigger
  /** The change request the run checks. */
  readonly change: ChangeLink | null
  /** The change request whose merge made the commit. */
  readonly merges: ChangeLink | null
  /** Who started the try, as the host names them. */
  readonly actor: string | null
  /** The first line of the commit's message. */
  readonly title: string | null
  /** The address of the run's page on its host. */
  readonly url: string | null
  /** A count the host shows for the run. For display, never an order. */
  readonly sequence: number | null
  /** When the try started, in milliseconds since the epoch, on the writer's clock. */
  readonly startedAt: number
}

/** What a plan or a run stood on. */
export interface Tested {
  /** The id of the tree the tasks ran on. */
  readonly tree: string
  /** The head commit of the change request, or null on any other run. */
  readonly head: string | null
  /** The commit of the base branch the head was merged into, or null. */
  readonly base: string | null
  /** The host's merge of the head into the base, or null. */
  readonly merge: string | null
}

/** Where an inherited task really ran. */
export interface Origin {
  /** The attempt it ran in, or null for a run on a developer's machine. */
  readonly ref: AttemptRef | null
  /** The commit that run was for, or null. */
  readonly commit: string | null
  /** The address of that run's page, or null. */
  readonly url: string | null
  /** The id of the tree the task ran on. */
  readonly tree: string
  /** The Node.js release the task ran on, as `process.version` names it. */
  readonly node: string
  /** When the task really ended, in milliseconds since the epoch. */
  readonly endedAt: number
}

/** Why a task is in a plan. The rule is the producer's own word, as text: this package knows no list of them. */
export interface PlanReason {
  /** The rule that fired, in its producer's word. */
  readonly rule: string
  /** The changed file the reason starts from, or null. */
  readonly file: string | null
  /** The edges followed, or the tasks named, as ids. */
  readonly path: readonly string[]
  /** One sentence for a reader. */
  readonly message: string
}

/** One task of a plan. */
export interface RunTask {
  /** The task's id, unique in the plan. */
  readonly id: string
  /** The target the task runs. */
  readonly target: string
  /** The ids of the tasks it waits for. */
  readonly needs: readonly string[]
  /** How much of a machine it takes. */
  readonly weight: 'light' | 'heavy'
  /** The first reasons, at most five. */
  readonly reasons: readonly PlanReason[]
  /** How many more reasons the plan gave. */
  readonly reasonsOmitted: number
  /** Where the task really ran, when the plan takes its result from an earlier run; null for a task that runs. */
  readonly inherited: Origin | null
}

/** The tasks of one project on one leg, in the order they run. */
export interface RunChain {
  /** The project the tasks are of. */
  readonly project: string
  /** The leg the chain runs on. */
  readonly leg: string
  /** Where the chain stands in the leg's schedule. */
  readonly order: number
  /** The chain's tasks, in the order they run. */
  readonly tasks: readonly RunTask[]
}

/** A task a plan left out, with why. */
export interface SkippedTask {
  /** The task's id. */
  readonly task: string
  /** The first reasons, at most five. */
  readonly reasons: readonly PlanReason[]
  /** How many more reasons the plan gave. */
  readonly reasonsOmitted: number
}

/** The plan of an attempt: every task, without its command and environment. */
export interface RunPlan extends Wire {
  /** What the plan was compared against. */
  readonly base: string
  /** What the plan was made for, or null. */
  readonly head: string | null
  /** Whether the plan holds what a change reaches, or everything. */
  readonly mode: 'affected' | 'all'
  /** Whether the plan publishes. Only a main run's does. */
  readonly main: boolean
  /** The legs of the plan, in plan order. */
  readonly legs: readonly string[]
  /** The chains, in scheduling order. */
  readonly chains: readonly RunChain[]
  /** The tasks the plan left out. */
  readonly skipped: readonly SkippedTask[]
  /** What the plan stood on, or null. */
  readonly tested: Tested | null
}

/** A leg that started. */
export interface RunningLegReport extends Wire {
  /** The leg's name, one of the plan's. */
  readonly leg: string
  /** Always `running`. */
  readonly state: 'running'
  /** When the leg started. */
  readonly startedAt: number
  /** The Node.js release the leg runs on. */
  readonly node: string
  /** What the leg stands on, or null. */
  readonly tested: Tested | null
  /** The address of the page of the job that runs the leg; absent or null where the writer did not know it. */
  readonly url?: string | null
}

/** A leg that ended. */
export interface EndedLegReport extends Wire {
  /** The leg's name, one of the plan's. */
  readonly leg: string
  /** Always `ended`. */
  readonly state: 'ended'
  /** When the leg started. */
  readonly startedAt: number
  /** When the leg ended. */
  readonly endedAt: number
  /** Whether the leg reached its end by itself. False for one settled after it was stopped. */
  readonly complete: boolean
  /** The Node.js release the leg ran on. */
  readonly node: string
  /** What the leg stood on, or null. */
  readonly tested: Tested | null
  /** The address of the page of the job that ran the leg; absent or null where the writer did not know it. */
  readonly url?: string | null
}

/** What a leg's job says of the leg: that it started, or how it ended. */
export type LegReport = RunningLegReport | EndedLegReport

/** A task that started. */
export interface RunningTaskReport {
  /** The task's id, one of the leg's in the plan. */
  readonly id: string
  /** Always `running`. */
  readonly state: 'running'
  /** When the task started. */
  readonly startedAt: number
}

/** A task that ended. */
export interface EndedTaskReport {
  /** The task's id, one of the leg's in the plan. */
  readonly id: string
  /** Always `ended`. */
  readonly state: 'ended'
  /** What the task ended as. */
  readonly outcome: RunTaskOutcome
  /** The exit code of the task's process, or null where none ran. */
  readonly exitCode: number | null
  /** Why it was skipped or cancelled, in the pipeline's own words. Never a task's output. */
  readonly detail: string | null
  /** When the task started, or null for one that never did. */
  readonly startedAt: number | null
  /** When the task ended, or null for one that never ran. */
  readonly endedAt: number | null
  /** Where the task really ran, when its result is an earlier run's; null for a task that ran here. */
  readonly inherited: Origin | null
  /** What a test task measured of its project, from the merged report its runner wrote; absent or null for any other task. */
  readonly coverage?: CoverageTotals | null
  /** The tests that passed close to their time limit, the highest share of the limit first; absent or null where none did. */
  readonly nearLimit?: readonly NearLimitEntry[] | null
}

/** A test that passed close to its time limit. */
export interface NearLimitEntry {
  /** The spec file it is in, or null where the runner did not name one. */
  readonly file: string | null
  /** The test's name, or null for the file as a whole. */
  readonly test: string | null
  /** How long it took, in milliseconds. */
  readonly durationMs: number
  /** The limit it ran under, in milliseconds. */
  readonly limitMs: number
}

/** Lines, branches or functions: how many a run executed of how many there are. */
export interface CoverageCount {
  /** How many the run executed. */
  readonly covered: number
  /** How many there are. */
  readonly total: number
}

/** What a test task measured of its project, from the merged report its runner wrote. */
export interface CoverageTotals {
  /** The lines. */
  readonly lines: CoverageCount
  /** The branches. */
  readonly branches: CoverageCount
  /** The functions. */
  readonly functions: CoverageCount
}

/** A project's newest coverage on one leg, and the main attempt it is from. */
export interface ProjectCoverage {
  /** The leg the coverage was measured on. */
  readonly leg: string
  /** What the test task measured. */
  readonly totals: CoverageTotals
  /** The main attempt the test task ran in. */
  readonly ref: AttemptRef
  /** The commit that attempt was for. */
  readonly commit: string
  /** When the test task ended. */
  readonly endedAt: number
}

/** What is said of one task: that it started, or how it ended. */
export type TaskReport = RunningTaskReport | EndedTaskReport

/** The reports of some tasks of one leg, as one write carries them. */
export interface TaskReports extends Wire {
  /** The reports, each applied by itself. */
  readonly tasks: readonly TaskReport[]
}

/** A phase that started. */
export interface RunningPhaseReport extends Wire {
  /** The phase's name, one the service lists for the repository. */
  readonly phase: string
  /** Always `running`. */
  readonly state: 'running'
  /** When the phase started. */
  readonly startedAt: number
  /** The address of the page of the phase's job; absent or null where the writer did not know it. */
  readonly url?: string | null
}

/** A phase that ended. */
export interface EndedPhaseReport extends Wire {
  /** The phase's name, one the service lists for the repository. */
  readonly phase: string
  /** Always `ended`. */
  readonly state: 'ended'
  /** What the phase ended as. */
  readonly outcome: 'success' | 'failure' | 'cancelled'
  /** When the phase started, or null where only its end is known. */
  readonly startedAt: number | null
  /** When the phase ended. */
  readonly endedAt: number
  /** The address of the page of the phase's job; absent or null where the writer did not know it. */
  readonly url?: string | null
}

/** A job of the run that is not a leg: the plan, a check, the tags, the release. */
export type PhaseReport = RunningPhaseReport | EndedPhaseReport

/** What ends an attempt, sent by the job that always runs. */
export interface AttemptEnd extends Wire {
  /** What the run ended as outside its tasks: a job that failed before or beside them counts here. */
  readonly outcome: 'success' | 'failure' | 'cancelled'
  /** What the host itself says each planned leg's job ended as. Null where the host cannot be asked. */
  readonly legs: Readonly<Record<string, 'success' | 'failure' | 'cancelled'>> | null
}

/** What the service answers a write with. */
export interface WriteAnswer extends Wire {
  /** Whether the write changed anything. False is no refusal and no conflict: a write sent twice changes nothing the second time. */
  readonly applied: boolean
  /** What the write contradicted, by name. Empty for a write that contradicted nothing. */
  readonly conflicts: readonly string[]
}

/** Why the service refused a write. A writer acts on the code, never on the status alone. */
export type WriteRefusalCode =
  | 'scope'
  | 'binding'
  | 'attempt-unknown'
  | 'plan-unknown'
  | 'leg-unknown'
  | 'attempt-differs'
  | 'plan-differs'
  | 'graph-differs'
  | 'invalid'
  | 'schema-unknown'
  | 'too-large'

/** What the service answers a refused write with, beside a status of 403, 409, 413 or 422. */
export interface WriteRefusal extends Wire {
  /** Why the write was refused. */
  readonly code: WriteRefusalCode
  /** The member of the body that failed its check, as a path such as `tasks[3].id`; empty for a body that is no object; null where no member failed. */
  readonly member: string | null
}

/** The mark of a thing that was reported ended in two ways. */
export interface ConflictMark {
  /** Whether reports contradicted each other. A conflict is never cleared, and reads as a failure. */
  readonly conflict: boolean
}

/**
 * A task as a reader sees it. `conflict` marks a task that was reported ended in two ways. In every answer such a task
 * has the outcome `failure` and no origin, whatever its first report said; its other members are the first report's.
 */
export type TaskState = TaskReport & ConflictMark

/** An ended task as a reader sees it. */
export type EndedTaskState = EndedTaskReport & ConflictMark

/** What the service works out of a leg's reports. */
export interface LegReading {
  /** Null while it runs. */
  readonly outcome: AttemptOutcome | null
  /** The earlier attempt whose state this is, when this attempt did not run the leg. */
  readonly carriedFrom: number | null
  /** Set when reports of the leg contradicted each other. It reads as not complete. */
  readonly conflict: boolean
}

/** A leg as a reader sees it. */
export type LegState = LegReport & LegReading

/** An ended leg as a reader sees it. */
export type EndedLegState = EndedLegReport & LegReading

/** The little of a plan a page needs before it reads the plan. */
export interface PlannedSummary {
  /** Whether the plan holds what a change reaches, or everything. */
  readonly mode: 'affected' | 'all'
  /** Whether the plan publishes. */
  readonly main: boolean
  /** The legs of the plan, in plan order. */
  readonly legs: readonly string[]
  /** How many chains the plan has. */
  readonly chains: number
  /** How many tasks the plan has. */
  readonly tasks: number
}

/** One attempt, without its plan. */
export interface AttemptState extends Wire {
  /** Which try of which run this is. */
  readonly ref: AttemptRef
  /** What the run is, as its first writer said. */
  readonly header: RunHeader
  /** Which kind of writer wrote it. From the writer's credential, never from a body. */
  readonly kind: 'main' | 'change'
  /** How far the attempt is. `abandoned` is an attempt that went silent without an end. */
  readonly status: 'opened' | 'planned' | 'running' | 'ended' | 'abandoned'
  /** Null until the attempt ended or was abandoned. */
  readonly outcome: AttemptOutcome | null
  /** The little of the plan a page needs before it reads the plan, or null before the plan is written. */
  readonly planned: PlannedSummary | null
  /** Every leg of the plan that has a report, own or carried, in plan order. */
  readonly legs: readonly LegState[]
  /** Every task that has started or ended, by leg, in plan order. */
  readonly tasks: Readonly<Record<string, readonly TaskState[]>>
  /** Every phase that has a report. */
  readonly phases: readonly PhaseReport[]
  /** What ended the attempt, or null while nothing has. */
  readonly end: AttemptEnd | null
  /** Set when the end was contradicted, or something was written after it. The attempt's outcome is then `failure`. */
  readonly conflict: boolean
  /** When the service first heard of the run, on the service's clock. */
  readonly runReceivedAt: number
  /** When the service first heard of this attempt, on the service's clock. */
  readonly receivedAt: number
  /** When the attempt last changed, on the service's clock. */
  readonly updatedAt: number
}

/** The little a list needs of one attempt of a run. */
export interface AttemptSummary {
  /** Which try of the run. */
  readonly attempt: number
  /** How far the attempt is. */
  readonly status: AttemptState['status']
  /** Null until the attempt ended or was abandoned. */
  readonly outcome: AttemptOutcome | null
  /** When the try started, as its header says. */
  readonly startedAt: number
  /** When the attempt ended, or null. */
  readonly endedAt: number | null
  /** Who started the try. */
  readonly actor: string | null
  /** The legs the attempt ran itself. */
  readonly executed: readonly string[]
}

/** One run in a list: its newest attempt, and the little a list needs of each. */
export interface RunSummary {
  /** The newest attempt. */
  readonly ref: AttemptRef
  /** What the run is, as the newest attempt's first writer said. */
  readonly header: RunHeader
  /** Which kind of writer wrote it. */
  readonly kind: 'main' | 'change'
  /** How far the newest attempt is. */
  readonly status: AttemptState['status']
  /** Null until the newest attempt ended or was abandoned. */
  readonly outcome: AttemptOutcome | null
  /** The little of the newest attempt's plan a list needs, or null before the plan is written. */
  readonly planned: AttemptState['planned']
  /** How many tasks of the newest attempt have ended. */
  readonly tasksEnded: number
  /** When the newest attempt ended, or null. */
  readonly endedAt: number | null
  /** When the service first heard of the run, on the service's clock. */
  readonly runReceivedAt: number
  /** Every attempt the service holds, lowest first. */
  readonly attempts: readonly AttemptSummary[]
}

/** One ended leg's results: what a later run stands on. */
export interface LegResults extends Wire {
  /** The attempt that ran the leg, which for a carried leg is the earlier one. */
  readonly ref: AttemptRef
  /** The commit that attempt was for. */
  readonly commit: string
  /** The leg, as it ended. */
  readonly leg: EndedLegState
  /** Every task of the leg that ended. */
  readonly tasks: readonly EndedTaskState[]
}

/** Whether a project's newest main run passed. */
export interface ProjectStatus extends Wire {
  /** The project's name. */
  readonly project: string
  /** `unknown` when no run the service holds says anything of the project. */
  readonly status: 'passing' | 'failing' | 'unknown'
  /** The main attempt the status is from: an ended one for `passing`; for `failing`, possibly one still running. */
  readonly ref: AttemptRef | null
  /** The commit that attempt was for, or null. */
  readonly commit: string | null
  /** When that attempt ended, or null. */
  readonly endedAt: number | null
  /** The project's newest coverage on the repository's coverage leg; absent or null where none is held. */
  readonly coverage?: ProjectCoverage | null
}

/** The graph a main run planned from. The body is its producer's and its reader's; this package does not look inside. */
export interface GraphDocument extends Wire {
  /** The commit the graph was read at. */
  readonly commit: string
  /** When the graph was written, on its producer's clock. */
  readonly generatedAt: number
  /** The graph itself, in its producer's own shape. */
  readonly body: unknown
}

/** One page of a list of runs, as the service answers it. */
export interface RunList extends Wire {
  /** The runs, newest first by when the service first heard of each. */
  readonly runs: readonly RunSummary[]
  /** What to ask the next page with. Opaque, and null on the last page. */
  readonly next: string | null
}

/** Which of the commits asked about a main run published a plan for, as the service answers it. */
export interface PlannedCommits extends Wire {
  /** Those commits, in the order asked. */
  readonly planned: readonly string[]
}

/** The legs of an attempt, as the service answers them. */
export interface LegList extends Wire {
  /** The legs, own and carried, in plan order. */
  readonly legs: readonly LegState[]
}

/** A run the host has queued and that has not opened an attempt yet. */
export interface QueuedRun {
  /** The attempt the run will open. */
  readonly ref: AttemptRef
  /** The commit the run is for. */
  readonly commit: string
  /** The short name of the branch the run is for, or null where the host names none. */
  readonly branch: string | null
  /** The change request the run checks, or null. */
  readonly change: ChangeLink | null
  /** What started the run. */
  readonly trigger: RunTrigger
  /** The workflow's file, as the host names it. */
  readonly workflow: string
  /** The address of the run's page on its host, or null. */
  readonly url: string | null
  /** Who started the try, as the host names them. */
  readonly actor: string | null
  /** When the host queued the try, in milliseconds since the epoch, on the host's clock. */
  readonly queuedAt: number
}

/** The runs the host has queued that have not opened an attempt yet, as the service answers them. */
export interface QueuedRuns extends Wire {
  /** The queued runs, newest first. */
  readonly runs: readonly QueuedRun[]
}
