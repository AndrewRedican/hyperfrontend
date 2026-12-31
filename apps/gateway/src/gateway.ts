import type { ServiceDefinition, Step } from '@hyperfrontend/server'
import type { GatewayEnvironment } from './environment'
import { createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { defineService, health, readiness, startService } from '@hyperfrontend/server'
import { defineEnvironment } from '@hyperfrontend/server/environment'
import { byHost, forward } from '@hyperfrontend/server/forward'
import { openLines } from '@hyperfrontend/server/lines'
import { addressKey, excludedClients, openShield, reportRefusals, tripwire } from '@hyperfrontend/server/shield'
import { memoryKeyValueStore, rateLimit } from '@hyperfrontend/server/store'
import config from '../service.config'
import { egressBudget } from './egress'
import { environmentShape } from './environment'
import { noteClient, withClientAndHost } from './request-event'
import { UNKNOWN_HOST_REASON, unknownHost } from './unknown-host'
import { upstreamOf } from './upstreams'

/** The variable that names each upstream's host, and the host it names. */
interface NamedHost {
  /** The variable, as a refusal names it. */
  readonly variable: string
  /** The host. */
  readonly host: string
}

/** What the gateway takes from the process it runs in, so a spec can stand in for it. */
export interface GatewayDeps {
  /** The clock the count of each address's requests and each upstream's budget are kept on, in milliseconds since the epoch. */
  readonly now: () => number
}

// note: The tenant the count of each address's requests is kept under: a name of the gateway's own.
const TENANT = 'gateway'

/**
 * Counts every request against the client's address, whichever service it is for, in the memory of the process: the gateway keeps nothing
 * that must outlive it, and a count that starts again with a deploy forgives a minute at most.
 *
 * @param perMinute - How many requests one address may make a minute.
 * @param now - The clock of the count.
 * @returns The step, which answers 429 with `Retry-After` past the limit.
 */
function perAddress(perMinute: number, now: () => number): Step {
  return rateLimit(
    {
      name: 'requests',
      store: memoryKeyValueStore({}, { now }),
      limit: perMinute,
      perMs: 60000,
      subject: (_request, context) => ({ tenant: TENANT, key: addressKey(context.client.address) }),
    },
    { now }
  )
}

/**
 * Refuses hosts of which two are the same, since the host table would hand both services' requests to one of them.
 *
 * @param hosts - Each upstream's host, with the variable that names it.
 * @throws {TypeError} Naming the first two variables that name the same host.
 */
function requireDistinctHosts(hosts: readonly NamedHost[]): void {
  hosts.forEach(({ variable, host }, index) => {
    const twin = hosts.slice(index + 1).find((other) => other.host === host)
    if (twin !== undefined) throw createTypeError(`Invalid gateway environment: ${variable} and ${twin.variable} name the same host.`)
  })
}

/**
 * Define the gateway: the one public door of the run-state, statistics and feedback services, which tells them apart by the host a request names and
 * forwards it to that service over the private network, with the gateway's key and the client's address as the gateway read it.
 *
 * The probes answer first. Then a client the shield excludes is refused, every request is counted against its address, and the request is
 * forwarded by its host, each upstream held to its budget of answer bytes an hour. A request for a host the gateway does not know trips the
 * wire on a scanner's path, and is reported as `scan.unknown-host` on any other: a scanner's path for a known host is the service's to
 * judge, behind its own wire. Each request's event carries the client's address and the host it was for.
 *
 * @param deps - See {@link GatewayDeps}
 * @returns The service as the runner runs it
 * @throws {TypeError} At start, when two services are named by the same host.
 *
 * @example Running the gateway on the process's clock
 * ```typescript
 * void runService(defineGateway({ now: dateNow }))
 * ```
 */
export function defineGateway(deps: GatewayDeps): ServiceDefinition<GatewayEnvironment> {
  return defineService({
    environment: defineEnvironment(environmentShape()),
    // why: a built service refuses to boot unless the section it runs with is the one it was built with, so the section of the configuration is handed over whole
    immutable: config.immutable,
    lines: (values, { report }) => openLines(values.logs, { report }),
    start: async (values, context) => {
      const { runState, statistics, feedback } = values
      requireDistinctHosts([
        { variable: 'GATEWAY_HOST_RUN_STATE', host: runState.GATEWAY_HOST_RUN_STATE },
        { variable: 'GATEWAY_HOST_STATISTICS', host: statistics.GATEWAY_HOST_STATISTICS },
        { variable: 'GATEWAY_HOST_FEEDBACK', host: feedback.GATEWAY_HOST_FEEDBACK },
      ])
      const { limits } = values
      const shield = openShield(
        { service: 'gateway', origin: values.shield.SHIELD_ORIGIN, key: values.shield.SHIELD_KEY, reasons: [UNKNOWN_HOST_REASON] },
        { report: context.report }
      )
      const runs = egressBudget(
        { upstream: 'run-state', bytesPerHour: limits.GATEWAY_BYTES_PER_HOUR_RUN_STATE },
        deps,
        forward(upstreamOf('run-state', { origin: runState.GATEWAY_ORIGIN_RUN_STATE, key: runState.GATEWAY_KEY_RUN_STATE }))
      )
      const stats = egressBudget(
        { upstream: 'statistics', bytesPerHour: limits.GATEWAY_BYTES_PER_HOUR_STATISTICS },
        deps,
        forward(upstreamOf('statistics', { origin: statistics.GATEWAY_ORIGIN_STATISTICS, key: statistics.GATEWAY_KEY_STATISTICS }))
      )
      const submissions = egressBudget(
        { upstream: 'feedback', bytesPerHour: limits.GATEWAY_BYTES_PER_HOUR_FEEDBACK },
        deps,
        forward(upstreamOf('feedback', { origin: feedback.GATEWAY_ORIGIN_FEEDBACK, key: feedback.GATEWAY_KEY_FEEDBACK }))
      )
      const handle = await startService(
        {
          port: values.http.PORT,
          host: values.http.HOST,
          trustedProxyHops: values.http.GATEWAY_TRUSTED_PROXY_HOPS,
          steps: [
            health(),
            readiness(),
            noteClient(),
            excludedClients(shield),
            reportRefusals(shield, perAddress(limits.GATEWAY_REQUESTS_PER_MINUTE, deps.now)),
            byHost({
              [runState.GATEWAY_HOST_RUN_STATE]: runs,
              [statistics.GATEWAY_HOST_STATISTICS]: stats,
              [feedback.GATEWAY_HOST_FEEDBACK]: submissions,
            }),
            tripwire(shield),
            unknownHost(shield, [runState.GATEWAY_HOST_RUN_STATE, statistics.GATEWAY_HOST_STATISTICS, feedback.GATEWAY_HOST_FEEDBACK]),
          ],
        },
        { report: (event) => context.report(withClientAndHost(event)) }
      ).catch(async (error: unknown) => {
        await shield.close()
        throw error
      })
      return {
        port: handle.port,
        close: async (): Promise<void> => {
          await handle.close()
          await shield.close()
        },
      }
    },
  })
}
