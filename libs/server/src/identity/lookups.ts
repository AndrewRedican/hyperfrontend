import type { IdentityContext } from './types'
import { createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { httpError, isHttpError } from '../service/http-error'

/**
 * Calls a function the service supplies (a claim mapping, a registry lookup, a role refresh, an admission) under the one rule the tier has for all of them.
 * A throw or a rejection that is an `HttpError` passes through unchanged and is not reported. Anything else thrown is reported once under the function's code
 * and becomes 503 `identity-unavailable`: a failure to reach what the function checks against is an outage and never a refusal.
 * A returned value of the wrong shape is reported as `lookup-invalid` and becomes 500 `lookup-invalid`.
 * The report is made here, once, before the failure is thrown, so no caller further out reports it again.
 *
 * @param code - The failure code a throw of the function is reported under, for example `claim-mapping-failed`.
 * @param context - The context the fault is reported through.
 * @param call - Calls the service's function; it may return a value or a promise, or throw.
 * @param read - Checks what the function gave and returns it as the tier will use it, or `undefined` for a value of the wrong shape. `null` is a value like any other.
 * @returns What `read` made of the function's answer.
 * @throws {HttpError} The function's own `HttpError`, 503 `identity-unavailable` for any other throw, or 500 `lookup-invalid`. It rejects; it never throws synchronously.
 *
 * @example Looking the roles of a session up when its rotation is due
 * ```typescript
 * const roles = await lookup('session-refresh-failed', context, () => refresh(session, context), (value) => (value === null ? null : readRoles(value)))
 * // roles is a frozen list or null; a directory that is down is a 503, and a role with a space in it a 500
 * ```
 */
export function lookup<Value>(
  code: string,
  context: Pick<IdentityContext, 'report'>,
  call: () => unknown,
  read: (value: unknown) => Value | undefined
): Promise<Value> {
  // why: the call runs inside a promise so that a throw and a rejection arrive the same way
  return createPromise<unknown>((resolve) => resolve(call())).then(
    (value) => {
      const checked = read(value)
      if (checked === undefined) {
        context.report('lookup-invalid', createTypeError('identity: a lookup returned a value of the wrong shape'))
        throw httpError(500, 'lookup-invalid')
      }
      return checked
    },
    (error: unknown) => {
      if (isHttpError(error)) {
        throw error
      }
      context.report(code, error)
      throw httpError(503, 'identity-unavailable')
    }
  )
}
