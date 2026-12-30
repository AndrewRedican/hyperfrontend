import type { RunContext, ServiceClock } from '@hyperfrontend/server'
import type { IdentityDeps } from '@hyperfrontend/server/identity'
import type { Shield, ShieldConnectionDeps } from '@hyperfrontend/server/shield'
import type { AuditLog, JobQueue, KeyValueStore, MetadataStore } from '@hyperfrontend/server/store'
import type { BackupStore } from './backup/store'
import type { DataLayout } from './data-dir'
import type { ForgeValues } from './environment'
import type { GitRunner } from './git/run'
import type { AddressTransfers, Pool } from './git/slots'
import type { InstanceLease } from './instance'
import type { ForgeSettings, ResolvedLimits } from './settings'
import type { ShieldKind } from './shield'
import type { ForgeConventions } from './web/conventions'
import type { ForgeMarks } from './web/static'
import type { ForgeTheme } from './web/theme'

/** The stores, and what only their opener can do. */
export interface ForgeStores {
  /** Every document: the registry, profiles, tokens, refs, hooks, mirrors and counters. */
  readonly metadata: MetadataStore
  /** The record of every push, token and settings change. */
  readonly audit: AuditLog
  /** Rate limits, sessions, sign-in flows, the lease, egress counts and the schedules' memory. */
  readonly keyValue: KeyValueStore
  /** Webhook deliveries and mirror pushes. */
  readonly jobs: JobQueue
  /** Writes a consistent copy of the database to a new file. Absent, a backup set holds no database. */
  backup?(target: string): Promise<void>
  /** Closes the stores, after the listener has closed. */
  close(): Promise<void>
}

/** How a Forge instance is run: its settings, and every boundary a consumer or a spec may hand in. A member that is none of these is refused. */
export interface ForgeOptions {
  /** The immutable section: handed to the runner as the definition's `immutable`, sealed into a built service. */
  readonly settings: ForgeSettings
  /** The module the README render worker is started on, a `URL` or an absolute path, which calls `serveReadmeWorker` when `isReadmeWorker()`; without it every README is shown as text. */
  readonly readmeWorker?: URL | string
  /** Opens the stores; SQLite in `<data>/forge.db` when omitted. Any implementation of the four store interfaces of `@hyperfrontend/server` that takes documents of 4 MiB and job payloads of 64 KiB. */
  readonly openStores?: (directory: string, report: RunContext['report']) => ForgeStores
  /** Where backups go, in place of the environment's target. */
  readonly backupStore?: BackupStore
  /** The shield: a function that answers the consumer's own, called once at boot; `null` for none. Omitted, the variables `SHIELD_ORIGIN` and `SHIELD_KEY` choose a central shield or one in the process. */
  readonly shield?: ((report: RunContext['report']) => Shield) | null
  /** The transport and the clock of the connection to a central shield, when `shield` is omitted; the global `fetch` and the system clock when omitted. */
  readonly shieldConnection?: Omit<ShieldConnectionDeps, 'report'>
  /** The values of the tokens every rule of the pages reads; `DEFAULT_THEME` when omitted. A theme has every member: spread `DEFAULT_THEME` and replace what differs. */
  readonly theme?: ForgeTheme
  /** The instance's mark for the line at the top of every page, and its icon; a plain glyph when omitted. */
  readonly marks?: ForgeMarks
  /** How commits are classified and tags ordered: functions the consumer brings. Without them a commit has no class and tags are ordered by date. */
  readonly conventions?: ForgeConventions
  /** The HTTP function of the outbound calls Forge makes itself: webhooks, and the S3 store it builds from the environment; the global `fetch` when omitted. */
  readonly fetch?: typeof fetch
  /** How Git is started: the command and the arguments put before Git's own. `[FORGE_GIT]` when omitted. */
  readonly git?: readonly [string, ...string[]]
  /** The clock and the HTTP function of the sign-in; those of `@hyperfrontend/server` when omitted. */
  readonly identity?: IdentityDeps
  /** Wall time in milliseconds, also the rate limits' and the budgets' clock; `Date.now` when omitted. */
  readonly now?: () => number
  /** The platform the children are spawned for, which decides their environment and how they are ended; `process.platform` when omitted. */
  readonly platform?: NodeJS.Platform
  /** Ends a process and its descendants on Windows, settling once the attempt is over; `taskkill /T /F` when omitted. It has 2 s, then the child itself is killed. */
  readonly killTree?: (pid: number) => Promise<void>
}

/** The pools of Git children. */
export interface ForgePools {
  /** `info-refs`, `upload-pack`, `receive-pack` and `raw` of a large blob. */
  readonly transport: Pool
  /** Every Git call of a page, `raw` of a small blob, and the owner's creation and change of a repository. */
  readonly pages: Pool
  /** Mirrors, backups, maintenance and reconciliation, one call at a time. */
  readonly background: Pool
  /** The anonymous transfers in flight per address. */
  readonly transfers: AddressTransfers
}

/** Everything a running instance's parts share. */
export interface ForgeRuntime {
  /** The options the instance was defined with. */
  readonly options: ForgeOptions
  /** The settings. */
  readonly settings: ForgeSettings
  /** The tenant of every store call. */
  readonly tenant: string
  /** The limits, defaults filled in. */
  readonly limits: ResolvedLimits
  /** The environment's values. */
  readonly values: ForgeValues
  /** The data directory's layout. */
  readonly layout: DataLayout
  /** The stores. */
  readonly stores: ForgeStores
  /** The instance's id. */
  readonly instance: string
  /** The instance's lease. */
  readonly lease: InstanceLease
  /** The shield, or `null` for none. */
  readonly shield: Shield | null
  /** Which shield it is. */
  readonly shieldKind: ShieldKind
  /** The Git runner. */
  readonly git: GitRunner
  /** The pools of Git children. */
  readonly pools: ForgePools
  /** The timers. */
  readonly clock: ServiceClock
  /** Wall time in milliseconds. */
  readonly now: () => number
  /** The runner's report. */
  readonly report: RunContext['report']
  /** Aborts when the service is asked to stop. */
  readonly signal: AbortSignal
}
