import type { Reply, WriteRequest } from './deliver'
import type { RunStateClient, RunStateClientDeps, RunStateClientOptions, RunStateFetch } from './types'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { isForgeError } from '../../error'
import { runStatePaths } from '../paths'
import { credentialOf } from './credential'
import { pause } from './pause'
import { createReads } from './reads'
import { exchange, refusalCode, retryAfterMs } from './transport'
import { createWriter } from './writer'

// note: What a try that got no answer is read as.
const NO_ANSWER: Reply = /*#__PURE__*/ freeze({ status: null, code: null, retryAfterMs: null })

/**
 * Builds the client of a run-state service for one repository: `RunStatus` and `RunRecords` over the service's HTTP interface, on the
 * global `fetch`. Reads need no credential; a read of something the service does not hold resolves `null` (an empty list, or a project's
 * `unknown` status, where the contract answers no `null`), and every other failure rejects with a `ForgeError`.
 *
 * The writer is null off a CI host, and on one that issues no workload token where no service key was given. Each write is queued and
 * resolves at once: one request at a time per leg, task reports batched by size, a write sent again as the service's answer says, and a
 * write that ends something kept until it is answered. `settle` waits for them and answers what could not be delivered.
 *
 * @param options - The service, the repository, the CI host's name and the process's CI host, the token's audience, and a key.
 * @param deps - Stand-ins for `fetch`, the clock and the wait, for tests.
 * @returns The reads of both contracts, the writer or null, and the graph's write or null.
 *
 * @example Writing a leg's state from a CI job, then waiting for it before the job exits
 * ```typescript
 * import type { CiHost } from '@hyperfrontend/forge'
 * import { runStateClient } from '@hyperfrontend/forge/runs/client'
 *
 * declare const ciHost: CiHost
 *
 * const client = runStateClient({
 *   service: 'https://runs.example.com',
 *   tenant: 'acme-app',
 *   host: 'ci',
 *   audience: 'acme-run-state',
 *   ciHost,
 *   notice: (message) => console.warn(message),
 * })
 * const ref = { host: client.host, run: ciHost.run.id, attempt: ciHost.run.attempt }
 *
 * if (client.write !== null) {
 *   await client.write.tasks(ref, 'linux', [{ id: 'lib-app:test', state: 'running', startedAt: Date.now() }])
 *   const undelivered = await client.write.settle()
 *   // => [] once the service has taken every write; else each write it lost or never answered, with why
 * }
 * ```
 *
 * @example Reading the newest runs of a change request, where a missing run is null and a failure rejects
 * ```typescript
 * import { isForgeError } from '@hyperfrontend/forge'
 * import { runStateClient } from '@hyperfrontend/forge/runs/client'
 *
 * const client = runStateClient({ service: 'https://runs.example.com', tenant: 'acme-app', host: 'ci', audience: 'acme-run-state', ciHost: null })
 *
 * try {
 *   const { runs } = await client.runs({ change: '218', limit: 5 })
 *   const newest = runs[0] === undefined ? null : await client.attempt(runs[0].ref)
 * } catch (error) {
 *   if (isForgeError(error) && error.kind === 'limited') {
 *     // the service asked to wait error.retryAfterMs before the next read
 *   }
 * }
 * ```
 */
export function runStateClient(options: RunStateClientOptions, deps: RunStateClientDeps = {}): RunStateClient {
  const { service, tenant, host, notice = (): void => undefined } = options
  const fetch: RunStateFetch = deps.fetch ?? ((address, init) => globalThis.fetch(address, init))
  const now = deps.now ?? dateNow
  const origin = service.endsWith('/') ? service.slice(0, -1) : service
  const paths = runStatePaths(tenant)
  const reads = createReads(fetch, origin, paths)
  const credential = credentialOf(options, now)
  if (credential === null) {
    return freeze({ ...reads, host, write: null, putGraph: null })
  }
  const send = async ({ method, path, body }: WriteRequest): Promise<Reply> => {
    let proof: Readonly<Record<string, string>>
    try {
      proof = await credential()
    } catch (error) {
      // why: a host that refuses to issue a token refuses the credential as the service would, so the run stops being written as for a 401
      return isForgeError(error) && error.kind === 'refused' ? { status: 401, code: 'workload-token', retryAfterMs: null } : NO_ANSWER
    }
    const headers = { ...proof, Accept: 'application/json', 'Content-Type': 'application/json' }
    const response = await exchange(fetch, `${origin}${path}`, { method, headers, body })
    if (response === null) {
      return NO_ANSWER
    }
    // why: the body is read whatever the status, so the connection is free for the next request
    return { status: response.status, code: await refusalCode(response), retryAfterMs: retryAfterMs(response) }
  }
  const { writer, putGraph } = createWriter({ host, paths, send, now, sleep: deps.sleep ?? pause, notice })
  return freeze({ ...reads, host, write: freeze(writer), putGraph })
}
