import type { Annotation, FailureEvent, RequestEvent, TurnEvent } from './events'
import { describe, expect, flushPromises, it } from '@hyperfrontend/testing'
import { checkAnnotation, copyAnnotations, duration, emitEvent, errorName, failureCause, formatEvent } from './events'
import { httpError } from './http-error'

/**
 * Builds a request event, a routed `GET` answered 200 unless fields say otherwise.
 *
 * @param fields - The fields that differ.
 * @returns A complete request event.
 */
const requestEvent = (fields: Partial<RequestEvent> = {}): RequestEvent => ({
  type: 'request',
  method: 'GET',
  route: 'hello',
  path: null,
  status: 200,
  outcome: 'sent',
  durationMs: 3,
  annotations: {},
  ...fields,
})

/**
 * Builds a failure event, a failed step of a routed `GET` unless fields say otherwise.
 *
 * @param fields - The fields that differ.
 * @returns A complete failure event.
 */
const failureEvent = (fields: Partial<FailureEvent> = {}): FailureEvent => ({
  type: 'failure',
  code: 'step-failed',
  name: 'TypeError',
  method: 'GET',
  route: 'hello',
  path: null,
  ...fields,
})

/**
 * Builds a turn event, a completed first turn of the schedule `collect` unless fields say otherwise.
 *
 * @param fields - The fields that differ.
 * @returns A complete turn event.
 */
const turnEvent = (fields: Partial<TurnEvent> = {}): TurnEvent => ({
  type: 'turn',
  schedule: 'collect',
  outcome: 'completed',
  durationMs: 61012,
  failures: 0,
  sinceCompletionMs: null,
  annotations: {},
  ...fields,
})

/**
 * Catches what a call throws.
 *
 * @param run - The call.
 * @returns `Name: message` of the thrown error, or `null` when nothing was thrown.
 */
const thrownBy = (run: () => void): string | null => {
  try {
    run()
    return null
  } catch (error) {
    return `${(error as Error).name}: ${(error as Error).message}`
  }
}

const NAME_MESSAGE =
  'TypeError: annotate: the name must be a lower-case letter followed by up to 31 lower-case letters, digits, "_" or "-".'
const VALUE_MESSAGE = 'TypeError: annotate: the value must be a string, a finite number or a boolean.'

/**
 * Builds an error whose `name` is whatever the spec says, a non-string included.
 *
 * @param name - What the error carries under `name`.
 * @returns The error.
 */
const named = (name: unknown): Error => Object.assign(new Error('the message'), { name })

/**
 * Formats a request event that carries one annotation and returns what was written for its value.
 *
 * @param value - The annotated value.
 * @returns The text after `note=`.
 */
const written = (value: string | number | boolean): string =>
  formatEvent(requestEvent({ annotations: { note: value } })).split(' note=')[1] as string

describe('errorName', () => {
  it('names an error', () => {
    expect(errorName(new Error('the message'))).toBe('Error')
  })

  it('names a subclass of error', () => {
    expect(errorName(new RangeError('the message'))).toBe('RangeError')
  })

  it('names the abort error of an aborted signal', () => {
    const controller = new AbortController()
    controller.abort()
    expect(errorName(controller.signal.reason)).toBe('AbortError')
  })

  it('names an error whose name holds a dot, a dollar sign and an underscore', () => {
    expect(errorName(named('Store.$retry_2'))).toBe('Store.$retry_2')
  })

  it('names an error whose name has 64 characters', () => {
    expect(errorName(named('E'.repeat(64)))).toBe('E'.repeat(64))
  })

  it.each([
    ['a plain object that carries a name', { name: 'TypeError' }],
    ['an error whose name has a space', named('Type Error')],
    ['an error whose name has 65 characters', named('E'.repeat(65))],
    ['an error whose name starts with a digit', named('4xx')],
    ['an error whose name is empty', named('')],
    ['an error whose name ends with a line break', named('TypeError\n')],
    ['an error whose name is not a string', named(42)],
    ['null', null],
    ['undefined', undefined],
    ['a string', 'TypeError'],
    ['a function', () => 'TypeError'],
  ])('answers unknown for %s', (_title, value) => {
    expect(errorName(value)).toBe('unknown')
  })

  it('answers unknown for an error whose name is a getter that throws', () => {
    const error = Object.defineProperty(new Error('the message'), 'name', {
      get: () => {
        throw new Error('unreadable')
      },
    })
    expect(errorName(error)).toBe('unknown')
  })

  it('answers unknown for a proxy whose prototype cannot be read', () => {
    const proxy = new Proxy(
      {},
      {
        getPrototypeOf: () => {
          throw new Error('unreadable')
        },
      }
    )
    expect(errorName(proxy)).toBe('unknown')
  })
})

