/**
 * Which change request a main run's commit merged, as its header links it: asked of the host's change
 * requests by the plan job and again by the closing job, minutes later, since a host can take a few
 * seconds after a merge to say. A lookup that fails is a notice and no link, never a failed job.
 *
 * @module run-state/merges
 */

import type { Capability, ChangeRequests } from '@hyperfrontend/forge'
import type { ChangeLink } from '@hyperfrontend/forge/runs'
import { mergedLinkOf } from './wire'

/**
 * The change request whose merge made a commit, once, with no wait and no retry.
 *
 * @param changes - The host's change requests, or the reason there are none
 * @param commit - The commit's whole id
 * @param notice - Says why no link could be asked for
 * @returns The link, or null where the commit merged none, the host cannot say yet, or the lookup failed
 *
 * @example A commit pushed straight to the branch merged no change request
 * ```typescript
 * await mergesOf(changes, commit, notice) // => null, and nothing said
 * await mergesOf(absent('no token'), commit, notice) // => null, after the notice 'the merged change request is not recorded: no token'
 * ```
 */
export async function mergesOf(
  changes: Capability<ChangeRequests>,
  commit: string,
  notice: (message: string) => void
): Promise<ChangeLink | null> {
  if (changes.value === null) {
    notice(`the merged change request is not recorded: ${changes.reason}`)
    return null
  }
  try {
    const request = await changes.value.forCommit(commit)
    return request === null ? null : mergedLinkOf(request)
  } catch (error) {
    notice(`the merged change request is not recorded: ${error instanceof Error ? error.message : String(error)}`)
    return null
  }
}
