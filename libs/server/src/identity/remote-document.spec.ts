import type { HandClock } from '../service/__test-utils__/hand-clock'
import type { HttpError } from '../service/http-error'
import type { ScriptedFetch, ScriptStep } from './__test-utils__/scripted-fetch'
import type { RemoteDocument } from './remote-document'
import type { HttpAnswer, IdentityContext, RemoteDocumentOptions } from './types'
import { createDeferred, describe, expect, flushPromises, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { recordingContext } from './__test-utils__/requests'
import { jsonAnswer, scriptedFetch, textAnswer } from './__test-utils__/scripted-fetch'
import { documentOptionProblems, remoteDocument, resolveDocumentOptions } from './remote-document'

/** A cache under test with everything a spec drives it by. */
interface Bench {
  /** The cache: its document is the `v` member of the body fetched. */
  readonly cache: RemoteDocument<string>
  /** The clock the cache counts on. */
  readonly clock: HandClock
  /** The scripted provider. */
  readonly provider: ScriptedFetch
}

const ADDRESS = 'https://issuer.example/jwks'
const UNAVAILABLE = { status: 503, code: 'identity-unavailable' }

/**
 * Builds a cache over a scripted provider on a hand clock. The acceptor keeps the `v` member of a body and refuses a body without one.
 *
 * @param steps - The provider's script.
 * @param options - Numbers that replace the defaults of the cache.
 * @returns The cache, the clock and the provider.
 */
const bench = (steps: readonly ScriptStep[], options?: RemoteDocumentOptions): Bench => {
  const clock = handClock()
  const provider = scriptedFetch(steps)
  const cache = remoteDocument<string>({
    url: ADDRESS,
    failureCode: 'jwks-fetch-failed',
    accept: (body) => (typeof body['v'] === 'string' ? body['v'] : null),
    options: resolveDocumentOptions(options),
    http: provider.http,
    clock,
  })
  return { cache, clock, provider }
}

const version = (v: string): HttpAnswer => jsonAnswer(200, { v })

/**
 * Settles a read into what a spec asserts on.
 *
 * @param pending - The read.
 * @returns The document, or the status and code it rejected with.
 */
const outcome = (pending: Promise<string>): Promise<unknown> =>
  pending.then(
    (document) => document,
    (error: HttpError) => ({ status: error.status, code: error.code })
  )

/**
 * Builds the context of a job whose own sink fails: its `report` throws whatever it is told.
 *
 * @returns A context that records nothing.
 */
const withFailingSink = (): IdentityContext => ({
  ...recordingContext(),
  report: () => {
    throw new Error('the sink of the job failed')
  },
})

describe('remoteDocument', () => {
  it('fetches on first use and resolves with the document', async () => {
    const { cache } = bench([version('one')])
    expect(await cache.get(recordingContext())).toBe('one')
  })

  it('fetches nothing before the first use', () => {
    expect(bench([version('one')]).provider.calls).toEqual([])
  })

  it('asks with GET, the JSON accept header, no body, the bounds of its options and no signal', async () => {
    const { cache, provider } = bench([version('one')], { timeoutMs: 2500, maxBytes: 4096 })
    await cache.get(recordingContext())
    expect(provider.calls).toEqual([
      { url: ADDRESS, method: 'GET', headers: { Accept: 'application/json' }, body: null, maxBytes: 4096, timeoutMs: 2500, signal: null },
    ])
  })

  it('does not fetch again within the refresh time', async () => {
    const { cache, clock, provider } = bench([version('one')])
    await cache.get(recordingContext())
    clock.shift(599999)
    await cache.get(recordingContext())
    expect(provider.calls).toHaveLength(1)
  })

  it('shares one fetch between two first uses made at once', async () => {
    const { cache, provider } = bench([version('one')])
    const both = await Promise.all([cache.get(recordingContext()), cache.get(recordingContext())])
    expect({ both, calls: provider.calls.length }).toEqual({ both: ['one', 'one'], calls: 1 })
  })

  it('answers from the old document without waiting once the refresh time has passed, and starts one fetch beside it', async () => {
    const held = createDeferred<HttpAnswer>()
    const { cache, clock, provider } = bench([version('one'), held.promise])
    await cache.get(recordingContext())
    clock.shift(600000)
    const answers = [await cache.get(recordingContext()), await cache.get(recordingContext())]
    held.resolve(version('two'))
    expect({ answers, calls: provider.calls.length }).toEqual({ answers: ['one', 'one'], calls: 2 })
  })

  it('gives the next request the new document once the fetch beside it has landed', async () => {
    const { cache, clock } = bench([version('one'), version('two')])
    await cache.get(recordingContext())
    clock.shift(600000)
    await cache.get(recordingContext())
    await flushPromises()
    expect(await cache.get(recordingContext())).toBe('two')
  })

  it('counts the age of a document from the moment its fetch was accepted', async () => {
    const held = createDeferred<HttpAnswer>()
    const { cache, clock, provider } = bench([held.promise])
    const first = cache.get(recordingContext())
    clock.shift(4000)
    held.resolve(version('one'))
    await first
    clock.shift(599999)
    await cache.get(recordingContext())
    expect(provider.calls).toHaveLength(1)
  })

  it('keeps no request with a usable document waiting on a provider that never answers', async () => {
    const never = createDeferred<HttpAnswer>()
    const { cache, clock } = bench([version('one'), never.promise])
    await cache.get(recordingContext())
    clock.shift(600000)
    expect([await cache.get(recordingContext()), await cache.get(recordingContext())]).toEqual(['one', 'one'])
  })

  it('reports one failure, through the context of the request that started the fetch, when the provider times out', async () => {
    const never = createDeferred<HttpAnswer>()
    const { cache, clock } = bench([version('one'), never.promise])
    await cache.get(recordingContext())
    clock.shift(600000)
    const starter = recordingContext()
    const other = recordingContext()
    await cache.get(starter)
    await cache.get(other)
    const timeout = new Error('identity http: the call timed out')
    never.reject(timeout)
    await flushPromises()
    expect({ starter: starter.reports, other: other.reports }).toEqual({ starter: [['jwks-fetch-failed', timeout]], other: [] })
  })

  it('keeps the old document after a refresh that failed', async () => {
    const { cache, clock } = bench([version('one'), new Error('down')])
    await cache.get(recordingContext())
    clock.shift(600000)
    await cache.get(recordingContext())
    await flushPromises()
    expect(await cache.get(recordingContext())).toBe('one')
  })

  it('starts no second fetch beside a request before the cooldown has passed', async () => {
    const { cache, clock, provider } = bench([version('one'), new Error('down'), version('two')])
    await cache.get(recordingContext())
    clock.shift(600000)
    await cache.get(recordingContext())
    await flushPromises()
    clock.shift(29999)
    await cache.get(recordingContext())
    expect(provider.calls).toHaveLength(2)
  })

  it('starts the next fetch beside a request once the cooldown has passed', async () => {
    const { cache, clock, provider } = bench([version('one'), new Error('down'), version('two')])
    await cache.get(recordingContext())
    clock.shift(600000)
    await cache.get(recordingContext())
    await flushPromises()
    clock.shift(30000)
    await cache.get(recordingContext())
    expect(provider.calls).toHaveLength(3)
  })

  it('uses a document one millisecond short of the stale limit', async () => {
    const { cache, clock } = bench([version('one'), new Error('down')])
    await cache.get(recordingContext())
    clock.shift(86399999)
    expect(await cache.get(recordingContext())).toBe('one')
  })

  it('waits for a fetch once the document is past the stale limit, and takes the new one', async () => {
    const { cache, clock } = bench([version('one'), version('two')])
    await cache.get(recordingContext())
    clock.shift(86400000)
    expect(await cache.get(recordingContext())).toBe('two')
  })

  it('answers 503 past the stale limit when the fetch fails', async () => {
    const { cache, clock } = bench([version('one'), new Error('down')])
    await cache.get(recordingContext())
    clock.shift(86400000)
    expect(await outcome(cache.get(recordingContext()))).toEqual(UNAVAILABLE)
  })

  it('answers 503 when the first fetch fails', async () => {
    const { cache } = bench([new Error('down')])
    expect(await outcome(cache.get(recordingContext()))).toEqual(UNAVAILABLE)
  })

  it('answers 503 at once, without a fetch, to the next use within the cooldown of a failed first fetch', async () => {
    const { cache, clock, provider } = bench([new Error('down'), version('one')])
    await outcome(cache.get(recordingContext()))
    clock.shift(29999)
    expect({ answer: await outcome(cache.get(recordingContext())), calls: provider.calls.length }).toEqual({
      answer: UNAVAILABLE,
      calls: 1,
    })
  })

  it('fetches again once the cooldown of a failed first fetch has passed', async () => {
    const { cache, clock } = bench([new Error('down'), version('one')])
    await outcome(cache.get(recordingContext()))
    clock.shift(30000)
    expect(await cache.get(recordingContext())).toBe('one')
  })

  it('counts the cooldown between the starts of two attempts', async () => {
    const held = createDeferred<HttpAnswer>()
    const { cache, clock } = bench([held.promise, version('one')])
    const first = outcome(cache.get(recordingContext()))
    clock.shift(30000)
    held.reject(new Error('down'))
    await first
    expect(await cache.get(recordingContext())).toBe('one')
  })

  it('counts a clock set back below the time of the document as past every bound', async () => {
    const { cache, clock, provider } = bench([version('one'), version('two')])
    await cache.get(recordingContext())
    clock.shift(-1)
    expect({ document: await cache.get(recordingContext()), calls: provider.calls.length }).toEqual({ document: 'two', calls: 2 })
  })

  it('rejects a waiter whose signal aborts with 503', async () => {
    const held = createDeferred<HttpAnswer>()
    const { cache } = bench([held.promise])
    const context = recordingContext()
    const waiting = outcome(cache.get(context))
    context.abort()
    expect(await waiting).toEqual(UNAVAILABLE)
  })

  it('lets the fetch go on for the others when one waiter leaves', async () => {
    const held = createDeferred<HttpAnswer>()
    const { cache } = bench([held.promise])
    const leaving = recordingContext()
    const left = outcome(cache.get(leaving))
    const staying = cache.get(recordingContext())
    leaving.abort()
    await left
    held.resolve(version('one'))
    expect(await staying).toBe('one')
  })

  it('keeps the document a fetch brought after the request that started it has left', async () => {
    const held = createDeferred<HttpAnswer>()
    const { cache, provider } = bench([held.promise])
    const starter = recordingContext()
    const left = outcome(cache.get(starter))
    starter.abort()
    await left
    held.resolve(version('one'))
    await flushPromises()
    expect({ document: await cache.get(recordingContext()), calls: provider.calls.length }).toEqual({ document: 'one', calls: 1 })
  })

  it('rejects a waiter whose signal had aborted before it came', async () => {
    const held = createDeferred<HttpAnswer>()
    const { cache } = bench([held.promise])
    const context = recordingContext()
    context.abort()
    expect(await outcome(cache.get(context))).toEqual(UNAVAILABLE)
  })

  for (const [title, step] of [
    ['an answer that is not 200', jsonAnswer(404, { v: 'one' })],
    ['a 302', jsonAnswer(302, { v: 'one' })],
    ['a body that is no JSON object', textAnswer(200, '["one"]')],
    ['a body that is not UTF-8', { status: 200, body: new Uint8Array([0x7b, 0xff, 0x7d]) }],
    ['a body the acceptor refuses', jsonAnswer(200, { other: 'one' })],
    ['a rejection', new Error('down')],
    [
      'an HTTP function that throws',
      () => {
        throw new Error('thrown')
      },
    ],
  ] as const) {
    it(`counts ${title} as a failed fetch`, async () => {
      const { cache } = bench([step as ScriptStep])
      const context = recordingContext()
      const answer = await outcome(cache.get(context))
      expect({ answer, reported: context.reports.map(([code]) => code) }).toEqual({ answer: UNAVAILABLE, reported: ['jwks-fetch-failed'] })
    })
  }

  it('reports a refused document with an error that holds neither the address nor the body', async () => {
    const { cache } = bench([jsonAnswer(200, { other: 'marker-value-given' })])
    const context = recordingContext()
    await outcome(cache.get(context))
    expect(context.reports.map(([, error]) => String(error))).toEqual([
      'Error: identity: a document was not answered with 200 and a JSON object, or was refused',
    ])
  })

  it('waits for an acceptor that takes time', async () => {
    const clock = handClock()
    const cache = remoteDocument({
      url: ADDRESS,
      failureCode: 'discovery-failed',
      accept: (body) => Promise.resolve(body['v'] as string),
      options: resolveDocumentOptions(undefined),
      http: scriptedFetch([version('one')]).http,
      clock,
    })
    expect(await cache.get(recordingContext())).toBe('one')
  })

  it('counts an acceptor that throws as a failed fetch, under the code it was built with', async () => {
    const fault = new Error('acceptor')
    const cache = remoteDocument<string>({
      url: ADDRESS,
      failureCode: 'discovery-failed',
      accept: () => {
        throw fault
      },
      options: resolveDocumentOptions(undefined),
      http: scriptedFetch([version('one')]).http,
      clock: handClock(),
    })
    const context = recordingContext()
    await outcome(cache.get(context))
    expect(context.reports).toEqual([['discovery-failed', fault]])
  })

  it('leaves no unhandled rejection behind a fetch nobody waits for', async () => {
    const unhandled: unknown[] = []
    const listener = (reason: unknown): void => void unhandled.push(reason)
    process.on('unhandledRejection', listener)
    try {
      const { cache, clock } = bench([version('one'), new Error('down')])
      await cache.get(recordingContext())
      clock.shift(600000)
      await cache.get(recordingContext())
      await flushPromises()
      await flushPromises()
    } finally {
      process.off('unhandledRejection', listener)
    }
    expect(unhandled).toEqual([])
  })

  it('leaves no unhandled rejection behind a fetch nobody waits for when the report of its failure throws', async () => {
    const unhandled: unknown[] = []
    const listener = (reason: unknown): void => void unhandled.push(reason)
    process.on('unhandledRejection', listener)
    try {
      const { cache, clock } = bench([version('one'), new Error('down')])
      await cache.get(recordingContext())
      clock.shift(600000)
      await cache.get(withFailingSink())
      await flushPromises()
      await flushPromises()
    } finally {
      process.off('unhandledRejection', listener)
    }
    expect(unhandled).toEqual([])
  })

  it('answers 503 to the request that waits for a fetch when the report of its failure throws', async () => {
    const { cache } = bench([new Error('down')])
    expect(await outcome(cache.get(withFailingSink()))).toEqual(UNAVAILABLE)
  })

  it('fetches again after a failure whose report threw, once the cooldown has passed', async () => {
    const { cache, clock } = bench([new Error('down'), version('two')])
    await outcome(cache.get(withFailingSink()))
    clock.shift(30000)
    expect(await cache.get(recordingContext())).toBe('two')
  })
})

describe('remoteDocument, the forced refetch', () => {
  it('fetches once and resolves with the new document', async () => {
    const { cache, clock, provider } = bench([version('one'), version('two')])
    await cache.get(recordingContext())
    clock.shift(30000)
    expect({ document: await cache.refetch(recordingContext()), calls: provider.calls.length }).toEqual({ document: 'two', calls: 2 })
  })

  it('does not fetch within the cooldown, and resolves with the current document', async () => {
    const { cache, clock, provider } = bench([version('one'), version('two')])
    await cache.get(recordingContext())
    clock.shift(29999)
    expect({ document: await cache.refetch(recordingContext()), calls: provider.calls.length }).toEqual({ document: 'one', calls: 1 })
  })

  it('joins a fetch in flight', async () => {
    const held = createDeferred<HttpAnswer>()
    const { cache, clock, provider } = bench([version('one'), held.promise])
    await cache.get(recordingContext())
    clock.shift(30000)
    const both = [cache.refetch(recordingContext()), cache.refetch(recordingContext())]
    held.resolve(version('two'))
    expect({ documents: await Promise.all(both), calls: provider.calls.length }).toEqual({ documents: ['two', 'two'], calls: 2 })
  })

  it('resolves with the document it had when the fetch fails', async () => {
    const { cache, clock } = bench([version('one'), new Error('down')])
    await cache.get(recordingContext())
    clock.shift(30000)
    expect(await cache.refetch(recordingContext())).toBe('one')
  })

  it('reports the failed fetch once', async () => {
    const { cache, clock } = bench([version('one'), new Error('down')])
    await cache.get(recordingContext())
    clock.shift(30000)
    const context = recordingContext()
    await cache.refetch(context)
    expect(context.reports.map(([code]) => code)).toEqual(['jwks-fetch-failed'])
  })

  it('rejects with 503 when the signal of the request that waits aborts', async () => {
    const held = createDeferred<HttpAnswer>()
    const { cache, clock } = bench([version('one'), held.promise])
    await cache.get(recordingContext())
    clock.shift(30000)
    const context = recordingContext()
    const waiting = outcome(cache.refetch(context))
    context.abort()
    expect(await waiting).toEqual(UNAVAILABLE)
  })
})

describe('resolveDocumentOptions', () => {
  it('fills in every default', () => {
    expect(resolveDocumentOptions(undefined)).toEqual({
      cooldownMs: 30000,
      refreshMs: 600000,
      maxStaleMs: 86400000,
      timeoutMs: 5000,
      maxBytes: 262144,
    })
  })

  it('keeps the numbers that were given', () => {
    expect(resolveDocumentOptions({ cooldownMs: 1000, maxBytes: 1024 })).toEqual({
      cooldownMs: 1000,
      refreshMs: 600000,
      maxStaleMs: 86400000,
      timeoutMs: 5000,
      maxBytes: 1024,
    })
  })

  it('freezes what it returns', () => {
    expect(Object.isFrozen(resolveDocumentOptions({}))).toBe(true)
  })

  it('takes a number set to undefined as left out', () => {
    expect(resolveDocumentOptions({ cooldownMs: undefined, refreshMs: 60000, maxBytes: undefined })).toEqual({
      cooldownMs: 30000,
      refreshMs: 60000,
      maxStaleMs: 86400000,
      timeoutMs: 5000,
      maxBytes: 262144,
    })
  })
})

describe('documentOptionProblems', () => {
  it('lists nothing for options that were left out', () => {
    expect(documentOptionProblems('keySets', undefined)).toEqual([])
  })

  it('lists nothing for an empty object', () => {
    expect(documentOptionProblems('keySets', {})).toEqual([])
  })

  it('lists nothing for every number at its lowest bound', () => {
    expect(
      documentOptionProblems('keySets', { cooldownMs: 1000, refreshMs: 1000, maxStaleMs: 1000, timeoutMs: 100, maxBytes: 1024 })
    ).toEqual([])
  })

  it('lists nothing for every number at its highest bound', () => {
    const highest = { cooldownMs: 3600000, refreshMs: 86400000, maxStaleMs: 604800000, timeoutMs: 30000, maxBytes: 1048576 }
    expect(documentOptionProblems('documents', highest)).toEqual([])
  })

  for (const value of [null, 'fast', 7]) {
    it(`asks for an object when given ${value === null ? 'null' : typeof value}`, () => {
      expect(documentOptionProblems('keySets', value)).toEqual(['"keySets" must be an object.'])
    })
  }

  it('lists every number out of range, in the order of the options', () => {
    const lowest = { cooldownMs: 999, refreshMs: 999, maxStaleMs: 999, timeoutMs: 99, maxBytes: 1023 }
    expect(documentOptionProblems('keySets', lowest)).toEqual([
      '"keySets.cooldownMs" must be an integer between 1000 and 3600000.',
      '"keySets.refreshMs" must be an integer between "keySets.cooldownMs" and 86400000.',
      '"keySets.maxStaleMs" must be an integer between "keySets.refreshMs" and 604800000.',
      '"keySets.timeoutMs" must be an integer between 100 and 30000.',
      '"keySets.maxBytes" must be an integer between 1024 and 1048576.',
    ])
  })

  it('lists every number above its range', () => {
    const highest = { cooldownMs: 3600001, refreshMs: 86400001, maxStaleMs: 604800001, timeoutMs: 30001, maxBytes: 1048577 }
    expect(documentOptionProblems('documents', highest)).toHaveLength(5)
  })

  it('refuses a refresh shorter than the cooldown, and nothing else', () => {
    expect(documentOptionProblems('keySets', { cooldownMs: 60000, refreshMs: 59999 })).toEqual([
      '"keySets.refreshMs" must be an integer between "keySets.cooldownMs" and 86400000.',
    ])
  })

  it('refuses a stale limit shorter than the refresh, and nothing else', () => {
    expect(documentOptionProblems('keySets', { refreshMs: 600000, maxStaleMs: 599999 })).toEqual([
      '"keySets.maxStaleMs" must be an integer between "keySets.refreshMs" and 604800000.',
    ])
  })

  it('compares a cooldown that was given with the refresh that was left out', () => {
    expect(documentOptionProblems('keySets', { cooldownMs: 600001 })).toEqual([
      '"keySets.refreshMs" must be an integer between "keySets.cooldownMs" and 86400000.',
    ])
  })

  it('lists nothing for a number set to undefined, which is one left out', () => {
    expect(documentOptionProblems('keySets', { cooldownMs: undefined, timeoutMs: undefined })).toEqual([])
  })

  it('still refuses a number set to null', () => {
    expect(documentOptionProblems('documents', { cooldownMs: null })).toEqual([
      '"documents.cooldownMs" must be an integer between 1000 and 3600000.',
    ])
  })

  it('refuses a member that is none of the five numbers, after the problems of the five', () => {
    expect(documentOptionProblems('documents', { maxBytes: 1, coolDownMs: 1000, timeout: undefined })).toEqual([
      '"documents.maxBytes" must be an integer between 1024 and 1048576.',
      '"documents.coolDownMs" is not an option.',
      '"documents.timeout" is not an option.',
    ])
  })

  it('refuses a number that is no integer without echoing it', () => {
    expect(documentOptionProblems('keySets', { timeoutMs: 'marker-value-given' })).toEqual([
      '"keySets.timeoutMs" must be an integer between 100 and 30000.',
    ])
  })
})
