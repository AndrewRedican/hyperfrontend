import type { Capability } from '../capability'
import type { CiFiles, CiHost, CiHostOptions, CiRun } from '../ci-host'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { absent, present } from '../capability'
import { ciOptionsOf } from '../rest/ci-options'
import {
  changeRunOf,
  fetchOf,
  jobRepositoryOf,
  outputLines,
  positiveIntegerOf,
  pullRequestIn,
  textOf,
  TRIGGERS,
  triggerOf,
} from '../rest/ci-run'
import { workloadTokenOf } from '../rest/workload-token'
import { forgejoAddress } from './address'
import { forgejoJobs, forgejoStartRun } from './ci-calls'

// note: The variables through which a job holds its credentials and the means to ask for more, under both prefixes the runner writes.
const CREDENTIAL_VARIABLES: readonly string[] = /*#__PURE__*/ freeze([
  'FORGEJO_TOKEN',
  'GITHUB_TOKEN',
  'ACTIONS_ID_TOKEN_REQUEST_URL',
  'ACTIONS_ID_TOKEN_REQUEST_TOKEN',
  'ACTIONS_RUNTIME_TOKEN',
  'ACTIONS_RUNTIME_URL',
  'ACTIONS_RESULTS_URL',
  'ACTIONS_CACHE_URL',
])

/**
 * Writes the lines of a block the job's log folds, in the form Forgejo documents.
 *
 * @param heading - The block's heading.
 * @param body - Its lines.
 * @returns The lines with the markers that open and close the fold.
 */
function group(heading: string, body: readonly string[]): string[] {
  return [`##[group]${heading}`, ...body, '##[endgroup]']
}

/**
 * Reads the run a job belongs to.
 *
 * @param read - Reads one variable, the empty text as unset.
 * @param files - How the event's payload is read.
 * @returns The run, or why it cannot be told.
 */
function runOf(read: (name: string) => string | null, files: CiFiles): CiRun | string {
  const id = read('FORGEJO_RUN_ID')
  if (id === null) return 'the job names no run'
  const trigger = triggerOf(TRIGGERS, read('FORGEJO_EVENT_NAME'))
  // why: Forgejo checks out the head of a pull request, and documents no merge of it into the base
  const change = trigger === 'change' ? changeRunOf(pullRequestIn(files, read('FORGEJO_EVENT_PATH')), 'head') : null
  if (trigger === 'change' && change === null) return "the pull request's event could not be read"
  const commit = change?.head ?? read('FORGEJO_SHA')
  if (commit === null) return 'the job names no commit'
  const server = read('FORGEJO_SERVER_URL')
  const repository = read('FORGEJO_REPOSITORY')
  const number = read('FORGEJO_RUN_NUMBER')
  return {
    id,
    attempt: positiveIntegerOf(read('FORGEJO_RUN_ATTEMPT')) ?? 1,
    sequence: positiveIntegerOf(number),
    // why: a run's page is addressed by its number in the repository, not by the id the API takes
    url: server === null || repository === null || number === null ? null : `${server}/${repository}/actions/runs/${number}`,
    jobUrl: null,
    commit,
    ref: change === null ? read('FORGEJO_REF') : null,
    trigger,
    actor: read('FORGEJO_ACTOR'),
    change,
  }
}

/* lint-disable workspace/lib-require-jsdoc-example */
/**
 * Reads the CI host of a Forgejo Actions job, or answers that the job is none.
 *
 * @param variables - The job's environment variables.
 * @param options - The files, and what else the adapter is given.
 * @returns The host, the reason a job Forgejo's variables claim cannot be read, or null for a process that is no Forgejo Actions job.
 * @throws {TypeError} `Invalid CI host options:` and one line per problem, whatever the variables hold.
 */
export function forgejoCiHostOf(
  variables: Readonly<Record<string, string | undefined>>,
  options: CiHostOptions
): Capability<CiHost> | null {
  const { files, legs = [] } = ciOptionsOf(options)
  if (variables['FORGEJO_ACTIONS'] !== 'true') return null
  const read = (name: string): string | null => textOf(variables[name])
  const run = runOf(read, files)
  if (typeof run === 'string') return absent(run)
  const fetch = fetchOf(options)
  const output = read('FORGEJO_OUTPUT')
  const summary = read('FORGEJO_STEP_SUMMARY')
  const handOff = (values: Readonly<Record<string, string>>): void => {
    const lines = outputLines(values)
    if (output !== null) files.append(output, lines)
  }
  return present({
    run,
    log: { group, annotation: null },
    handOff,
    fanOut: (names: readonly string[]) => handOff({ legs: stringify(names) }),
    summary: summary === null ? null : (markdown: string) => files.append(summary, markdown),
    startRun: forgejoStartRun(variables, fetch),
    workloadToken: workloadTokenOf(variables, fetch, 'Forgejo'),
    jobs: forgejoJobs(variables, fetch, run.id, legs),
    credentialVariables: CREDENTIAL_VARIABLES,
    kind: forgejoAddress.kind,
    repository: jobRepositoryOf(forgejoAddress, read('FORGEJO_SERVER_URL'), read('FORGEJO_REPOSITORY')),
  })
}
/* lint-enable workspace/lib-require-jsdoc-example */

/**
 * Reads the CI host of a Forgejo Actions job: the run, the markers that fold a block of the log, the files that hand values to later
 * jobs and show a summary, and the calls that list the run's jobs, start another run and ask for an identity token. Only the variables
 * named FORGEJO_ are read, which Forgejo Runner sets from v7. Forgejo checks out a pull request's head, not a merge, and lists no
 * annotations.
 *
 * @param variables - The job's environment variables, `process.env` in a step.
 * @param options - The files, and the job names that are legs and a `fetch` where they are wanted.
 * @returns The host, or the reason there is none: `not a Forgejo Actions job` anywhere outside one.
 * @throws {TypeError} `Invalid CI host options:` and one line per problem, whatever the variables hold.
 *
 * @example A Forgejo job also sets GITHUB_*, so GitHub's adapter turns it away
 * ```typescript
 * import { appendFileSync, readFileSync } from 'node:fs'
 * import { forgejoActionsHost } from '@hyperfrontend/forge/forgejo'
 * import { githubActionsHost } from '@hyperfrontend/forge/github'
 *
 * const files = { readText: (path: string) => readFileSync(path, 'utf8'), append: (path: string, text: string) => appendFileSync(path, text) }
 *
 * forgejoActionsHost(process.env, { files }).value?.run.change?.checkout // => 'head': Forgejo tests the head, not a merge
 * githubActionsHost(process.env, { files }).reason // => 'a Forgejo Actions job, which forgejoActionsHost reads'
 * ```
 */
export function forgejoActionsHost(variables: Readonly<Record<string, string | undefined>>, options: CiHostOptions): Capability<CiHost> {
  return forgejoCiHostOf(variables, options) ?? absent('not a Forgejo Actions job')
}
