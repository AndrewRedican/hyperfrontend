import type { ServiceEvent, ServiceRequest, StepContext } from '@hyperfrontend/server'
import { describe, expect, it } from '@hyperfrontend/testing'
import { noteClient, withClient } from './request-event'

/**
 * Builds the event of a read with the annotations a spec gives it.
 *
 * @param annotations - What the steps noted.
 * @returns What the runner would report once the read has ended.
 */
function requestEvent(annotations: Readonly<Record<string, string | number | boolean>>): ServiceEvent {
  return { type: 'request', method: 'GET', route: 'tarball', path: null, status: 200, outcome: 'sent', durationMs: 4, annotations }
}

describe('noteClient', () => {
  it("notes the client's address on the request's event", async () => {
    const noted: unknown[] = []
    const context = { client: { address: '203.0.113.7' }, annotate: (...note: unknown[]) => noted.push(note) } as unknown as StepContext
    await noteClient()({} as ServiceRequest, context, async () => ({ status: 204, headers: {}, body: null }))
    expect(noted).toEqual([['client', '203.0.113.7']])
  })

  it('hands on what the next step answers', async () => {
    const context = { client: { address: '203.0.113.7' }, annotate: () => undefined } as unknown as StepContext
    expect(await noteClient()({} as ServiceRequest, context, async () => ({ status: 204, headers: {}, body: null }))).toEqual({
      status: 204,
      headers: {},
      body: null,
    })
  })
})

describe('withClient', () => {
  it("moves the client's address out of a request's annotations", () => {
    expect(withClient(requestEvent({ client: '203.0.113.7', name: 'clock' }))).toEqual({
      ...requestEvent({ name: 'clock' }),
      client: '203.0.113.7',
    })
  })

  it('leaves out an address the socket did not know', () => {
    expect(withClient(requestEvent({ client: '', name: 'clock' }))).toEqual(requestEvent({ name: 'clock' }))
  })

  it('leaves out a note that is no address', () => {
    expect(withClient(requestEvent({ client: 7 }))).toEqual(requestEvent({}))
  })

  it("passes a request's event without the note as it is", () => {
    expect(withClient(requestEvent({ name: 'clock' }))).toEqual(requestEvent({ name: 'clock' }))
  })

  it('passes every other event as it is', () => {
    const event: ServiceEvent = { type: 'failure', code: 'egress-budget', name: 'HttpError', method: 'GET', route: null, path: '/' }
    expect(withClient(event)).toBe(event)
  })
})
