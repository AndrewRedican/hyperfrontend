import type { CiHost } from '../../ci-host'
import type { RunRecords, RunStatus, RunStatusWriter } from '../contracts'
import type { AttemptRef, AttemptState, QueuedRun, TaskReport } from '../model'

/** What the client hands its `fetch`: the global `fetch` takes it as it is. */
export interface RunStateRequestInit {
  /** The HTTP method. */
  readonly method: 'GET' | 'PUT' | 'POST'
  /** The request's headers, by name. */
  readonly headers: Readonly<Record<string, string>>
  /** The JSON text of a write, absent on a read. */
  readonly body?: string
  /** Aborts a request the service does not answer in time. */
  readonly signal?: AbortSignal
}

/** What the client reads of an answer's headers: the global `fetch`'s `Headers` has it. */
export interface RunStateHeaders {
  /** One header's value, by its name in any case, or null where the answer has none. */
  get(name: string): string | null
}

/** What the client reads of an answer: the global `fetch`'s `Response` has it. */
export interface RunStateResponse {
  /** The HTTP status. */
  readonly status: number
  /** The answer's headers. */
  readonly headers: RunStateHeaders
  /** The body, as text. */
  text(): Promise<string>
}

/** How the client sends a request. The global `fetch` is one. */
export type RunStateFetch = (address: string, init: RunStateRequestInit) => Promise<RunStateResponse>

/** Which run-state service a client speaks to, as whom, and on whose behalf. */
export interface RunStateClientOptions {
  /** The address of the service: its origin, and a path below it where it is mounted under one. */
  readonly service: string
  /** The service's name for the repository. */
  readonly tenant: string
  /** The service's name for the CI host, from the composition root's configuration: the `host` of every attempt the writer writes. */
  readonly host: string
  /** The audience a workload token is asked for: the one the service's configuration names for the host's issuer. */
  readonly audience: string
  /** The CI host the process runs on, or null off one, where nothing may write. */
  readonly ciHost: CiHost | null
  /** A key of the service, for a CI host that issues no workload token. A workload token is preferred where the host issues one. */
  readonly serviceKey?: string | null
  /** Where the writer says, once per cause, that it stopped writing a run or lost a write. Nothing is said when left out. */
  readonly notice?: (message: string) => void
}

/** What the client takes from where it runs, so a test can stand in for each. */
export interface RunStateClientDeps {
  /** Sends a request; the global `fetch` when left out. */
  readonly fetch?: RunStateFetch
  /** The clock, in milliseconds since the epoch; the system clock when left out. */
  readonly now?: () => number
  /** Waits before a write is sent again; a timer when left out. */
  readonly sleep?: (ms: number) => Promise<void>
}

/** A write of the run-state service, by the writer's member that sends it. `graph` is `putGraph`. */
export type RunStateWrite = 'open' | 'plan' | 'leg' | 'tasks' | 'phase' | 'close' | 'graph'

/** A write the writer could not deliver, and why. */
export interface UndeliveredWrite {
  /** Which write it was. */
  readonly write: RunStateWrite
  /** The attempt it was for. */
  readonly ref: AttemptRef
  /** The leg of a leg's report or of task reports, or the phase of a phase's report; null for any other write. */
  readonly name: string | null
  /** The task reports a write of them carried, as they were given; empty for any other write. */
  readonly tasks: readonly TaskReport[]
  /** Whether it ended something. Such a write is never lost to waiting: only a patience that ran out gives it up. */
  readonly ends: boolean
  /**
   * `refused`: the service answered with a refusal no retry changes. `stopped`: the service refused the credential, so nothing more of
   * the run was sent. `unanswered`: the service did not answer, or asked to wait, until the write's tries or the patience ran out.
   */
  readonly why: 'refused' | 'stopped' | 'unanswered'
  /** The service's code or status, `no answer`, or `unsent` for a write that never got its turn, for a log. */
  readonly detail: string
}

/** The writes of one run, sent in the background with the service's rules for each answer. */
export interface RunStateWriter extends RunStatusWriter {
  /**
   * Waits for every write given so far, sending each again as the service's answers say, for at most `patienceMs`.
   *
   * @param patienceMs - How long to keep sending: fifteen minutes when left out, longer than any workload token lives.
   * @returns Every write given since the last settle that was not delivered, in the order each was given up.
   */
  settle(patienceMs?: number): Promise<readonly UndeliveredWrite[]>
}

/** What a read of an attempt against the tag of an earlier read answers: that nothing changed, or the attempt as it is now. */
export type AttemptSince = AttemptUnchanged | AttemptChanged

/** The attempt is as the tag the read was given says. */
export interface AttemptUnchanged {
  /** Always false. */
  readonly changed: false
}

/** The attempt as it is now, with the tag a later read sends. */
export interface AttemptChanged {
  /** Always true. */
  readonly changed: true
  /** The attempt, or null where the service holds none. */
  readonly state: AttemptState | null
  /** The answer's entity tag, or null where it carried none. */
  readonly tag: string | null
}

/** The run state of one repository on a run-state service: its reads, and its writes where the caller may write. */
export interface RunStateClient extends RunStatus, RunRecords {
  /** The service's name for the CI host the client writes for. */
  readonly host: string
  /**
   * Reads the runs the host has queued that have not opened an attempt yet, newest first. A service that holds none answers an empty list.
   *
   * @returns The queued runs.
   */
  queued(): Promise<readonly QueuedRun[]>
  /**
   * Reads an attempt unless it is as an earlier read left it: the tag of that read is sent as `If-None-Match`, and an answer of 304 is
   * `{ changed: false }`. A failure rejects with a `ForgeError`, as every read does.
   *
   * @param ref - The attempt.
   * @param tag - The tag an earlier read answered, or null to read the attempt whatever it is.
   * @returns Whether the attempt changed, and how it is now when it did.
   */
  attemptSince(ref: AttemptRef, tag: string | null): Promise<AttemptSince>
  /**
   * The writes of the run, or null where the caller holds no credential that may write. Each member queues its write and resolves at
   * once; `settle` waits for them.
   */
  readonly write: RunStateWriter | null
}
