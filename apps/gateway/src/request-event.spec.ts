import type { RequestEvent, ServiceEvent } from '@hyperfrontend/server'
import { describe, expect, it } from '@hyperfrontend/testing'
import { withClientAndHost } from './request-event'

/**
 * Writes a request event with the annotations given.
 *
 * @param annotations - What the steps noted.
 * @returns The event as the kernel reports it.
 */
const requestEvent = (annotations: RequestEvent['annotations']): RequestEvent => ({
  type: 'request',
  method: 'GET',
  route: null,
  path: '/v1/downloads',
  status: 200,
  outcome: 'sent',
  durationMs: 4,
  annotations,
})

describe('withClientAndHost', () => {
  it('moves the client and the host out of the annotations into the event', () => {
    expect(withClientAndHost(requestEvent({ client: '203.0.113.7', host: 'stats.example', upstream: 'statistics' }))).toEqual({
      ...requestEvent({ upstream: 'statistics' }),
      client: '203.0.113.7',
      host: 'stats.example',
    })
  })

  it('leaves out an address the socket did not know', () => {
    expect(withClientAndHost(requestEvent({ client: '' }))).toStrictEqual(requestEvent({}))
  })

  it('leaves out a host no table matched', () => {
    expect(withClientAndHost(requestEvent({ client: '203.0.113.7' }))).toStrictEqual({ ...requestEvent({}), client: '203.0.113.7' })
  })

  it('passes an event of another kind as it is', () => {
    const failure: ServiceEvent = { type: 'failure', code: 'stream-failed', name: 'Error', method: 'GET', route: null, path: '/' }
    expect(withClientAndHost(failure)).toBe(failure)
  })
})
