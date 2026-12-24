import type { ServiceRequest, ServiceResponse, StepContext } from '@hyperfrontend/server'
import type { OffenceReport, Shield } from '@hyperfrontend/server/shield'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { promiseReject } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { describe, expect, it } from '@hyperfrontend/testing'
import { unknownHost } from './unknown-host'

/** What one request through the step left behind. */
interface Seen {
  /** The status it was refused with. */
  readonly status: number
  /** The offences reported to the shield. */
  readonly reports: readonly OffenceReport[]
}

/**
 * Sends one request through the step, in front of a shield that only records what it is told.
 *
 * @param headers - The request's headers.
 * @returns The refusal's status and what was reported.
 */
async function sendThrough(headers: Readonly<Record<string, string>>): Promise<Seen> {
  const reports: OffenceReport[] = []
  const shield = { report: (offence: OffenceReport) => reports.push(offence) } as unknown as Shield
  const step = unknownHost(shield, ['stats.example'])
  const request = { method: 'GET', path: '/', headers } as unknown as ServiceRequest
  const context = { client: { address: '203.0.113.7' }, annotate: () => undefined } as unknown as StepContext
  const answered = async (): Promise<ServiceResponse> => step(request, context, () => promiseReject(createError('never called')))
  const status = await answered().then(
    () => 200,
    (error: unknown) => (error as { status: number }).status
  )
  return { status, reports }
}

describe('unknownHost', () => {
  it('reports a request that names no host, as one over HTTP/1.0 may', async () => {
    expect((await sendThrough({})).reports).toEqual([{ address: '203.0.113.7', code: 'scan.unknown-host', method: 'GET', path: '/' }])
  })

  it('answers it with 404', async () => {
    expect((await sendThrough({})).status).toBe(404)
  })

  it('reports nothing for a request a page of the same site started', async () => {
    expect((await sendThrough({ host: 'elsewhere.example', 'sec-fetch-site': 'same-site' })).reports).toEqual([])
  })
})