describe('duration', () => {
  it('measures a positive difference', () => {
    expect(duration(1000, 1042)).toBe(42)
  })

  it('rounds a fraction to whole milliseconds', () => {
    expect([duration(0, 2.4), duration(0, 2.5)]).toEqual([2, 3])
  })

  it('answers zero when the clock stepped backwards', () => {
    expect(duration(1042, 1000)).toBe(0)
  })
})

describe('failureCause', () => {
  it('carries the code of an HttpError as the cause', () => {
    expect(failureCause(httpError(503, 'store-busy'))).toEqual({ cause: 'store-busy' })
  })

  it.each([
    ['an error that is no HttpError', new RangeError('down')],
    ['an object that carries a code', { name: 'HttpError', status: 503, code: 'store-busy', headers: {} }],
    ['a string', 'store-busy'],
    ['undefined', undefined],
  ])('has no member for %s', (_title, error) => {
    expect(Object.keys(failureCause(error))).toEqual([])
  })
})

describe('checkAnnotation', () => {
  it.each([
    ['a string', ''],
    ['a negative fraction', -1.5],
    ['a boolean', false],
  ])('takes %s as a value', (_title, value) => {
    expect(thrownBy(() => checkAnnotation('subject', value))).toBeNull()
  })

  it('takes a name of 32 characters with digits, an underscore and a hyphen', () => {
    expect(thrownBy(() => checkAnnotation(`a0_-${'b'.repeat(28)}`, true))).toBeNull()
  })

  it.each([
    ['an upper-case letter', 'Subject'],
    ['a leading digit', '1st'],
    ['a leading underscore', '_private'],
    ['33 characters', 'a'.repeat(33)],
    ['a space', 'a b'],
    ['a trailing line break', 'subject\n'],
    ['nothing', ''],
    ['no string at all', 7],
  ])('throws the fixed error for a name with %s', (_title, name) => {
    expect(thrownBy(() => checkAnnotation(name, 'value'))).toBe(NAME_MESSAGE)
  })

  it.each([
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['an object', { id: 7 }],
    ['null', null],
    ['undefined', undefined],
    ['a bigint', 7n],
  ])('throws the fixed error for a value that is %s', (_title, value) => {
    expect(thrownBy(() => checkAnnotation('subject', value))).toBe(VALUE_MESSAGE)
  })

  it('judges the name before the value', () => {
    expect(thrownBy(() => checkAnnotation('Bad Name', Number.NaN))).toBe(NAME_MESSAGE)
  })
})

describe('copyAnnotations', () => {
  it('copies the fields in the order of the map', () => {
    const annotations = new Map<string, Annotation>([
      ['second', 2],
      ['first', 'one'],
      ['cached', false],
    ])
    expect(Object.entries(copyAnnotations(annotations))).toEqual([
      ['second', 2],
      ['first', 'one'],
      ['cached', false],
    ])
  })

  it('returns a frozen object without a prototype', () => {
    const copy = copyAnnotations(new Map<string, Annotation>([['subject', 'u1']]))
    expect([Object.isFrozen(copy), Object.getPrototypeOf(copy)]).toEqual([true, null])
  })

  it('carries a field named like a member of every object as its own entry', () => {
    const copy = copyAnnotations(new Map<string, Annotation>([['constructor', 'mine']]))
    expect(Object.entries(copy)).toEqual([['constructor', 'mine']])
  })
})

