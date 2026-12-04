import type { HttpError } from '../service/http-error'
import { describe, expect, it } from '@hyperfrontend/testing'
import { httpError } from '../service/http-error'
import { recordingContext } from './__test-utils__/requests'
import { lookup } from './lookups'

/**
 * Accepts `null` and an array of strings, as a role refresh is read.
 *
 * @param value - What the service's function gave.
 * @returns The value, or `undefined` for another shape.
 */
const rolesOrNull = (value: unknown): readonly string[] | null | undefined =>
  value === null || (Array.isArray(value) && value.every((entry) => typeof entry === 'string'))
    ? (value as readonly string[] | null)
    : undefined

/**
 * Settles a lookup into what a spec asserts on.
 *
 * @param pending - The lookup.
 * @returns The value it resolved with, or the status and code it rejected with.
 */
const outcome = (pending: Promise<unknown>): Promise<unknown> =>
  pending.then(
    (value) => ({ value }),
    (error: HttpError) => ({ status: error.status, code: error.code })
  )

describe('lookup', () => {
  it('passes a returned value through the check', async () => {
    expect(await lookup('session-refresh-failed', recordingContext(), () => ['reader'], rolesOrNull)).toEqual(['reader'])
  })

  it('passes a resolved promise through the check', async () => {
    expect(await lookup('session-refresh-failed', recordingContext(), () => Promise.resolve(['admin']), rolesOrNull)).toEqual(['admin'])
  })

  it('passes null on when the check lets it through', async () => {
    expect(await lookup('session-refresh-failed', recordingContext(), () => null, rolesOrNull)).toBeNull()
  })

  it('returns what the check made of the value, not the value itself', async () => {
    expect(
      await lookup(
        'admission-failed',
        recordingContext(),
        () => ' a ',
        (value) => (value as string).trim()
      )
    ).toBe('a')
  })

  it('reports nothing for a value that passes', async () => {
    const context = recordingContext()
    await lookup('session-refresh-failed', context, () => ['reader'], rolesOrNull)
    expect(context.reports).toEqual([])
  })

  it('lets a thrown HttpError through unchanged', async () => {
    const failure = httpError(429, 'directory-busy', { 'Retry-After': '5' })
    const thrown = await lookup(
      'session-refresh-failed',
      recordingContext(),
      () => {
        throw failure
      },
      rolesOrNull
    ).catch((error: unknown) => error)
    expect(thrown).toBe(failure)
  })

  it('lets a rejected HttpError through unchanged', async () => {
    const failure = httpError(403, 'not-a-member')
    const thrown = await lookup('admission-failed', recordingContext(), () => Promise.reject(failure), rolesOrNull).catch(
      (error: unknown) => error
    )
    expect(thrown).toBe(failure)
  })

  it('does not report an HttpError', async () => {
    const context = recordingContext()
    await outcome(lookup('admission-failed', context, () => Promise.reject(httpError(403, 'not-a-member')), rolesOrNull))
    expect(context.reports).toEqual([])
  })

  it('turns another throw into 503 identity-unavailable', async () => {
    const pending = lookup(
      'registry-lookup-failed',
      recordingContext(),
      () => {
        throw new Error('connection refused to 10.0.0.5')
      },
      rolesOrNull
    )
    expect(await outcome(pending)).toEqual({ status: 503, code: 'identity-unavailable' })
  })

  it('reports another throw once, under the code given, with what was thrown', async () => {
    const context = recordingContext()
    const fault = new Error('connection refused')
    await outcome(
      lookup(
        'registry-lookup-failed',
        context,
        () => {
          throw fault
        },
        rolesOrNull
      )
    )
    expect(context.reports).toEqual([['registry-lookup-failed', fault]])
  })

  it('turns another rejection into 503 identity-unavailable', async () => {
    const pending = lookup('claim-mapping-failed', recordingContext(), () => Promise.reject(new Error('timeout')), rolesOrNull)
    expect(await outcome(pending)).toEqual({ status: 503, code: 'identity-unavailable' })
  })

  it('reports another rejection once, under the code given', async () => {
    const context = recordingContext()
    await outcome(lookup('claim-mapping-failed', context, () => Promise.reject('down'), rolesOrNull))
    expect(context.reports).toEqual([['claim-mapping-failed', 'down']])
  })

  it('turns a value of the wrong shape into 500 lookup-invalid', async () => {
    expect(await outcome(lookup('session-refresh-failed', recordingContext(), () => 'reader', rolesOrNull))).toEqual({
      status: 500,
      code: 'lookup-invalid',
    })
  })

  it('reports a value of the wrong shape once, as lookup-invalid, with an error that holds nothing of the value', async () => {
    const context = recordingContext()
    await outcome(lookup('session-refresh-failed', context, () => 'marker-value-given', rolesOrNull))
    expect(context.reports.map(([code, error]) => [code, (error as Error).name, String(error).includes('marker-value-given')])).toEqual([
      ['lookup-invalid', 'TypeError', false],
    ])
  })

  it('turns an undefined answer into 500 lookup-invalid', async () => {
    expect(await outcome(lookup('admission-failed', recordingContext(), () => undefined, rolesOrNull))).toEqual({
      status: 500,
      code: 'lookup-invalid',
    })
  })

  it('rejects, and does not throw, when the function throws at once', () => {
    const pending = lookup(
      'admission-failed',
      recordingContext(),
      () => {
        throw new Error('now')
      },
      rolesOrNull
    )
    pending.catch(() => undefined)
    expect(pending).toBeInstanceOf(Promise)
  })
})
