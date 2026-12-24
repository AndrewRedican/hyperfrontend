import type { Step } from './contract'
import { afterEach } from 'node:test'
import { describe, expect, it, waitUntil } from '@hyperfrontend/testing'
import { endAll, openRaw, startGateway } from '../forward/__test-utils__/gateway'
import { jsonResponse } from './responses'

afterEach(endAll)

/**
 * Builds a step that records every request it runs.
 *
 * @param seen - Where each request's path goes.
 * @returns The step.
 */
const recording =
  (seen: string[]): Step =>
  (request) => {
    seen.push(request.path)
    return jsonResponse(200, { ran: true })
  }

/**
 * Sends raw bytes to a fresh service and waits for its one request event.
 *
 * @param raw - The request as written on the wire.
 * @param seen - Where the steps record what they ran.
 * @returns The status and the failure annotation of the request event.
 */
const refusalOf = async (raw: string, seen: string[] = []): Promise<unknown[]> => {
  const gateway = await startGateway([recording(seen)])
  await openRaw(gateway.port, raw)
  const [event] = await waitUntil(() => (gateway.requests().length === 1 ? gateway.requests() : null))
  return [event?.status, event?.annotations['failure']]
}

describe('requests the listener refuses before any step', () => {
  it('refuses two Host lines with 400 repeated-host', async () => {
    expect(await refusalOf('GET / HTTP/1.1\r\nHost: a.example\r\nHost: b.example\r\n\r\n')).toEqual([400, 'repeated-host'])
  })

  it('runs no step for two Host lines', async () => {
    const seen: string[] = []
    await refusalOf('GET / HTTP/1.1\r\nHost: a.example\r\nhost: b.example\r\n\r\n', seen)
    expect(seen).toEqual([])
  })

  it('refuses a coding before chunked with 501 unsupported-transfer-coding', async () => {
    expect(await refusalOf('POST / HTTP/1.1\r\nHost: a.example\r\nTransfer-Encoding: gzip, chunked\r\n\r\n2\r\nhi\r\n0\r\n\r\n')).toEqual([
      501,
      'unsupported-transfer-coding',
    ])
  })

  it('refuses chunked over HTTP/1.0 with 400 malformed-framing', async () => {
    expect(await refusalOf('POST / HTTP/1.0\r\nHost: a.example\r\nTransfer-Encoding: chunked\r\n\r\n2\r\nhi\r\n0\r\n\r\n')).toEqual([
      400,
      'malformed-framing',
    ])
  })

  it('refuses a repeated credential before a repeated host', async () => {
    expect(
      await refusalOf('GET / HTTP/1.1\r\nHost: a.example\r\nHost: b.example\r\nAuthorization: one\r\nAuthorization: two\r\n\r\n')
    ).toEqual([400, 'repeated-credential'])
  })

  it('admits plain chunked over HTTP/1.1', async () => {
    expect(await refusalOf('POST / HTTP/1.1\r\nHost: a.example\r\nTransfer-Encoding: chunked\r\n\r\n2\r\nhi\r\n0\r\n\r\n')).toEqual([
      200,
      undefined,
    ])
  })
})