describe('emitEvent', () => {
  it('hands the event to the sink', () => {
    const received: unknown[] = []
    const event = failureEvent()
    emitEvent((given) => void received.push(given), event)
    expect(received).toEqual([event])
  })

  it('stays silent without a sink', () => {
    expect(() => emitEvent(undefined, failureEvent())).not.toThrow()
  })

  it('ignores a sink that throws', () => {
    const sink = (): void => {
      throw new Error('the sink failed')
    }
    expect(() => emitEvent(sink, failureEvent())).not.toThrow()
  })

  it('ignores a sink that returns a promise that rejects', async () => {
    emitEvent(async () => {
      throw new Error('the shipper failed')
    }, failureEvent())
    // why: the runner fails this file on an unhandled rejection, so reaching the assertion is the proof
    expect(await flushPromises()).toBeUndefined()
  })

  it('never waits for a sink that returns a promise', () => {
    let settled = false
    const sink = async (): Promise<void> => {
      await flushPromises()
      settled = true
    }
    emitEvent(sink, failureEvent())
    expect(settled).toBe(false)
  })

  it('ignores a sink that returns a thenable whose then throws', () => {
    const thenable = {
      then: (): void => {
        throw new Error('the thenable failed')
      },
    }
    expect(() => emitEvent((() => thenable) as unknown as () => void, failureEvent())).not.toThrow()
  })

  it('ignores a sink that returns an object whose then cannot be read', () => {
    const unreadable = Object.defineProperty({}, 'then', {
      get: () => {
        throw new Error('unreadable')
      },
    })
    expect(() => emitEvent((() => unreadable) as unknown as () => void, failureEvent())).not.toThrow()
  })

  it.each([
    ['null', null],
    ['a number', 7],
    ['an object without a then', { ok: true }],
    ['an object whose then is not a function', { then: 'later' }],
  ])('accepts a sink that returns %s', (_title, returned) => {
    expect(() => emitEvent((() => returned) as unknown as () => void, failureEvent())).not.toThrow()
  })
})

