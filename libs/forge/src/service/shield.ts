import type { BaseContext, RunContext, ServiceRequest, Step } from '@hyperfrontend/server'
import type { Secret } from '@hyperfrontend/server/environment'
import type { ScannerSignature, Shield, ShieldConnectionDeps } from '@hyperfrontend/server/shield'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { httpError } from '@hyperfrontend/server'
import { findSignature, KNOWN_SIGNATURES, openShield } from '@hyperfrontend/server/shield'

/** Which shield an instance runs: the consumer's own, a central one, one in the process, or none. */
export type ShieldKind = 'own' | 'central' | 'local' | 'none'

/** The shield an instance opened, and its kind. */
export interface OpenedShield {
  /** The shield, or `null` for none. */
  readonly shield: Shield | null
  /** Its kind, which the owner's status shows. */
  readonly kind: ShieldKind
}

/** The kernel's two shield variables as the environment read them. */
export interface ShieldValues {
  /** The central shield's origin, or `null`. */
  readonly SHIELD_ORIGIN: string | null
  /** The instance's key at the central shield, or `null`. */
  readonly SHIELD_KEY: Secret | null
}

/** What decides the shield at boot. */
export interface ShieldChoice {
  /** The consumer's own shield, `null` for none, or `undefined` to let the kernel's variables choose. */
  readonly own: ((report: RunContext['report']) => Shield) | null | undefined
  /** The transport and the clock of a connection to a central shield. */
  readonly connection: Omit<ShieldConnectionDeps, 'report'> | undefined
  /** The name a central shield knows the instance by: its tenant. */
  readonly tenant: string
  /** The kernel's two variables, read only when the consumer brings no shield. */
  readonly variables: ShieldValues | undefined
  /** The runner's report. */
  readonly report: RunContext['report']
}

/**
 * Opens the instance's shield in one of three ways: the consumer's own, called once; a connection to a central shield when both of the
 * kernel's variables are set; a shield in the process otherwise. `null` for the option opens none.
 *
 * @param choice - What decides it.
 * @returns The shield and its kind.
 *
 * @example A consumer's shield of its own, called once with the runner's report
 * ```typescript
 * openForgeShield({ own: (report) => localShield({ service: 'acme', catalog: defineReasons(), kin }), connection: undefined, tenant: 'acme', variables: undefined, report })
 * // => { shield, kind: 'own' }
 * ```
 */
export function openForgeShield(choice: ShieldChoice): OpenedShield {
  if (choice.own === null) return freeze({ shield: null, kind: 'none' })
  if (choice.own !== undefined) return freeze({ shield: choice.own(choice.report), kind: 'own' })
  const origin = choice.variables?.SHIELD_ORIGIN ?? null
  const key = choice.variables?.SHIELD_KEY ?? null
  return freeze({
    shield: openShield({ service: choice.tenant, origin, key }, { ...choice.connection, report: choice.report }),
    kind: origin !== null && key !== null ? 'central' : 'local',
  })
}

/**
 * Builds the tripwire's signatures for a code host: each of the kernel's, wrapped so that it never matches a path whose first segment is
 * a configured namespace, where file names are the users' own.
 *
 * @param namespaces - The settings' namespaces, lower case.
 * @returns The signatures, in the kernel's order.
 *
 * @example A PHP file in a repository is no scanner's path
 * ```typescript
 * findSignature(forgeSignatures(['acme']), '/acme/widgets/src/x.php') // => null
 * findSignature(forgeSignatures(['acme']), '/wp-login.php') // => 'scan.wordpress'
 * ```
 */
export function forgeSignatures(namespaces: readonly string[]): readonly ScannerSignature[] {
  return freeze(
    KNOWN_SIGNATURES.map((signature) =>
      freeze({
        code: signature.code,
        matches: (segments: readonly string[]) => !namespaces.includes(segments[0] ?? '') && signature.matches(segments),
      })
    )
  )
}

// note: The values of `Sec-Fetch-Site` a browser sends for a link it followed: from a page of the instance, of its site, or of another.
const BROWSER_SITES: readonly string[] = /*#__PURE__*/ freeze(['same-origin', 'same-site', 'cross-site'])

/**
 * Judges a request's path against scanners' signatures: a match is annotated `tripwire=<code>` and reported to the shield, unless a browser
 * marked the request `Sec-Fetch-Site` `same-origin`, `same-site` or `cross-site`. A browser sends those over HTTPS for a link it followed,
 * from a README of the instance or from another site, and the reader who clicked it is no scanner; any client may send them too, and is
 * then answered as any unknown path and held by the rate limit. Over plain HTTP a browser sends no such header, and its reader is reported.
 *
 * @param shield - The instance's shield.
 * @param request - What was asked: its method, its path and its headers.
 * @param context - The request's context, which is annotated and names the client's address.
 * @param signatures - The scanners' signatures to match the path against.
 * @returns The signature's code, or `null` for a path no signature matches.
 */
function judged(shield: Shield, request: ServiceRequest, context: BaseContext, signatures: readonly ScannerSignature[]): string | null {
  const code = findSignature(signatures, request.path)
  if (code === null) return null
  context.annotate('tripwire', code)
  if (BROWSER_SITES.includes(request.headers['sec-fetch-site'] ?? '')) context.annotate('tripwire-reported', 'no')
  else shield.report({ address: context.client.address, code, method: request.method, path: request.path })
  return code
}

/**
 * Judges the path of a request a route matched under a namespace the settings do not list, as the tripwire judges a path no route knows:
 * a scanner's signature is annotated and reported, unless a browser marked the request `same-origin`, `same-site` or `cross-site`, which
 * it sends over HTTPS for a link a reader followed. The answer is the handler's own, unchanged.
 *
 * @param shield - The instance's shield, or `null` for none.
 * @param request - The request a param route matched.
 * @param context - The request's context, which is annotated and names the client's address.
 *
 * @example In a handler that meets a namespace the settings do not list
 * ```typescript
 * if (!settings.namespaces.includes(request.params.ns)) judgePath(shield, request, context)
 * throw httpError(404, 'not-found')
 * ```
 */
export function judgePath(shield: Shield | null, request: ServiceRequest, context: BaseContext): void {
  if (shield !== null) judged(shield, request, context, KNOWN_SIGNATURES)
}

/**
 * Builds Forge's tripwire, the last step of an instance: a path no route matched is judged against `forgeSignatures(namespaces)`, built
 * once here, and a scanner's path is reported, unless a browser marked the request `same-origin`, `same-site` or `cross-site`, which it
 * sends over HTTPS for a link a reader followed from a README or another site. Over plain HTTP a browser sends no such header, and its
 * reader is reported. A scanner's path is answered 404 `not-found`, reported or not; any other is passed on.
 *
 * @param shield - The instance's shield.
 * @param namespaces - The settings' namespaces, under which no path is a scanner's.
 * @returns The step.
 *
 * @example The last step of an instance
 * ```typescript
 * steps: [excludedClients(shield), limits.address, router({ ...routes }), forgeTripwire(shield, settings.namespaces)]
 * ```
 */
export function forgeTripwire(shield: Shield, namespaces: readonly string[]): Step {
  const signatures = forgeSignatures(namespaces)
  return (request, context, next) => {
    if (judged(shield, request, context, signatures) === null) return next()
    throw httpError(404, 'not-found')
  }
}
