/** One timeout of the stop, drawn as a bar from the moment the stop begins. */
export interface RunnerBar {
  /** The option that sets it, set in the mono face, or a plain name when no option does. */
  name: string
  /** What happens within it, in a few words. */
  note: string
  /** Where the bar starts, as a share of the longest bar; 0 when omitted, the moment the stop begins. */
  from?: number
  /** Where the bar ends, as a share of the longest bar; the figure shows order, never values. */
  share: number
  /** Whether the bar belongs to the supervisor rather than the service, drawn dashed. */
  outside?: boolean
}

/** The exit codes the figure names, each where it comes from. */
export interface RunnerExits {
  /** The code of a deployment check that fails. */
  boot: string
  /** The code of a start function that fails. */
  start: string
  /** The code of a clean stop. */
  clean: string
}

/** Everything a scene tells the runner stage. */
export interface RunnerConfig {
  /** What the runner checks before the start function runs. */
  checks: readonly string[]
  /** The caption over the deployment checks. */
  checksCaption: string
  /** The label of the start function's pane. */
  start: string
  /** The line printed once the start function has finished. */
  started: string
  /** The label of the running span. */
  running: string
  /** What can begin a stop. */
  causes: string
  /** The label of the stopping span. */
  stopping: string
  /** The exit codes. */
  exits: RunnerExits
  /** The caption over the exit code. */
  exitCaption: string
  /** The note at the moment the stop begins, on the zoomed timeline. */
  stopNote: string
  /** The timeouts of the stop, shortest first. */
  bars: readonly RunnerBar[]
}
