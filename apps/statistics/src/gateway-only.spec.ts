import type { IncomingHttpHeaders } from 'node:http'
import type { ServiceRequest, ServiceResponse, StepContext } from '@hyperfrontend/server'
import type { Secret } from '@hyperfrontend/server/environment'
import { describe, expect, it } from '@hyperfrontend/testing'
import { GATEWAY_HOPS, GATEWAY_KEY_HEADER, gatewayOnly } from './gateway-only'

// note: A key of 40 visible characters, the shape the gateway's own variable takes.
const KEY = 'a-gateway-key-the-specs-know-it-by-00040'

/** What one request through the step left behind. */
interface Seen {
  /** The status it was answered with: the next step's 200, or the refusal's. */
  readonly status: number
  /** The refusal's code, or null when the request went on. */
  readonly code: string | null
  /** What the step annotated the request's event with. */
  readonly notes: Readonly<Record<string, string>>
}

/**
 * Sends one request through the step of a service that knows the key, in front of a next step that answers 200.
 *
 * @param headers - The request's headers.
 * @returns The status, the refusal's code and the annotations.
 */
async function sendThrough(headers: IncomingHttpHeaders): Promise<Seen> {
  const secret: Secret = { reveal: () => KEY }
  const notes: Record<string, string> = {}
  const request = { method: 'GET', path: '/v1/acme-app/runs', headers } as unknown as ServiceRequest
  const context = { annotate: (name: string, value: string) => void (notes[name] = value) } as unknown as StepContext
  const answered = async (): Promise<ServiceResponse> =>
    gatewayOnly(secret)(request, context, async () => ({ status: 200 }) as unknown as ServiceResponse)
  return answered().then(
    (response) => ({ status: response.status, code: null, notes }),
    (error: unknown) => ({ status: (error as { status: number }).status, code: (error as { code: string }).code, notes })
  )
}

describe('GATEWAY_KEY_HEADER', () => {
  it('is the header the gateway sends its key under', () => {
    expect(GATEWAY_KEY_HEADER).toBe('x-gateway-key')
  })
})

describe('GATEWAY_HOPS', () => {
  it('is the one entry the gateway writes', () => {
    expect(GATEWAY_HOPS).toBe(1)
  })
})

describe('gatewayOnly', () => {
  it('lets a request that presents the key go on', async () => {
    expect(await sendThrough({ [GATEWAY_KEY_HEADER]: KEY })).toEqual({ status: 200, code: null, notes: {} })
  })

  it.each([
    ['without the header', {}],
    ['with another key of the same length', { [GATEWAY_KEY_HEADER]: `${KEY.slice(0, -1)}1` }],
    ['with the key and one character more', { [GATEWAY_KEY_HEADER]: `${KEY}0` }],
    ['with all of the key but its last character', { [GATEWAY_KEY_HEADER]: KEY.slice(0, -1) }],
    ['with an empty header', { [GATEWAY_KEY_HEADER]: '' }],
    ['with the key under another header', { 'x-api-key': KEY }],
  ])('refuses a request %s', async (_name, headers: IncomingHttpHeaders) => {
    expect(await sendThrough(headers)).toEqual({ status: 403, code: 'gateway-only', notes: { refused: 'gateway-only' } })
  })
})
