import type { Step } from '@hyperfrontend/server'
import type { ExclusionReason, Shield } from '@hyperfrontend/server/shield'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { httpError } from '@hyperfrontend/server'

/** The code of the gateway's own offence: a request for a host it does not forward. */
export const UNKNOWN_HOST = 'scan.unknown-host'

/**
 * The gateway's own reason, which the kernel's catalogue lacks. The central shield decides by its own catalogue, so the shield's settings
 * list the same reason under the same code; this copy is the one the gateway decides by when it keeps its exclusions in the process.
 */
export const UNKNOWN_HOST_REASON: ExclusionReason = {
  code: UNKNOWN_HOST,
  kind: 'exclude',
  title: 'Asked for a host the gateway does not serve',
  description:
    'Every name of ours that reaches the gateway is one it forwards; any other, such as its platform address, is what a scanner tries. An operator checking it by hand could send one, so it never excludes for long.',
  certainty: 'dubious',
  windowMs: 86400000,
  after: null,
}

// note: A port as a Host header may end with one: a colon and digits.
const PORT = /:[0-9]+$/

/**
 * Builds the step after the host table and its tripwire: every request that reaches it named a host the gateway does not forward. It is
 * reported to the shield as `scan.unknown-host` and answered with the same 404 `not-found` as any unknown path, so the client learns nothing;
 * the request's event is annotated `tripwire=scan.unknown-host`. Two kinds of request are answered the same way and never reported: a known
 * host spelled with a trailing dot, which names the same service, annotated `host-refused=trailing-dot`; and a request a browser marks
 * `Sec-Fetch-Site: cross-site` or `same-site`, which a page of another origin started, annotated `tripwire-reported=no`, as the tripwire does.
 *
 * @param shield - Where an offence is reported.
 * @param hosts - The hosts the table forwards, lower-case.
 * @returns The step, which never calls the next one.
 *
 * @example The last step of the gateway
 * ```typescript
 * steps: [..., byHost({ 'runs.example': runs, 'stats.example': stats }), tripwire(shield), unknownHost(shield, ['runs.example', 'stats.example'])]
 * ```
 */
export function unknownHost(shield: Shield, hosts: readonly string[]): Step {
  const known = createSet(hosts)
  return (request, context) => {
    const named = (request.headers.host ?? '').toLowerCase().replace(PORT, '')
    if (named.endsWith('.') && known.has(named.slice(0, -1))) {
      context.annotate('host-refused', 'trailing-dot')
      throw httpError(404, 'not-found')
    }
    context.annotate('tripwire', UNKNOWN_HOST)
    const site = request.headers['sec-fetch-site']
    if (site === 'cross-site' || site === 'same-site') {
      context.annotate('tripwire-reported', 'no')
    } else {
      shield.report({ address: context.client.address, code: UNKNOWN_HOST, method: request.method, path: request.path })
    }
    throw httpError(404, 'not-found')
  }
}
