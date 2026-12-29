import type { NoContext, ServiceResponse, Step } from '../service/contract'
import type { Shield } from './shield'
import type { ScannerSignature } from './signatures'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { httpError, isHttpError } from '../service/http-error'
import { findSignature, KNOWN_SIGNATURES } from './signatures'

// note: The answer to an excluded client: a bare 403 that no cache keeps.
const REFUSED: ServiceResponse = /*#__PURE__*/ freeze({
  status: 403,
  headers: /*#__PURE__*/ freeze({ 'Cache-Control': 'no-store' }),
  body: null,
})

/**
 * Refuses every request from a client the shield excludes, with a bare 403 that names nothing, before any other step spends work on it.
 * The request's event is annotated `excluded=<code>` with the first reason. Put it first after the health and readiness probes, which a
 * platform asks from its own addresses.
 *
 * @param shield - Where the step looks the client up.
 * @returns The step.
 *
 * @example The order of a service's steps
 * ```typescript
 * steps: [health(), readiness(), excludedClients(shield), cors(...), reportRefusals(shield, limits.reads), router({...}), tripwire(shield)]
 * ```
 */
export function excludedClients(shield: Shield): Step {
  return (_request, context, next) => {
    const exclusion = shield.find(context.client.address)
    if (exclusion === null) {
      return next()
    }
    context.annotate('excluded', exclusion.reasons[0]?.code ?? 'unknown')
    return REFUSED
  }
}

/** What a tripwire matches. */
export interface TripwireOptions {
  /** The signatures, tried in order; the built-in ones when omitted. */
  readonly signatures?: readonly ScannerSignature[]
}

/**
 * Catches the requests only a scanner sends. Put it after the router: a router passes on only a path none of its routes knows, so a
 * tripwire can never fire on a real route, not even one that answers 404 for something missing. A path a signature matches is reported to
 * the shield under the signature's code and answered with the same 404 `not-found` as any unknown path, so the scanner learns nothing;
 * the request's event is annotated `tripwire=<code>`. Any other path goes on to the next step. A request a browser marks
 * `Sec-Fetch-Site: cross-site` or `same-site` is answered the same way but never reported, and annotated `tripwire-reported=no`: a page
 * of another origin started it, through an image, a script or a link aimed at a scanner path, and reporting it would exclude every
 * visitor of that page, a sibling subdomain that serves user content included. Scanners send no such header.
 *
 * @param shield - Where an offence is reported.
 * @param options - The signatures.
 * @returns The step.
 *
 * @example Catching a WordPress probe
 * ```typescript
 * steps: [excludedClients(shield), router({ ... }), tripwire(shield)]
 * // GET /wp-login.php answers 404, and the client is excluded from this request on
 * ```
 */
export function tripwire(shield: Shield, options?: TripwireOptions): Step {
  const signatures = options?.signatures ?? KNOWN_SIGNATURES
  return (request, context, next) => {
    const code = findSignature(signatures, request.path)
    if (code === null) {
      return next()
    }
    context.annotate('tripwire', code)
    const site = request.headers['sec-fetch-site']
    if (site === 'cross-site' || site === 'same-site') {
      context.annotate('tripwire-reported', 'no')
    } else {
      shield.report({ address: context.client.address, code, method: request.method, path: request.path })
    }
    throw httpError(404, 'not-found')
  }
}

/**
 * Wraps one rate limit so that each request it refuses with 429 is also reported to the shield under `rate.exceeded`; the refusal is passed
 * on unchanged. Only the limit's own refusals are reported, never a 429 from a step or a route after it, so wrap the limits that count
 * clients by address and leave out the ones that count a credential: a caller that proved who it is has a limit, not an offence. The
 * reason takes sixty refusals within ten minutes and is dubious, so a client that only reads too fast is never excluded, and one that
 * ignores `Retry-After` only for a while.
 *
 * @param shield - Where a refusal is reported.
 * @param limit - The rate limit's step.
 * @returns The step that runs the limit and reports its refusals.
 *
 * @example Reporting the read limit's refusals
 * ```typescript
 * steps: [excludedClients(shield), reportRefusals(shield, limits.reads), router({ ... }), tripwire(shield)]
 * ```
 */
export function reportRefusals<Needs extends object = NoContext, Adds extends object = NoContext>(
  shield: Shield,
  limit: Step<Needs, Adds>
): Step<Needs, Adds> {
  return async (request, context, next) => {
    let passed = false
    try {
      return await limit(request, context, ((...extra: Parameters<typeof next>) => {
        passed = true
        return next(...extra)
      }) as typeof next)
    } catch (error) {
      if (!passed && isHttpError(error) && error.status === 429) {
        shield.report({ address: context.client.address, code: 'rate.exceeded', method: request.method, path: request.path })
      }
      throw error
    }
  }
}
