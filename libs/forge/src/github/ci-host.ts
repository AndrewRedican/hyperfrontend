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
import { githubAddress } from './address'
import { githubJobs, githubStartRun } from './ci-calls'

// note: The web origin of github.com, where the job names no server.
const PUBLIC_SERVER = 'https://github.com'

// note: The variables through which a job holds its credentials and the means to ask for more.
const CREDENTIAL_VARIABLES: readonly string[] = /*#__PURE__*/ freeze([
  'GITHUB_TOKEN',
  'ACTIONS_ID_TOKEN_REQUEST_URL',
  'ACTIONS_ID_TOKEN_REQUEST_TOKEN',
  'ACTIONS_RUNTIME_TOKEN',
  'ACTIONS_RUNTIME_URL',
  'ACTIONS_RESULTS_URL',
  'ACTIONS_CACHE_URL',
])

/**
 * Writes text as a workflow command carries it on one line.
 *
 * @param text - Any text.
 * @param property - Whether it is a property's value, which also escapes `:` and `,`.
 * @returns The escaped text.
 */
function commandText(text: string, property: boolean): string {
  const escaped = text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')
  return property ? escaped.replace(/:/g, '%3A').replace(/,/g, '%2C') : escaped
}

/**
 * Writes the workflow command of an annotation.
 *
 * @param level - How grave it is.
 * @param message - What it says.
 * @param title - Its heading, where it has one.
 * @returns The command.
 */
function annotation(level: 'notice' | 'warning' | 'error', message: string, title?: string): string {
  return `::${level}${title === undefined ? '' : ` title=${commandText(title, true)}`}::${commandText(message, false)}`
}

/**
 * Writes the lines of a block the job's log folds.
 *
 * @param heading - The block's heading.
 * @param body - Its lines.
 * @returns The lines with the commands that open and close the fold.
 */
function group(heading: string, body: readonly string[]): string[] {
  return [`::group::${heading}`, ...body, '::endgroup::']
}

/**
 * Reads the run a job belongs to.
 *
 * @param read - Reads one variable, the empty text as unset.
 * @param files - How the event's payload is read.
 * @param checkRunVariable - The variable the workflow hands the check run id in, or undefined.
 * @returns The run, or why it cannot be told.
 */
function runOf(read: (name: string) => string | null, files: CiFiles, checkRunVariable: string | undefined): CiRun | string {
  const id = read('GITHUB_RUN_ID')
  if (id === null) return 'the job names no run'
  const trigger = triggerOf(TRIGGERS, read('GITHUB_EVENT_NAME'))
  const change = trigger === 'change' ? changeRunOf(pullRequestIn(files, read('GITHUB_EVENT_PATH')), 'merged') : null
  if (trigger === 'change' && change === null) return "the pull request's event could not be read"
  const commit = change?.head ?? read('GITHUB_SHA')
  if (commit === null) return 'the job names no commit'
  const repository = read('GITHUB_REPOSITORY')
  const url = repository === null ? null : `${read('GITHUB_SERVER_URL') ?? PUBLIC_SERVER}/${repository}/actions/runs/${id}`
  const checkRun = checkRunVariable === undefined ? null : read(checkRunVariable)
  return {
    id,
    attempt: positiveIntegerOf(read('GITHUB_RUN_ATTEMPT')) ?? 1,
    sequence: positiveIntegerOf(read('GITHUB_RUN_NUMBER')),
    url,
    jobUrl: url === null || checkRun === null ? null : `${url}/job/${checkRun}`,
    commit,
    ref: change === null ? read('GITHUB_REF') : null,
    trigger,
    actor: read('GITHUB_TRIGGERING_ACTOR') ?? read('GITHUB_ACTOR'),
    change,
  }
}

/* lint-disable workspace/lib-require-jsdoc-example */
/**
 * Reads the CI host of a GitHub Actions job, or answers that the job is none.
 *
 * @param variables - The job's environment variables.
 * @param options - The files, and what else the adapter is given.
 * @returns The host, the reason a job GitHub's variables claim cannot be read, or null for a process that is no GitHub Actions job.
 * @throws {TypeError} `Invalid CI host options:` and one line per problem, whatever the variables hold.
 */
