import type { IncomingHttpHeaders } from 'node:http'
import type { ServiceRequest, ServiceResponse, StepContext } from '@hyperfrontend/server'
import type { Secret } from '@hyperfrontend/server/environment'
import type { Mock } from '@hyperfrontend/testing'
import { timingSafeEqual } from 'node:crypto'
import { beforeEach } from 'node:test'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { GATEWAY_KEY_HEADER, gatewayOnly } from './gateway-only'

// why: the module binds `timingSafeEqual` at link time, so a replacement that calls through is the only way to see what it compares
jest.mock('node:crypto', () => {
  const actual = jest.requireActual<typeof import('node:crypto')>('node:crypto')
  return { ...actual, timingSafeEqual: jest.fn(actual.timingSafeEqual) }
})

const compared = timingSafeEqual as unknown as Mock

// note: A key of 40 visible characters, the shape the gateway's own variable takes.
const KEY = 'a-gateway-key-the-specs-know-it-by-00040'

/**
 * Sends one request through the step of a service that knows the key, whatever the step answers.
 *
 * @param headers - The request's headers.
 */
async function sendThrough(headers: IncomingHttpHeaders): Promise<void> {
  const secret: Secret = { reveal: () => KEY }
  const request = { method: 'GET', path: '/', headers } as unknown as ServiceRequest
  const context = { annotate: () => undefined } as unknown as StepContext
  const answered = async (): Promise<ServiceResponse> =>
    gatewayOnly(secret)(request, context, async () => ({ status: 200 }) as unknown as ServiceResponse)
  await answered().catch(() => undefined)
}

describe('the comparison of a presented key', () => {
  beforeEach(() => compared.mockClear())

  it('compares two digests of 32 bytes in constant time, whatever the length of the guess', async () => {
    await sendThrough({ [GATEWAY_KEY_HEADER]: 'short' })
    await sendThrough({ [GATEWAY_KEY_HEADER]: `${KEY}${KEY}` })
    expect(compared.mock.calls.map((call) => (call as Buffer[]).map((argument) => argument.length))).toEqual([
      [32, 32],
      [32, 32],
    ])
  })

  it('makes no comparison for a request without the header', async () => {
    await sendThrough({})
    expect(compared.mock.calls).toEqual([])
  })
})
