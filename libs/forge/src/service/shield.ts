import type { BaseContext, RunContext, ServiceRequest } from '@hyperfrontend/server'
import type { Secret } from '@hyperfrontend/server/environment'
import type { ScannerSignature, Shield, ShieldConnectionDeps } from '@hyperfrontend/server/shield'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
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

/**
 * Judges the path of a request a route matched under a namespace the settings do not list, as the kernel's tripwire judges a path no route
 * knows: a scanner's signature is annotated and reported, unless a browser marked the request `cross-site` or `same-site`, which an image
 * on another site makes it send. The answer is the handler's own, unchanged.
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
  if (shield === null) return
  const code = findSignature(KNOWN_SIGNATURES, request.path)
  if (code === null) return
  context.annotate('tripwire', code)
  const site = request.headers['sec-fetch-site']
  if (site === 'cross-site' || site === 'same-site') {
    context.annotate('tripwire-reported', 'no')
    return
  }
  shield.report({ address: context.client.address, code, method: request.method, path: request.path })
}
