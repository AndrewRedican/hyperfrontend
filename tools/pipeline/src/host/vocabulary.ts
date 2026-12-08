/**
 * What only a repository host's own code is written with: the words that, outside an adapter,
 * would tie the tooling to one provider. The lint rule that holds the line reads them from here,
 * so no module outside the adapter directories spells them.
 *
 * @module host/vocabulary
 */

import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** The words only a repository host's own code is written with. */
export interface HostVocabulary {
  /** The prefixes of the variables a CI host hands a job. */
  readonly variablePrefixes: readonly string[]
  /** The workflow commands a CI host reads from a job's log, without their leading `::`. */
  readonly workflowCommands: readonly string[]
  /** The directories a host reads its own configuration from, each with its trailing slash. */
  readonly directories: readonly string[]
  /** The path segments only a provider's pages are written with. */
  readonly pathShapes: readonly string[]
  /** The domains a provider serves its interfaces and its files from, beside the hostnames the address model knows. */
  readonly serviceDomains: readonly string[]
}

/** The words of the hosts the tooling knows. */
export const HOST_VOCABULARY: HostVocabulary = freeze({
  variablePrefixes: freeze(['GITHUB_']),
  workflowCommands: freeze([
    'group',
    'endgroup',
    'error',
    'warning',
    'notice',
    'debug',
    'add-mask',
    'set-output',
    'save-state',
    'stop-commands',
  ]),
  directories: freeze(['.github/']),
  pathShapes: freeze([
    '/blob/',
    '/tree/',
    '/-/blob/',
    '/-/tree/',
    '/-/merge_requests/',
    '/issues/new',
    '/actions/runs/',
    '/actions/workflows/',
    '/pull/',
  ]),
  serviceDomains: freeze(['githubusercontent.com']),
})
