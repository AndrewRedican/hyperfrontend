import type { ReasonCertainty, ReasonKind } from '@hyperfrontend/server/shield'

/** What a caller of the shield may do: a service that reads the list and reports offences, or the operator who decides by hand. */
export type CallerRole = 'consumer' | 'operator'

/** One caller, known by its own key. */
export type CallerSettings = {
  /** The caller's name: a consumer's is the service name its offences are recorded under. `[a-z0-9][a-z0-9-]{0,31}`. */
  readonly name: string
  /** The environment variable that holds the caller's key. */
  readonly variable: string
  /** What the caller may do. */
  readonly role: CallerRole
}

/** A range the settings call kin: one of ours, or one our traffic may come from, so an offence from it only ever gets a window. */
export type KinRange = {
  /** The range, `203.0.113.0/24`. */
  readonly range: string
  /** Why it is kin, in a few words. */
  readonly why: string
}

/** Where the kin ranges come from. */
export type KinSettings = {
  /** Ranges the settings list. */
  readonly ranges: readonly KinRange[]
  /** GitHub's published ranges: its API origin and the groups of its meta document that are kin; `null` reads none. */
  readonly github: GithubMetaSettings | null
}

/** Which of GitHub's published ranges are kin. */
export type GithubMetaSettings = {
  /** GitHub's API origin, `https://api.github.com`, under which its meta document is read. */
  readonly api: string
  /** The groups of it read, `actions`, `hooks`, `api`, `web`, `git`. */
  readonly groups: readonly string[]
}

/** One public service whose edge rules the shield writes. */
export type EdgeTarget = {
  /** The service's name, for the log. */
  readonly name: string
  /** The platform's id of the service. */
  readonly serviceId: string
}

/** Where the shield pushes its IPv4 exclusions, so an excluded client is refused before it reaches a service. */
export type EdgeSettings = {
  /** The platform's GraphQL endpoint. */
  readonly api: string
  /** The platform's id of the environment the services run in. */
  readonly environmentId: string
  /** The services whose edge rules the shield writes. */
  readonly targets: readonly EdgeTarget[]
  /** How many edge rules the plan allows one service. The shield takes at most two and leaves the rest to rules of others. */
  readonly ruleAllowance: number
  /** The most calls the shield makes to the platform's API in an hour, kept under what the platform allows the token. A service is counted as two, its read and its write. */
  readonly callsPerHour: number
}

/** The structural settings the shield is built with. */
export type ShieldSettings = {
  /** The tenant the shield keeps its documents and its audit log under. */
  readonly tenant: string
  /** Everyone who may call the shield, each with its own key. */
  readonly callers: readonly CallerSettings[]
  /** Reasons of the shield's own, beside the kernel's. */
  readonly reasons: readonly OwnReason[]
  /** Where the kin ranges come from. */
  readonly kin: KinSettings
  /** Where the IPv4 exclusions are pushed; `null` pushes them nowhere. */
  readonly edge: EdgeSettings | null
}

/** A reason of the shield's own, as the settings write it: the shape of the kernel's `ExclusionReason`, in JSON. */
export type OwnReason = {
  /** The stable code. */
  readonly code: string
  /** What the reason is given for. */
  readonly kind: ReasonKind
  /** The fragment of a sentence that begins with what the client did. */
  readonly title: string
  /** Why it excludes, allows, lifts or ignores. */
  readonly description: string
  /** For an exclusion, how sure it is; `null` otherwise. */
  readonly certainty: ReasonCertainty | null
  /** For an exclusion, the length of its window, in milliseconds; `null` otherwise. */
  readonly windowMs: number | null
  /** For an exclusion that takes repeated offences, how many within how long; `null` otherwise. */
  readonly after: OwnThreshold | null
}

/** How many offences of a reason of the shield's own, within how long, it takes before the reason excludes. */
export type OwnThreshold = {
  /** How many offences. */
  readonly count: number
  /** Within how long, in milliseconds. */
  readonly withinMs: number
}
