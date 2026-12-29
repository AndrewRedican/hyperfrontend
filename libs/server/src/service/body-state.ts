import { symbolFor } from '@hyperfrontend/immutable-api-utils/built-in-copy/symbol'

/**
 * The symbol under which the listener puts each body's unread check. It is registered, so a forward step and a listener of
 * two copies of this package in one process meet on the same member, as the route bounds do.
 */
export const BODY_UNREAD: symbol = /*#__PURE__*/ symbolFor('@hyperfrontend/server/body-unread')

/**
 * Reports whether no reader has taken a request's body yet, through the member the listener puts on every body it builds under the registered
 * symbol. The member is the package's own, so it is on no published interface. A body without it, as one a spec
 * builds by hand or one of an earlier copy's listener, counts as unread: the reader's own check then decides.
 *
 * @param body - The body a request carries.
 * @returns `false` once `bytes()`, `json()` or `stream()` took it or the listener discarded it, else `true`.
 *
 * @example Refusing before a connection is made when an earlier step read the body
 * ```typescript
 * if (!isBodyUnread(request.body)) throw httpError(500, 'body-already-read')
 * ```
 */
export function isBodyUnread(body: object): boolean {
  try {
    const probe: unknown = (body as Record<symbol, unknown>)[BODY_UNREAD]
    return typeof probe !== 'function' || probe() !== false
  } catch {
    // why: a body is a step's to build, and a getter that throws on it must not fail the step that asks
    return true
  }
}
