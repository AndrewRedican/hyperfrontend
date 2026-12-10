import type { Capability } from '../capability'
import type { ChangeRequests } from '../change-requests'
import type { CiHost } from '../ci-host'
import type { Releases } from '../releases'
import type { RunRecords, RunSink, RunStatus } from '../runs/contracts'
import { absent } from '../capability'

/**
 * Answers the change requests of a Forge v0 instance: it has none, since they are on the mirror's host.
 *
 * @returns The capability, absent with its reason.
 *
 * @example A composition root prints the reason once
 * ```typescript
 * import { forgeChangeRequests } from '@hyperfrontend/forge/forge'
 *
 * forgeChangeRequests().reason // => "Forge v0 has no change requests; they are on the mirror's host"
 * ```
 */
export function forgeChangeRequests(): Capability<ChangeRequests> {
  return absent("Forge v0 has no change requests; they are on the mirror's host")
}

/**
 * Answers the CI host of a Forge v0 instance: it has no runners, so runs happen on the mirror's host. A run is started from Forge's push event.
 *
 * @returns The capability, absent with its reason.
 *
 * @example A composition root prints the reason once
 * ```typescript
 * import { forgeCiHost } from '@hyperfrontend/forge/forge'
 *
 * forgeCiHost().reason // => "Forge v0 has no runners; runs happen on the mirror's host"
 * ```
 */
export function forgeCiHost(): Capability<CiHost> {
  return absent("Forge v0 has no runners; runs happen on the mirror's host")
}

/**
 * Answers the run status of a Forge v0 instance: it shows no run state.
 *
 * @returns The capability, absent with its reason.
 *
 * @example A composition root prints the reason once
 * ```typescript
 * import { forgeRunStatus } from '@hyperfrontend/forge/forge'
 *
 * forgeRunStatus().reason // => 'Forge v0 shows no run state'
 * ```
 */
export function forgeRunStatus(): Capability<RunStatus> {
  return absent('Forge v0 shows no run state')
}

/**
 * Answers the run records of a Forge v0 instance: it shows no run state.
 *
 * @returns The capability, absent with its reason.
 *
 * @example A composition root prints the reason once
 * ```typescript
 * import { forgeRunRecords } from '@hyperfrontend/forge/forge'
 *
 * forgeRunRecords().reason // => 'Forge v0 shows no run state'
 * ```
 */
export function forgeRunRecords(): Capability<RunRecords> {
  return absent('Forge v0 shows no run state')
}

/**
 * Answers the run sink of a Forge v0 instance: it shows no run state.
 *
 * @returns The capability, absent with its reason.
 *
 * @example A composition root prints the reason once
 * ```typescript
 * import { forgeRunSink } from '@hyperfrontend/forge/forge'
 *
 * forgeRunSink().reason // => 'Forge v0 shows no run state'
 * ```
 */
export function forgeRunSink(): Capability<RunSink> {
  return absent('Forge v0 shows no run state')
}

/**
 * Answers the releases of a Forge v0 instance: it has no release pages, since the artifact host holds release manifests.
 *
 * @returns The capability, absent with its reason.
 *
 * @example A composition root prints the reason once
 * ```typescript
 * import { forgeReleases } from '@hyperfrontend/forge/forge'
 *
 * forgeReleases().reason // => 'Forge v0 has no release pages; the artifact host holds release manifests'
 * ```
 */
export function forgeReleases(): Capability<Releases> {
  return absent('Forge v0 has no release pages; the artifact host holds release manifests')
}
