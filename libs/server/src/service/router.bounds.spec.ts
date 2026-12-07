import type { BaseContext, ServiceRequest, ServiceResponse, StepContext } from './contract'
import type { RouteOptions } from './router'
import { describe, expect, it } from '@hyperfrontend/testing'
import { unknownOptionProblems } from './option-checks'
import { ROUTE_BOUNDS } from './route-bounds'
import { route, router } from './router'

const ok = (): ServiceResponse => ({ status: 200, headers: {}, body: null })

const NAMES = ['requestTimeoutMs', 'readIdleTimeoutMs', 'streamIdleTimeoutMs'] as const

/** A context that records, in one list, what is annotated, what the receiver gets and when the handler runs. */
interface Probe {
  /** The context handed to the router, with a receiver under the registered symbol. */
  readonly context: BaseContext
  /** Every annotation, receipt and handler call, in order. */
  readonly log: unknown[][]
}

/**
 * Builds a context whose receiver and annotations land in one ordered log.
 *
 * @returns The context and its ordered log.
 */
const probe = (): Probe => {
  const log: unknown[][] = []
  const context = {
    signal: new AbortController().signal,
    client: { address: '' },
    annotate: (name: string, value: unknown) => void log.push(['annotate', name, value]),
    report: () => undefined,
    [ROUTE_BOUNDS]: (bounds: unknown) => void log.push(['bounds', bounds]),
  }
  return { context, log }
}

/**
 * Builds a request for a path.
 *
 * @param method - The verb the router dispatches on.
 * @param path - The canonical path the router matches.
 * @returns A request with no query and no body.
 */
const request = (method: string, path: string): ServiceRequest =>
  ({ method, url: path, path, headers: {}, query: {}, params: {}, body: {} }) as unknown as ServiceRequest

/**
 * Builds a router over one table and calls it once.
 *
 * @param method - The request method.
 * @param path - The canonical path.
 * @param options - The options of the one route, `POST /upload`, or of a `GET /archive` beside it.
 * @returns The ordered log of the request's context.
 */
const dispatch = (method: string, path: string, options?: RouteOptions): unknown[][] => {
  const { context, log } = probe()
  const handler = (_request: unknown, received: StepContext): ServiceResponse => {
    log.push(['handler', typeof (received as unknown as Record<symbol, unknown>)[ROUTE_BOUNDS]])
    return ok()
  }
  const step = router({
    upload: route('POST', '/upload', handler, options),
    archive: route('GET', '/archive', handler, options),
  })
  try {
    void step(request(method, path), context, () => Promise.resolve(ok()))
  } catch {
    // why: a wrong method is refused with a thrown 405, and the log is what the case reads
  }
  return log
}

describe('route bounds', () => {
  it.each(NAMES)('keeps %s on the route', (name) => {
    expect(route('POST', '/upload', ok, { [name]: 30000 })).toEqual(expect.objectContaining({ [name]: 30000 }))
  })

  it('writes no member for a bound that is not set, not even one given as undefined', () => {
    expect(Object.keys(route('POST', '/upload', ok, { timeoutMs: 5, requestTimeoutMs: undefined }))).toEqual([
      'method',
      'pattern',
      'timeoutMs',
      'handler',
    ])
  })

  it('builds a route that sets none of the new options with exactly the members a router that knows only timeoutMs accepts', () => {
    expect(unknownOptionProblems({ ...route('GET', '/', ok) }, ['method', 'pattern', 'timeoutMs', 'handler'])).toEqual([])
  })

  it.each(NAMES)('refuses %s under another spelling in route', (name) => {
    expect(() => route('POST', '/upload', ok, { [name.toLowerCase()]: 1 } as RouteOptions)).toThrow(
      `"${name.toLowerCase()}" is not an option.`
    )
  })
})

describe('router bounds', () => {
  it.each(
    NAMES.flatMap(
      (name) =>
        [
          [name, 0],
          [name, -1],
          [name, 1.5],
          [name, '30000'],
          [name, 2147483648],
        ] as [string, unknown][]
    )
  )('refuses %s given as %p, naming the route', (name, value) => {
    expect(() =>
      router({ upload: { method: 'POST', pattern: '/upload', timeoutMs: undefined, [name]: value, handler: ok } as never })
    ).toThrow(`upload: "${name}" must be a positive integer.`)
  })

  it('lists the problems of the four bounds in a fixed order', () => {
    const faulty = {
      method: 'POST',
      pattern: '/upload',
      streamIdleTimeoutMs: 0,
      readIdleTimeoutMs: 0,
      requestTimeoutMs: 0,
      timeoutMs: 0,
      handler: ok,
    }
    expect(() => router({ upload: faulty as never })).toThrow(
      [
        'Invalid router options:',
        '  - upload: "timeoutMs" must be a positive integer.',
        '  - upload: "requestTimeoutMs" must be a positive integer.',
        '  - upload: "readIdleTimeoutMs" must be a positive integer.',
        '  - upload: "streamIdleTimeoutMs" must be a positive integer.',
      ].join('\n')
    )
  })

  it('refuses a bound under another spelling as a member that is no member of a route', () => {
    expect(() =>
      router({ upload: { method: 'POST', pattern: '/upload', timeoutMs: undefined, requestTimeoutMS: 1, handler: ok } as never })
    ).toThrow('upload: "requestTimeoutMS" is not an option.')
  })

  it('accepts the largest timer for each bound', () => {
    expect(() =>
      router({
        upload: route('POST', '/upload', ok, {
          requestTimeoutMs: 2147483647,
          readIdleTimeoutMs: 2147483647,
          streamIdleTimeoutMs: 2147483647,
        }),
      })
    ).not.toThrow()
  })

  it('sends the bounds a route sets at dispatch, after the route is named and before the handler runs', () => {
    expect(dispatch('POST', '/upload', { requestTimeoutMs: 900000, readIdleTimeoutMs: 30000 })).toEqual([
      ['annotate', 'route', 'upload'],
      ['bounds', { requestTimeoutMs: 900000, readIdleTimeoutMs: 30000 }],
      ['handler', 'function'],
    ])
  })

  it('sends them for a HEAD request a GET route answers', () => {
    expect(dispatch('HEAD', '/archive', { streamIdleTimeoutMs: 30000 })).toContainEqual(['bounds', { streamIdleTimeoutMs: 30000 }])
  })

  it('sends nothing for a request answered 405', () => {
    expect(dispatch('DELETE', '/upload', { requestTimeoutMs: 900000 })).toEqual([['annotate', 'route', 'upload']])
  })

  it('sends nothing for a path no route knows', () => {
    expect(dispatch('POST', '/elsewhere', { requestTimeoutMs: 900000 })).toEqual([])
  })

  it('sends nothing for a route that sets no bound', () => {
    expect(dispatch('POST', '/upload', { timeoutMs: 5000 })).toEqual([
      ['annotate', 'route', 'upload'],
      ['handler', 'function'],
    ])
  })

  it('sends them once under a deadline, and the handler context keeps the receiver', () => {
    expect(dispatch('POST', '/upload', { timeoutMs: 5000, streamIdleTimeoutMs: 30000 })).toEqual([
      ['annotate', 'route', 'upload'],
      ['bounds', { streamIdleTimeoutMs: 30000 }],
      ['handler', 'function'],
    ])
  })
})
