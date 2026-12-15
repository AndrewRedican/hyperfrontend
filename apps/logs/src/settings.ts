/** What a caller of the log service may do: a service that sends its lines, or the operator who reads them. */
export type CallerRole = 'writer' | 'operator'

/** One caller, known by its own key. */
export type CallerSettings = {
  /** The caller's name: a writer's is the name its lines are kept under. `[a-z0-9][a-z0-9-]{0,31}`. */
  readonly name: string
  /** The environment variable that holds the caller's key. */
  readonly variable: string
  /** What the caller may do. */
  readonly role: CallerRole
}

/** How much is kept. */
export type RetentionSettings = {
  /** How many days a line is kept. */
  readonly days: number
  /** How many lines are kept, every writer's together. Past it each writer keeps at most its equal share, its newest lines. */
  readonly lines: number
}

/** The structural settings the log service is built with. */
export type LogsSettings = {
  /** The tenant the callers act in. */
  readonly tenant: string
  /** Everyone who may call the service, each with its own key. */
  readonly callers: readonly CallerSettings[]
  /** How much is kept. */
  readonly retention: RetentionSettings
}
