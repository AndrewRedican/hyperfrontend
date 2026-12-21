import type { RepositoryAddress } from './address/types'
import type { HostFetch } from './host-environment'

/** The change request a run checks, as the host handed it to the run when the run started. */
export interface ChangeRun {
  /** The host's name for the change request, as text. */
  readonly id: string
  /** The head commit of the change request. */
  readonly head: string
  /** The short name of the branch that holds the change. */
  readonly headBranch: string
  /** The short name of the branch the change is proposed to. */
  readonly baseBranch: string
  /** Whether the head is in another repository than the base. */
  readonly fork: boolean
  /** The labels as the host handed them when the run started. Null where it hands none. */
  readonly labels: readonly string[] | null
  /** What the host checked out: the head itself, or its merge into the base, whose two parents are the base and the head. */
  readonly checkout: 'head' | 'merged'
  /** The title as the host handed it when the run started; absent or null where the host hands none. */
  readonly title?: string | null
}

/** The run a process belongs to, as its host names it. */
export interface CiRun {
  /** The host's name for the run, as text. Unique among the runs of the repository on that host. */
  readonly id: string
  /** Which try this process belongs to, from 1. A later try of the same run has a higher number; tries of different legs need not agree. */
  readonly attempt: number
  /** A count the host shows for the run. For display. Never an order. */
  readonly sequence: number | null
  /** The address of the run's page. Null where the host has none. */
  readonly url: string | null
  /** The commit the run's state belongs to: the head of the change request on a change run, else the commit the run started for. */
  readonly commit: string
  /** The full ref the run started for. Null on a change run, whose branches are in `change`, and when the run started for a commit alone. */
  readonly ref: string | null
  /** What started the run. */
  readonly trigger: 'push' | 'change' | 'manual' | 'schedule' | 'other'
  /** Who started this try, as the host names them. */
  readonly actor: string | null
  /** The change request the run checks. Null on any other run. */
  readonly change: ChangeRun | null
  /** The address of the page of the job this process runs in; absent or null where the host has none or did not hand it over. */
  readonly jobUrl?: string | null
}

/** A job of the run, as the host itself knows it. */
export interface HostJob {
  /** The job's name on the host. */
  readonly name: string
  /** The leg the job runs, from the adapter's configuration. Null for a job that is no leg. */
  readonly leg: string | null
  /** How far the job is. */
  readonly state: 'waiting' | 'running' | 'ended'
  /**
   * `success` only for a job that ran to its end and succeeded. `skipped` only for a job the host did not start because a condition left it
   * out. A job that timed out, was marked neutral or ended in any way the host has another word for is `failure`. `cancelled` only for one
   * that was cancelled. Null until it ended.
   */
  readonly outcome: 'success' | 'failure' | 'cancelled' | 'skipped' | null
  /** The address of the job's page; absent or null where the host has none. */
  readonly url?: string | null
  /** When the job started, in milliseconds since the epoch, on the host's clock; absent or null until it started. */
  readonly startedAt?: number | null
  /** When the job ended, in milliseconds since the epoch, on the host's clock; absent or null until it ended. */
  readonly endedAt?: number | null
}

/** How a host marks a log. */
export interface CiLog {
  /** The lines that show a block the reader can fold. */
  group(heading: string, body: readonly string[]): string[]
  /** One line the host lists apart from the log. Null where the host has no such list: the caller prints the message plainly. */
  readonly annotation: ((level: 'notice' | 'warning' | 'error', message: string, title?: string) => string) | null
}

/** What a run of a pipeline definition is started with. */
export interface StartRunRequest {
  /** The name of the pipeline definition. */
  readonly pipeline: string
  /** The short name of the branch the run starts on. */
  readonly branch: string
  /** The inputs the pipeline definition takes, by name. */
  readonly inputs: Readonly<Record<string, string>>
}

/**
 * What a pipeline asks of the machine that runs it: which run this is, how to mark a log, how to hand a value to a later job,
 * and how to prove who it is to a service. A member the host cannot do is `null`.
 */
export interface CiHost {
  /** The run this process belongs to. */
  readonly run: CiRun
  /** How the host marks a log. */
  readonly log: CiLog
  /** Values a later job of the same run reads. */
  handOff(values: Readonly<Record<string, string>>): void
  /** The legs the later jobs fan out over. */
  fanOut(legs: readonly string[]): void
  /** Markdown the host shows on the run's page. Null where it shows none: the same lines are already in the log. */
  readonly summary: ((markdown: string) => void) | null
  /** Starts a run of a named pipeline definition on a branch. Null where the host cannot. */
  readonly startRun: ((request: StartRunRequest) => Promise<void>) | null
  /** A short-lived token that proves which repository, ref and run this is, for one audience. Null where the host issues none or this job may not ask. */
  readonly workloadToken: ((audience: string) => Promise<string>) | null
  /** The jobs of this run as the host knows them. Null where the host cannot be asked. */
  readonly jobs: (() => Promise<readonly HostJob[]>) | null
  /** The environment variables through which the host hands a job its credentials and the means to ask for more. */
  readonly credentialVariables: readonly string[]
  /**
   * The key of the address scheme of the host the job runs on, as `RepositoryAddress.host.kind` holds it: `github`, `gitlab` or
   * `forgejo` for this package's adapters. Absent where a CI host built elsewhere does not say.
   */
  readonly kind?: string
  /**
   * The repository the run belongs to, on the server the job's variables name; on a change run, the repository the change request
   * is proposed to. Null where the variables name no repository or no server; absent where a CI host built elsewhere does not say.
   */
  readonly repository?: RepositoryAddress | null
}

/** How an adapter reads and writes the files a CI host names in its variables. `node:fs` is one; the adapter imports none. */
export interface CiFiles {
  /** The whole text of a file, as UTF-8. Throws where the file cannot be read. */
  readText(path: string): string
  /** Appends text to a file, creating it where it is missing. */
  append(path: string, text: string): void
}

/** What a CI host adapter is given beside the variables. Each member names the hosts that read it; the others ignore it. */
export interface CiHostOptions {
  /** Reads the event's payload and writes the outputs and the summary. Every host. */
  readonly files: CiFiles
  /** Sends a request: listing the jobs, starting a run, asking for a workload token. The global `fetch` when left out. GitHub and Forgejo. */
  readonly fetch?: HostFetch
  /** The job names that are legs: a job of the run so named is that leg. None when left out. GitHub and Forgejo. */
  readonly legs?: readonly string[]
  /** The clock, in milliseconds since the epoch. `dateNow` of `@hyperfrontend/immutable-api-utils/built-in-copy/date` when left out. GitLab, for its log sections. */
  readonly now?: () => number
  /** The variable the workflow hands a step the job's check run id in (`${{ job.check_run_id }}`). No job page when left out. GitHub. */
  readonly checkRunVariable?: string
  /** The file the job declares under `artifacts:reports:dotenv`. Handing off throws when left out. GitLab. */
  readonly handOffFile?: string
  /** For each audience, the variable the job's `id_tokens` declares for it. No workload token when left out. GitLab. */
  readonly idTokenVariables?: Readonly<Record<string, string>>
}
