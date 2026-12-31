/** A count of requests one subject may make, refilled over a period. */
export type BudgetSettings = {
  /** How many requests per `perMs`. */
  readonly limit: number
  /** The period, in milliseconds. */
  readonly perMs: number
  /** How many at once after a pause; `limit` when omitted. */
  readonly burst?: number
}

/** How long what a visitor sent is kept. */
export type RetentionSettings = {
  /** How many days a rating is kept. */
  readonly ratingsDays: number
  /** How many days a report is kept. */
  readonly reportsDays: number
  /** How many days a report keeps the contact address its visitor gave; the report itself stays until `reportsDays`. */
  readonly contactDays: number
}

/** The most records held: past it a submission is refused rather than any record dropped. */
export type CapacitySettings = {
  /** The most ratings. */
  readonly ratings: number
  /** The most reports. */
  readonly reports: number
}

/** The counts every submission is held to. */
export type LimitSettings = {
  /** Every submission of one address, or one IPv6 /64. */
  readonly perAddress: BudgetSettings
  /** The reports of one address, which carry text and so cost more to read. */
  readonly reportsPerAddress: BudgetSettings
  /** Every submission of everyone together, which bounds what a flood from many addresses adds. */
  readonly overall: BudgetSettings
}

/** The structural settings the feedback service is built with. */
export type FeedbackSettings = {
  /** The tenant the records are kept under. */
  readonly tenant: string
  /** The environment variable that holds the operator's key. */
  readonly operatorVariable: string
  /**
   * The sections of the website a surface may name: a surface is one of them or a path below one. `/` names the home page alone, never
   * every path.
   */
  readonly surfaces: readonly string[]
  /** How long what is sent is kept. */
  readonly retention: RetentionSettings
  /** The most records held. */
  readonly capacity: CapacitySettings
  /** The counts submissions are held to. */
  readonly limits: LimitSettings
}
