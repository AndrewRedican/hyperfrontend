/* lint-disable workspace/lib-require-jsdoc-example */
import type { Step } from '@hyperfrontend/server'
import { keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { httpError } from '@hyperfrontend/server'

/**
 * Refuses a browser before anything else of the transport: a request that carries `Origin` or any `Sec-Fetch-*` header is answered 403
 * `browser-request` and spawns nothing. Git sends neither; a form or a `fetch` sends `Origin`, and an image pointed at `info/refs` sends
 * `Sec-Fetch-*` with a cached Basic credential and without `Origin`.
 *
 * @returns The step.
 */
export function refuseBrowser(): Step {
  return (request, _context, next) => {
    if (request.headers.origin !== undefined || keys(request.headers).some((name) => name.startsWith('sec-fetch-')))
      throw httpError(403, 'browser-request')
    return next()
  }
}