describe('formatEvent', () => {
  it('formats a routed request', () => {
    expect(formatEvent(requestEvent())).toBe('request method=GET route=hello status=200 outcome=sent ms=3')
  })

  it('formats a request no route claimed with its path and its annotations', () => {
    const event = requestEvent({ route: null, path: '/nothing', status: 404, durationMs: 1, annotations: { failure: 'not-found' } })
    expect(formatEvent(event)).toBe('request method=GET path=/nothing status=404 outcome=sent ms=1 failure=not-found')
  })

  it('quotes a path that holds a space', () => {
    const event = requestEvent({
      method: 'POST',
      route: null,
      path: '/a b',
      status: 413,
      durationMs: 2,
      annotations: { failure: 'body-too-large' },
    })
    expect(formatEvent(event)).toBe('request method=POST path="/a b" status=413 outcome=sent ms=2 failure=body-too-large')
  })

  it('formats a failure of a routed request', () => {
    expect(formatEvent(failureEvent())).toBe('failure code=step-failed name=TypeError method=GET route=hello')
  })

  it('formats a body that fell silent, cut by the kernel, with its place', () => {
    expect(formatEvent(failureEvent({ code: 'request-idle', name: 'Error', method: 'POST', route: 'archives.upload' }))).toBe(
      'failure code=request-idle name=Error method=POST route=archives.upload'
    )
  })

  it('formats a stream cut after its head by an HttpError, with its code as the cause', () => {
    expect(
      formatEvent(
        failureEvent({ code: 'stream-failed', name: 'HttpError', method: 'POST', route: 'archives.upload', cause: 'body-too-large' })
      )
    ).toBe('failure code=stream-failed name=HttpError method=POST route=archives.upload cause=body-too-large')
  })

  it('formats a failure of a connection without the fields it lacks', () => {
    expect(formatEvent(failureEvent({ code: 'request-timeout', name: 'Error', method: null, route: null }))).toBe(
      'failure code=request-timeout name=Error'
    )
  })

  it('formats a failure of a request no route claimed with its path', () => {
    expect(formatEvent(failureEvent({ route: null, path: '/tickets/7' }))).toBe(
      'failure code=step-failed name=TypeError method=GET path=/tickets/7'
    )
  })

  it('formats a request whose target was refused with neither a route nor a path', () => {
    const event = requestEvent({ route: null, status: 400, annotations: { failure: 'malformed-target' } })
    expect(formatEvent(event)).toBe('request method=GET status=400 outcome=sent ms=3 failure=malformed-target')
  })

  it('writes the route and leaves the path out when an event carries both', () => {
    expect(formatEvent(requestEvent({ path: '/hello/world' }))).toBe('request method=GET route=hello status=200 outcome=sent ms=3')
  })

  it('writes annotations in the order of the object keys', () => {
    expect(formatEvent(requestEvent({ annotations: { subject: 'u1', failure: 'internal', attempt: 2 } }))).toBe(
      'request method=GET route=hello status=200 outcome=sent ms=3 subject=u1 failure=internal attempt=2'
    )
  })

  it('writes a boolean and a number bare', () => {
    expect([written(true), written(false), written(-1.5), written(0)]).toEqual(['true', 'false', '-1.5', '0'])
  })

  it('writes every character of the bare set bare', () => {
    expect(written('Az09_.:/@+-')).toBe('Az09_.:/@+-')
  })

  it('quotes an empty string', () => {
    expect(written('')).toBe('""')
  })

  it.each([
    ['an equals sign', 'a=b', '"a=b"'],
    ['a comma', 'a,b', '"a,b"'],
    ['a tilde, the last character left as it is', '~', '"~"'],
  ])('quotes a value that holds %s', (_title, value, expected) => {
    expect(written(value)).toBe(expected)
  })

  it.each([
    ['a line feed', 'a\nb', '"a\\u000ab"'],
    ['a carriage return', 'a\rb', '"a\\u000db"'],
    ['a tab', 'a\tb', '"a\\u0009b"'],
    ['a delete character', 'a\u007fb', '"a\\u007fb"'],
    ['a letter outside ASCII', 'w\u00f6rld', '"w\\u00f6rld"'],
    ['a line separator', 'a\u2028b', '"a\\u2028b"'],
    ['a right-to-left override', 'a\u202eb', '"a\\u202eb"'],
    ['a character outside the basic plane, one unit at a time', '\u{1f600}', '"\\ud83d\\ude00"'],
  ])('escapes %s', (_title, value, expected) => {
    expect(written(value)).toBe(expected)
  })

  it('escapes a quote and a backslash with a backslash', () => {
    expect(written('say "hi" \\ bye')).toBe('"say \\"hi\\" \\\\ bye"')
  })

  it('writes a value of 256 bare characters whole', () => {
    expect(written('a'.repeat(256))).toBe('a'.repeat(256))
  })

  it('cuts a longer value to 256 units and quotes it', () => {
    expect(written('a'.repeat(257))).toBe(`"${'a'.repeat(256)}"`)
  })

  it('cuts before it escapes, so a long value of escaped characters keeps 256 of them', () => {
    expect(written('"'.repeat(300))).toBe(`"${'\\"'.repeat(256)}"`)
  })

  it('writes the client and the host of a request ahead of its annotations, when the event carries them', () => {
    expect(formatEvent(requestEvent({ client: '2001:db8::7', host: 'runs.example.com', annotations: { cache: 'hit' } }))).toBe(
      'request method=GET route=hello status=200 outcome=sent ms=3 client=2001:db8::7 host=runs.example.com cache=hit'
    )
  })

  it('quotes a host that is not a bare word', () => {
    expect(formatEvent(requestEvent({ host: 'a b' }))).toBe('request method=GET route=hello status=200 outcome=sent ms=3 host="a b"')
  })

  it('quotes an annotation name that is not a bare word', () => {
    expect(formatEvent(requestEvent({ annotations: { 'a b': 1 } }))).toBe(
      'request method=GET route=hello status=200 outcome=sent ms=3 "a b"=1'
    )
  })

  it('never writes a line break', () => {
    const lines = [
      formatEvent(requestEvent({ method: 'GET\r\nX', route: 'a\nb', annotations: { 'c\nd': 'e\u2028f\u2029g\u0085h' } })),
      formatEvent(requestEvent({ route: null, path: '/a\nb' })),
      formatEvent(failureEvent({ code: 'a\nb', name: 'c\rd', method: 'e\nf', route: null, path: 'g\nh' })),
    ]
    expect(lines.filter((line) => /[\n\r\u0085\u2028\u2029]/.test(line))).toEqual([])
  })

  it('formats a completed turn with the time since the last completion and its annotations', () => {
    const event = turnEvent({ sinceCompletionMs: 3600210, annotations: { result: 'collected', frontier: '2026-11-24' } })
    expect(formatEvent(event)).toBe(
      'turn schedule=collect outcome=completed ms=61012 failures=0 since=3600210 result=collected frontier=2026-11-24'
    )
  })

  it('formats a failed turn with its failures in a row and what it annotated, the failure last', () => {
    const event = turnEvent({
      outcome: 'failed',
      durationMs: 4310,
      failures: 2,
      sinceCompletionMs: 7200431,
      annotations: { kind: 'unavailable', requests: 4, failure: 'NpmStatsError' },
    })
    expect(formatEvent(event)).toBe(
      'turn schedule=collect outcome=failed ms=4310 failures=2 since=7200431 kind=unavailable requests=4 failure=NpmStatsError'
    )
  })

  it('leaves the time since the last completion out of a turn that has none', () => {
    expect(formatEvent(turnEvent({ schedule: 'work', durationMs: 0, annotations: { result: 'idle' } }))).toBe(
      'turn schedule=work outcome=completed ms=0 failures=0 result=idle'
    )
  })

  it('writes a time since the last completion of 0', () => {
    expect(formatEvent(turnEvent({ sinceCompletionMs: 0 }))).toBe('turn schedule=collect outcome=completed ms=61012 failures=0 since=0')
  })

  it.each(['completed', 'failed', 'timed-out', 'stopped', 'lease-lost'] as const)('writes the outcome %s bare', (outcome) => {
    expect(formatEvent(turnEvent({ outcome })).split(' ')[2]).toBe(`outcome=${outcome}`)
  })

  it('quotes the value of an annotation of a turn that holds a space', () => {
    expect(formatEvent(turnEvent({ durationMs: 5, annotations: { result: 'nothing new' } }))).toBe(
      'turn schedule=collect outcome=completed ms=5 failures=0 result="nothing new"'
    )
  })

  it('formats a failure of a schedule with its schedule and the cause', () => {
    const event = failureEvent({
      code: 'schedule-memory-write',
      name: 'HttpError',
      method: null,
      route: null,
      schedule: 'backup',
      cause: 'store-busy',
    })
    expect(formatEvent(event)).toBe('failure code=schedule-memory-write name=HttpError schedule=backup cause=store-busy')
  })

  it('formats a failure of a request with a cause and no schedule', () => {
    const event = failureEvent({ code: 'rate-limit-store-failed', name: 'HttpError', route: 'runs.read', cause: 'store-unavailable' })
    expect(formatEvent(event)).toBe(
      'failure code=rate-limit-store-failed name=HttpError method=GET route=runs.read cause=store-unavailable'
    )
  })

  it('formats a failure of a schedule that has no cause', () => {
    const event = failureEvent({ code: 'schedule-memory-ahead', name: 'RangeError', method: null, route: null, schedule: 'backup' })
    expect(formatEvent(event)).toBe('failure code=schedule-memory-ahead name=RangeError schedule=backup')
  })

  it('never writes a line break in the line of a turn', () => {
    const line = formatEvent(turnEvent({ schedule: 'a\nb', annotations: { 'c\nd': 'e\u2028f\u2029g\u0085h' } }))
    expect(/[\n\r\u0085\u2028\u2029]/.test(line)).toBe(false)
  })
})
