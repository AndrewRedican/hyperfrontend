import type { AttemptRef } from '@hyperfrontend/forge/runs'
import type { RunStateClient } from '@hyperfrontend/forge/runs/client'
import { RUN_STATE_ORIGIN } from '@/lib/site'
import { runStateClient } from '@hyperfrontend/forge/runs/client'

/** The run-state service's name for this repository. */
export const STATE_TENANT = 'hyperfrontend'

/** The run-state service's name for the CI host this repository's runs are of. */
export const STATE_HOST = 'github'

/** How many runs the service is asked for at once: the newest of both kinds together. */
export const STATE_LISTED_RUNS = 50

/** How long between two reads of an attempt under way: the service holds a moving attempt for five seconds. */
export const STATE_POLL_MS = 10_000

/** How long between two reads of the list while no run is under way: nothing it holds moves then, so it is read only to find a run that started since. */
export const STATE_IDLE_POLL_MS = 60_000

/** The audience a writer's token is asked for; the page only reads, and the client names it all the same. */
const STATE_AUDIENCE = 'hyperfrontend-run-state'

/** The name the page calls the service by where a reader must know what did not answer: its address without the scheme. */
export const STATE_NAME = RUN_STATE_ORIGIN.slice(RUN_STATE_ORIGIN.indexOf('//') + 2)

/** The page's reader of the run-state service: no credential, since every read of a public repository is open. */
export const STATE_CLIENT: RunStateClient = runStateClient({
  service: RUN_STATE_ORIGIN,
  tenant: STATE_TENANT,
  host: STATE_HOST,
  audience: STATE_AUDIENCE,
  ciHost: null,
})

/**
 * The service's reference to one attempt of a run the page lists.
 *
 * @param host - The service's name for the CI host
 * @param id - The run id
 * @param attempt - Which attempt
 * @returns The reference
 */
export function stateRefOf(host: string, id: number, attempt: number): AttemptRef {
  return { host, run: `${id}`, attempt }
}