export function githubCiHostOf(variables: Readonly<Record<string, string | undefined>>, options: CiHostOptions): Capability<CiHost> | null {
  const { files, legs = [], checkRunVariable } = ciOptionsOf(options)
  if (variables['GITHUB_ACTIONS'] !== 'true') return null
  if (variables['FORGEJO_ACTIONS'] === 'true') return absent('a Forgejo Actions job, which forgejoActionsHost reads')
  if (variables['GITEA_ACTIONS'] === 'true') {
    return absent('a Gitea Actions job, or a Forgejo Actions job on a runner before v7, which no adapter of this package reads')
  }
  const read = (name: string): string | null => textOf(variables[name])
  const run = runOf(read, files, checkRunVariable)
  if (typeof run === 'string') return absent(run)
  const fetch = fetchOf(options)
  const output = read('GITHUB_OUTPUT')
  const summary = read('GITHUB_STEP_SUMMARY')
  const handOff = (values: Readonly<Record<string, string>>): void => {
    const lines = outputLines(values)
    if (output !== null) files.append(output, lines)
  }
  return present({
    run,
    log: { group, annotation },
    handOff,
    fanOut: (names: readonly string[]) => handOff({ legs: stringify(names) }),
    summary: summary === null ? null : (markdown: string) => files.append(summary, markdown),
    startRun: githubStartRun(variables, fetch),
    workloadToken: workloadTokenOf(variables, fetch, 'GitHub'),
    jobs: githubJobs(variables, fetch, run, legs),
    credentialVariables: CREDENTIAL_VARIABLES,
    kind: githubAddress.kind,
    repository: jobRepositoryOf(githubAddress, read('GITHUB_SERVER_URL') ?? PUBLIC_SERVER, read('GITHUB_REPOSITORY')),
  })
}
/* lint-enable workspace/lib-require-jsdoc-example */

/**
 * Reads the CI host of a GitHub Actions job: the run, the workflow commands that fold a block and raise an annotation, the files that
 * hand values to later jobs and show a summary, and the calls that list the run's jobs, start another run and ask for an identity token.
 * The variables are read once, now, and so is a pull request's payload. A Forgejo or a Gitea job sets GitHub's variables too, and is
 * turned away with the reason.
 *
 * @param variables - The job's environment variables, `process.env` in a step.
 * @param options - The files, and the job names that are legs, the check run id's variable and a `fetch` where they are wanted.
 * @returns The host, or the reason there is none: `not a GitHub Actions job` anywhere outside one.
 * @throws {TypeError} `Invalid CI host options:` and one line per problem, whatever the variables hold.
 *
 * @example The pull request a workflow job checks, and a line on the run's page
 * ```typescript
 * import { appendFileSync, readFileSync } from 'node:fs'
 * import { githubActionsHost } from '@hyperfrontend/forge/github'
 *
 * const files = { readText: (path: string) => readFileSync(path, 'utf8'), append: (path: string, text: string) => appendFileSync(path, text) }
 * const { value: ci, reason } = githubActionsHost(process.env, { files })
 *
 * if (ci === null) {
 *   console.log(reason) // => 'not a GitHub Actions job', on a laptop
 * } else if (ci.run.change !== null) {
 *   ci.summary?.(`Checked ${ci.run.change.headBranch} at ${ci.run.change.head}\n`)
 * }
 * ```
 *
 * @example The job's own page needs the check run id, which only the workflow can hand over
 * ```typescript
 * import { appendFileSync, readFileSync } from 'node:fs'
 * import { githubActionsHost } from '@hyperfrontend/forge/github'
 *
 * const files = { readText: (path: string) => readFileSync(path, 'utf8'), append: (path: string, text: string) => appendFileSync(path, text) }
 * // in the workflow: env: { JOB_CHECK_RUN_ID: ${{ job.check_run_id }} }
 * const { value: ci } = githubActionsHost(process.env, { files, checkRunVariable: 'JOB_CHECK_RUN_ID' })
 * ci?.run.jobUrl // => 'https://github.com/acme/app/actions/runs/123/job/456'
 * ```
 */
export function githubActionsHost(variables: Readonly<Record<string, string | undefined>>, options: CiHostOptions): Capability<CiHost> {
  return githubCiHostOf(variables, options) ?? absent('not a GitHub Actions job')
}
