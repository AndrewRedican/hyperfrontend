import type { BaseContext, ServiceRequest } from '../../service/contract'
import { createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { assign, create, freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { canonicalTarget, queryView } from '../../service/request-target'

/** A context that keeps what was written to it, for a spec to assert on. */
export interface RecordingContext extends BaseContext {
  /** Every `annotate` call, in order, as `[name, value]`. */
  readonly annotations: [name: string, value: string | number | boolean][]
  /** Every `report` call, in order, as `[code, error]`. */
  readonly reports: [code: string, error: unknown][]
  /** Aborts the context's signal, as the kernel does when the exchange ends without a complete response. */
  abort(): void
}

/**
 * Builds a request the way the listener does: frozen, its headers in a frozen object without a prototype,
 * its path and query decoded from the target by the kernel's own functions.
 *
 * @param method - The request method, in upper case as Node hands it over.
 * @param target - The request target as sent: a path with an optional query. It must be one the kernel accepts.
 * @param headers - The request headers, names in lower case; none when omitted.
 * @returns The frozen request, with an unread body and no path parameters.
 *
 * @example Building a request that carries a bearer token
 * ```typescript
 * const request = requestFor('GET', '/reports/7?page=2', { authorization: 'Bearer abc.def.ghi' })
 * request.path // '/reports/7'
 * request.query.get('page') // '2'
 * ```
 */
export function requestFor(method: string, target: string, headers: Readonly<Record<string, string>> = {}): ServiceRequest {
  const canonical = canonicalTarget(target)
  if (canonical === null) {
    throw createTypeError('requestFor: the target is not one the kernel accepts.')
  }
  return freeze({
    method,
    url: target,
    headers: freeze(assign(create(null), headers)),
    path: canonical.path,
    query: queryView(canonical.query),
    params: freeze(create(null)),
    body: freeze({ length: null }),
  }) as unknown as ServiceRequest
}

/**
 * Builds a context as the kernel hands one to a step, that records every annotation and every report.
 * It serves wherever an `IdentityContext` or a `BaseContext` is asked for.
 *
 * @returns The frozen context, its signal not aborted, with empty records.
 *
 * @example Asserting on what a step annotated and reported
 * ```typescript
 * const context = recordingContext()
 * context.annotate('auth', 'bearer')
 * context.report('jwks-fetch-failed', new Error('down'))
 * context.annotations // [['auth', 'bearer']]
 * context.reports.map(([code]) => code) // ['jwks-fetch-failed']
 * ```
 */
export function recordingContext(): RecordingContext {
  const controller = new AbortController()
  const annotations: RecordingContext['annotations'] = []
  const reports: RecordingContext['reports'] = []
  return freeze({
    signal: controller.signal,
    client: freeze({ address: '192.0.2.7' }),
    annotate: (name: string, value: string | number | boolean) => void annotations.push([name, value]),
    report: (code: string, error: unknown) => void reports.push([code, error]),
    annotations,
    reports,
    abort: () => controller.abort(),
  })
}
