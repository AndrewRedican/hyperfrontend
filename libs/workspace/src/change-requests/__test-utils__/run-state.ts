/* lint-disable workspace/lib-require-jsdoc-example */
/**
 * A stand-in for a run-state service on loopback: the runs of a commit, the queued runs and the
 * attempts a case holds, answered at the service's paths, with an entity tag per attempt, and
 * every request it received. A case may hold an answer back until it lets it go.
 *
 * @module change-requests/__test-utils__/run-state
 */

import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { AttemptState, QueuedRun, RunSummary } from '@hyperfrontend/forge/runs'
import { createServer } from 'node:http'
import { afterEach } from 'node:test'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createPromise, promiseAll, promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'

/** What the stand-in holds. */
export interface RunStateHeld {
  /** The runs of each commit. */
  runs: readonly RunSummary[]
  /** The queued runs. */
  queued: readonly QueuedRun[]
  /** The attempts, by `<run>/<attempt>`. */
  attempts: Readonly<Record<string, AttemptState>>
  /** Waits before any answer, while a case holds it back. */
  hold: Promise<void> | null
}

/** A stand-in that is listening. */
export interface RunStateStandIn {
  /** Its web origin. */
  readonly origin: string
  /** What it holds; a case changes it between reads. */
  readonly held: RunStateHeld
  /** Every request so far, as its path and query. */
  readonly received: readonly string[]
}

/** A commit's id as the service takes it in a query: 40 or 64 hexadecimal digits in lower case. */
const OBJECT_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

/** Every server a test started, ended after it whatever the test did. */
const started: Server[] = []

afterEach(async () => {
  await promiseAll(
    started.splice(0).map((server) =>
      createPromise<void>((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      })
    )
  )
})

/**
 * Starts a stand-in for the tenant `acme`, which ends after the test.
 *
 * @param held - What it holds at first
 * @returns The stand-in, once it listens
 */
export async function startRunState(held: Partial<RunStateHeld> = {}): Promise<RunStateStandIn> {
  const state: RunStateHeld = { runs: [], queued: [], attempts: {}, hold: null, ...held }
  const received: string[] = []
  const server = createServer((message, response) => {
    const url = createURL(message.url as string, 'http://loopback')
    received.push(`${url.pathname}${url.search}`)
    const answer = (status: number, body: unknown, tag?: string): void => {
      response.writeHead(status, { 'content-type': 'application/json', ...(tag === undefined ? {} : { etag: tag }) }).end(stringify(body))
    }
    void (state.hold ?? promiseResolve()).then(() => {
      if (url.pathname === '/v1/acme/runs') {
        // how: as the service, a commit is asked for by its whole id in lower case
        return OBJECT_ID.test(url.searchParams.get('commit') ?? '')
          ? answer(200, { schema: 1, runs: state.runs, next: null })
          : answer(400, { schema: 1, code: 'name-invalid' })
      }
      if (url.pathname === '/v1/acme/queued') return answer(200, { schema: 1, runs: state.queued })
      const [, run, attempt] = /^\/v1\/acme\/runs\/github\/([^/]+)\/attempts\/(\d+)$/.exec(url.pathname) ?? []
      const found = state.attempts[`${run}/${attempt}`]
      if (found === undefined) return answer(404, { schema: 1 })
      const tag = `"${found.updatedAt}"`
      if (message.headers['if-none-match'] === tag) return void response.writeHead(304, { etag: tag }).end()
      return answer(200, found, tag)
    })
  })
  started.push(server)
  await createPromise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  return { origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, held: state, received }
}
