import type { AddressInfo } from 'node:net'
import type { StandInIssuer } from '../../src/__test-utils__/issuer'
import { createServer } from 'node:http'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { standInIssuers } from '../../src/__test-utils__/issuer'

/** A stand-in issuer whose key set is served over HTTP on the loopback interface, as a CI host serves its own. */
export interface ServedIssuer {
  /** The issuer: it signs on the real clock, and its key set is at its `jwksUri`. */
  readonly issuer: StandInIssuer
  /** How many times its key set was asked for. */
  readonly asked: () => number
  /** Stops serving the key set. */
  close(): Promise<void>
}

/**
 * Serves the key set of a stand-in issuer on a free port of the loopback interface, the issuer's origin taken from the port.
 *
 * @returns The issuer, and how to stop serving it.
 */
export async function serveIssuer(): Promise<ServedIssuer> {
  const issuers = standInIssuers(dateNow)
  let origin = ''
  let asked = 0
  const server = createServer((request, response) => {
    asked += 1
    void issuers
      .http({
        url: `${origin}${request.url ?? ''}`,
        method: 'GET',
        headers: {},
        body: null,
        maxBytes: 65536,
        timeoutMs: 5000,
        signal: null,
      })
      .then((answer) => response.writeHead(answer.status, { 'Content-Type': 'application/json' }).end(answer.body))
  })
  // why: port 0 lets the operating system pick a free port, and the loopback interface keeps the listener off the network
  await createPromise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return {
    issuer: issuers.create(origin),
    asked: () => asked,
    close: () => {
      // why: the service's client keeps its connection open, and a server waits for every open connection before it closes
      server.closeAllConnections()
      return createPromise<void>((resolve) => server.close(() => resolve()))
    },
  }
}
