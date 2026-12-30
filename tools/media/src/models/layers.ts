/** A layer of the service, as its corner label names it. */
export interface LayerName {
  /** What the layer is, set in capitals, such as `the runner`. */
  name: string
  /** The function that builds it, set in the mono face. */
  api: string
}

/** One exit code the runner can end the process with. */
export interface LayerExitCode {
  /** The code itself. */
  code: string
  /** What it tells a supervisor, in a few words. */
  note: string
  /** The tone its cell is drawn in. */
  tone: 'success' | 'warning' | 'danger'
}

/** Everything a scene tells the layers stage. */
export interface LayersConfig {
  /** The outermost layer: the process. */
  runner: LayerName
  /** The layer inside it that owns the socket. */
  listener: LayerName
  /** Names of the steps, in the order a request meets them. */
  steps: readonly string[]
  /** The caption under the steps. */
  stepsCaption: string
  /** What the runner checks before the start function runs. */
  bootChecks: readonly string[]
  /** The words in front of the boot checks. */
  bootCaption: string
  /** The codes the process can exit with, top to bottom. */
  exitCodes: readonly LayerExitCode[]
  /** The caption above the exit codes. */
  exitCaption: string
  /** The note beside the check at the way in. */
  refusalNote: string
  /** The note beside the timer on the way out. */
  boundNote: string
  /** The label beside the clock, inside the process but outside the listener. */
  schedules: string
  /** The label over the request entering the process. */
  request: string
  /** The label under the response leaving it. */
  response: string
}
