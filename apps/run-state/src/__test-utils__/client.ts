import type { CiHost } from '@hyperfrontend/forge'
import type { RunStateClient, RunStateFetch } from '@hyperfrontend/forge/runs/client'
import type { Running, Workload } from './run'
import { runStateClient } from '@hyperfrontend/forge/runs/client'
import { promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { COMMIT } from './documents'
import { KEY_SECRET, TENANT } from './run'

/** How a spec's client proves who writes: a workload of the issuer, the service key, or nothing. */
export type Proof = Workload | 'key' | null

/** What a spec may change about a client. */
export interface ClientSetup {
  /** Who writes; a client that only reads when omitted. */
  readonly proof?: Proof
  /** The service's name for the CI host the client writes for; `keyed` for the key, else `ci`, when omitted. */
  readonly host?: string
  /** Stands in for the global `fetch`, which the client uses when omitted. */
  readonly fetch?: RunStateFetch
}

/** A client of a spec's service, with what it did on the way. */
export interface SpecClient {
  /** The client. */
  readonly client: RunStateClient
  /** Every audience a workload token was asked for, in order. */
  readonly asked: string[]
  /** Every notice the client gave. */
  readonly notices: string[]
  /** Every wait the client asked for, in milliseconds; each moved the service's clock on at once. */
  readonly waits: number[]
}

/**
 * Builds a stand-in for the CI host a job runs on: its run, and a workload token signed by the spec's issuer.
 *
 * @param service - The running service, whose issuer signs.
 * @param proof - Who writes.
 * @param asked - Where each audience a token is asked for is kept.
 * @returns The host, which runs the workload's run and try.
 */
function ciHostOf(service: Running, proof: Exclude<Proof, null>, asked: string[]): CiHost {
  const workload = proof === 'key' ? null : proof
  return {
    run: {
      id: workload?.run ?? '1',
      attempt: workload?.attempt ?? 1,
      sequence: null,
      url: null,
      commit: COMMIT,
      ref: null,
      trigger: 'push',
      actor: null,
      change: null,
    },
    log: { group: (heading, body) => [heading, ...body], annotation: null },
    handOff: () => undefined,
    fanOut: () => undefined,
    summary: null,
    startRun: null,
    workloadToken:
      workload === null
        ? null
        : (audience) => {
            asked.push(audience)
            return promiseResolve(service.token({ ...workload, claims: { aud: audience, ...workload.claims } }))
          },
    jobs: null,
    credentialVariables: [],
  }
}

/**
 * Builds the published client against a spec's service, on its clock: a wait the client asks for moves the clock on and returns at once.
 *
 * @param service - The running service.
 * @param setup - Who writes, for which host, and through which `fetch`.
 * @returns The client, and what it asked for, said and waited.
 *
 * @example A client that writes main runs of the specs' repository
 * ```typescript
 * declare const service: Running
 *
 * const { client } = clientOf(service, { proof: { kind: 'main', run: '1' } })
 * ```
 */
export function clientOf(service: Running, setup: ClientSetup = {}): SpecClient {
  const { proof = null } = setup
  const asked: string[] = []
  const notices: string[] = []
  const waits: number[] = []
  const client = runStateClient(
    {
      service: service.origin,
      tenant: TENANT,
      host: setup.host ?? (proof === 'key' ? 'keyed' : (proof?.host ?? 'ci')),
      audience: 'run-state',
      ciHost: proof === null ? null : ciHostOf(service, proof, asked),
      serviceKey: proof === 'key' ? KEY_SECRET : null,
      notice: (message) => notices.push(message),
    },
    {
      ...(setup.fetch === undefined ? {} : { fetch: setup.fetch }),
      now: () => service.clock.now,
      sleep: (ms) => {
        waits.push(ms)
        service.clock.now += ms
        return promiseResolve()
      },
    }
  )
  return { client, asked, notices, waits }
}
