import type { Fetcher } from './feedback-client'
import { describe, expect, it, vi } from 'vitest'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { readAnswer, reportBody, sendDeletion, sendRating, sendReport } from './feedback-client'

/**
 * A fetch that answers every request with one response, and records what it was sent.
 *
 * @param status - The status to answer with
 * @param body - The JSON body to answer with, or `null` for none
 * @param headers - Headers to answer with
 * @returns The fetch, a mock whose calls are the requests
 */
function answering(status: number, body: unknown = null, headers: Record<string, string> = {}) {
  return vi.fn<Fetcher>(async () => new Response(body === null ? null : stringify(body), { status, headers }))
}

describe('reportBody', () => {
  it('leaves out the surface of a report about the whole website', () => {
    expect(reportBody({ kind: 'suggestion', surface: null, text: 'x' })).toEqual({ schema: 1, kind: 'suggestion', text: 'x' })
  })

  it('leaves out a blank address rather than sending it empty', () => {
    expect(reportBody({ kind: 'problem', surface: '/docs', text: 'x', contact: '   ' })).toEqual({
      schema: 1,
      kind: 'problem',
      surface: '/docs',
      text: 'x',
    })
  })

  it('trims an address the visitor gave', () => {
    expect(reportBody({ kind: 'problem', surface: null, text: 'x', contact: ' reader@example.org ' })).toMatchObject({
      contact: 'reader@example.org',
    })
  })
})

describe('readAnswer', () => {
  it('reads a report it could not find a code in as taken, with no code', () => {
    expect(readAnswer('reports', { status: 201, retryAfter: null, body: null })).toEqual({ status: 'reported', deletionCode: null })
  })

  it('reads a Retry-After in seconds', () => {
    expect(readAnswer('ratings', { status: 429, retryAfter: '120', body: null })).toEqual({ status: 'busy', retryAfterSeconds: 120 })
  })

  it('reads a Retry-After it cannot count as no wait given', () => {
    expect(readAnswer('ratings', { status: 429, retryAfter: 'Wed, 31 Dec 2026 12:00:00 GMT', body: null })).toEqual({
      status: 'busy',
      retryAfterSeconds: null,
    })
  })

  it('reads a full service as not taking feedback', () => {
    expect(readAnswer('reports', { status: 507, retryAfter: null, body: { code: 'feedback-full' } })).toEqual({ status: 'full' })
  })

  it('reads a refusal by the member at fault', () => {
    expect(
      readAnswer('reports', { status: 400, retryAfter: null, body: { schema: 1, code: 'member-invalid', member: 'contact' } })
    ).toEqual({
      status: 'refused',
      member: 'contact',
    })
  })

  it('reads a plain-text refusal as one with no member', () => {
    expect(readAnswer('ratings', { status: 400, retryAfter: null, body: null })).toEqual({ status: 'refused', member: null })
  })

  it('reads a 404 that is not the deletion contract’s as a failure', () => {
    expect(readAnswer('deletions', { status: 404, retryAfter: null, body: null })).toEqual({ status: 'failed' })
  })

  it.each([
    ['a gateway error', 502],
    ['a refusal by the gateway', 403],
    ['a relay that takes no writes', 405],
    ['a 201 to a deletion', 201],
  ])('reads %s as a failure to send', (_, status) => {
    expect(readAnswer('deletions', { status, retryAfter: null, body: null })).toEqual({ status: 'failed' })
  })
})

describe('sending', () => {
  it('posts JSON to the route with no credentials, no cache and no referrer', async () => {
    const fetcher = answering(201, { schema: 1 })
    await sendRating({ question: 'satisfaction', stars: 5 }, 'https://feedback.example', fetcher)
    expect(fetcher.mock.calls).toEqual([
      [
        'https://feedback.example/v1/ratings',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{"schema":1,"question":"satisfaction","stars":5}',
          credentials: 'omit',
          cache: 'no-store',
          referrerPolicy: 'no-referrer',
        },
      ],
    ])
  })

  it('reads a report’s deletion code from its answer', async () => {
    const outcome = await sendReport(
      { kind: 'problem', surface: '/docs', text: 'x' },
      'https://feedback.example',
      answering(201, { schema: 1, reference: 'fb-a', deletionCode: 'fb-a-b' })
    )
    expect(outcome).toEqual({ status: 'reported', deletionCode: 'fb-a-b' })
  })

  it('reads a deletion’s empty 204 as done', async () => {
    expect(await sendDeletion(' fb-a-b ', 'https://feedback.example', answering(204))).toEqual({ status: 'deleted' })
  })

  it('passes the Retry-After header on', async () => {
    expect(
      await sendRating({ question: 'satisfaction', stars: 1 }, 'https://feedback.example', answering(429, null, { 'Retry-After': '30' }))
    ).toEqual({
      status: 'busy',
      retryAfterSeconds: 30,
    })
  })

  it('reads a network failure as a failure to send, and never retries', async () => {
    const fetcher = vi.fn<Fetcher>(async () => {
      throw createError('offline')
    })
    const outcome = await sendReport({ kind: 'problem', surface: null, text: 'x' }, 'https://feedback.example', fetcher)
    expect({ outcome, attempts: fetcher.mock.calls.length }).toEqual({ outcome: { status: 'failed' }, attempts: 1 })
  })
})
