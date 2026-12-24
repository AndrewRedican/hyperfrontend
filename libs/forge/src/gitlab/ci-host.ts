import type { Capability } from '../capability'
import type { ChangeRun, CiFiles, CiHost, CiHostOptions, CiRun } from '../ci-host'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { floor } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { entries, freeze, values } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { absent, present } from '../capability'
import { forgeError } from '../error'
import { ciOptionsOf } from '../rest/ci-options'
import { jobRepositoryOf, positiveIntegerOf, textOf, triggerOf } from '../rest/ci-run'
import { gitlabAddress } from './address'
import { SOURCES } from './sources'

// note: The web origin of gitlab.com, where the job names no server.
const PUBLIC_SERVER = 'https://gitlab.com'

// note: The merge request pipelines that test the merge of the source into the target, not the source alone.
const MERGED_EVENTS: readonly string[] = ['merged_result', 'merge_train']

// note: The variables through which a job holds its credentials; the job token is also inside the repository's address.
const CREDENTIAL_VARIABLES: readonly string[] = /*#__PURE__*/ freeze([
  'CI_JOB_TOKEN',
  'CI_REPOSITORY_URL',
  'CI_REGISTRY_PASSWORD',
  'CI_DEPENDENCY_PROXY_PASSWORD',
  'CI_DEPLOY_PASSWORD',
])

// note: What a variable's name in a dotenv report is made of.
const DOTENV_NAME = /^[A-Za-z0-9_]+$/

// note: What ends a line, which a dotenv report refuses in a value and a log section in its heading.
const LINE_BREAK = /[\r\n]/

// note: Every character that ends a line, each to be replaced.
const LINE_BREAKS = /[\r\n]/g

// note: What erases the line to its end, so the log shows nothing of a section's marker.
const ERASE = '\x1b[0K'

/**
 * Reads the change request a merge request pipeline checks.
 *
 * @param read - Reads one variable, the empty text as unset.
 * @returns The change run, or null where a variable it needs is missing.
 */
function changeRunOf(read: (name: string) => string | null): ChangeRun | null {
  const id = read('CI_MERGE_REQUEST_IID')
  const headBranch = read('CI_MERGE_REQUEST_SOURCE_BRANCH_NAME')
  const baseBranch = read('CI_MERGE_REQUEST_TARGET_BRANCH_NAME')
  const source = read('CI_MERGE_REQUEST_SOURCE_PROJECT_ID')
  const target = read('CI_MERGE_REQUEST_PROJECT_ID')
  // why: only a merged results or a merge train pipeline names the source's commit; any other runs on the source's commit itself
  const merged = MERGED_EVENTS.includes(read('CI_MERGE_REQUEST_EVENT_TYPE') ?? '')
  const head = merged ? read('CI_MERGE_REQUEST_SOURCE_BRANCH_SHA') : read('CI_COMMIT_SHA')
  if (id === null || headBranch === null || baseBranch === null || source === null || target === null || head === null) return null
  return {
    id,
    head,
    headBranch,
    baseBranch,
    fork: source !== target,
    labels: read('CI_MERGE_REQUEST_LABELS')?.split(',') ?? [],
    checkout: merged ? 'merged' : 'head',
    title: read('CI_MERGE_REQUEST_TITLE'),
  }
}

/**
 * Reads which try of the job this is: GitLab counts a job's own retries in the pipeline, from 19.3.
 *
 * @param count - The retries, or null.
 * @returns The retries and one, or 1 where the count is no non-negative safe integer.
 */
function attemptOf(count: string | null): number {
  const retries = count === null ? -1 : +count
  return isSafeInteger(retries) && retries >= 0 ? retries + 1 : 1
}

/**
 * Reads the pipeline a job belongs to.
 *
 * @param read - Reads one variable, the empty text as unset.
 * @returns The run, or why it cannot be told.
 */
function runOf(read: (name: string) => string | null): CiRun | string {
  const id = read('CI_PIPELINE_ID')
  if (id === null) return 'the job names no pipeline'
  const trigger = triggerOf(SOURCES, read('CI_PIPELINE_SOURCE'))
  const change = trigger === 'change' ? changeRunOf(read) : null
  if (trigger === 'change' && change === null) return "the merge request's variables could not be read"
  const commit = change?.head ?? read('CI_COMMIT_SHA')
  if (commit === null) return 'the job names no commit'
  const tag = read('CI_COMMIT_TAG')
  const branch = read('CI_COMMIT_BRANCH')
  return {
    id,
    attempt: attemptOf(read('CI_JOB_RETRY_COUNT')),
    sequence: positiveIntegerOf(read('CI_PIPELINE_IID')),
    url: read('CI_PIPELINE_URL'),
    jobUrl: read('CI_JOB_URL'),
    commit,
    // why: GitLab hands no full ref, only the tag or the branch, each in a variable of its own
    ref: change !== null ? null : tag !== null ? `refs/tags/${tag}` : branch !== null ? `refs/heads/${branch}` : null,
    trigger,
    actor: read('GITLAB_USER_LOGIN'),
    change,
  }
}

/**
 * Builds the folding of a job's log into sections, each named afresh for the host object.
 *
 * @param now - The clock, in milliseconds since the epoch.
 * @returns The lines of a collapsed section.
 */
function sectionsOf(now: () => number): (heading: string, body: readonly string[]) => string[] {
  let count = 0
  return (heading, body) => {
    count += 1
    const name = `forge_section_${count}`
    const second = floor(now() / 1000)
    return [
      `${ERASE}section_start:${second}:${name}[collapsed=true]\r${ERASE}${heading.replace(LINE_BREAKS, ' ')}`,
      ...body,
      `${ERASE}section_end:${second}:${name}\r${ERASE}`,
    ]
  }
}

/**
 * Builds the writer of the dotenv report a later job reads values from.
 *
 * @param files - How the report is written.
 * @param file - The report's file, or undefined where the factory was given none.
 * @returns The writer, which checks the whole batch before it writes.
 */
function handOffOf(files: CiFiles, file: string | undefined): (batch: Readonly<Record<string, string>>) => void {
  return (batch) => {
    if (file === undefined) {
      throw createError('gitlabCiHost was given no handOffFile: name the file the job declares under artifacts:reports:dotenv')
    }
    const lines = entries(batch)
    for (const [name, value] of lines) {
      if (!DOTENV_NAME.test(name)) throw createError(`${name} is no dotenv variable name`)
      if (LINE_BREAK.test(value)) throw createError(`the value of ${name} spans lines, which a dotenv report refuses`)
    }
    // why: GitLab refuses an empty line in the report, so an empty batch writes nothing
    if (lines.length > 0) files.append(file, lines.map(([name, value]) => `${name}=${value}\n`).join(''))
  }
}

/**
 * Builds how a job hands over the ID token it declared for an audience. GitLab fixes each token's audience in the job's definition,
 * so the token of one audience is the same however often it is asked for.
 *
 * @param read - Reads one variable, the empty text as unset.
 * @param idTokenVariables - The variable declared for each audience, or undefined.
 * @returns The asker, or null where no declared variable is set.
 */
function workloadTokenOf(
  read: (name: string) => string | null,
  idTokenVariables: Readonly<Record<string, string>> | undefined
): ((audience: string) => Promise<string>) | null {
  const tokens = createMap(
    entries(idTokenVariables ?? {}).flatMap(([audience, name]): [string, string][] => {
      const token = read(name)
      return token === null ? [] : [[audience, token]]
    })
  )
  if (tokens.size === 0) return null
  return async (audience) => {
    const token = tokens.get(audience)
    if (token === undefined) {
      throw forgeError('refused', `no ID token is declared for the audience ${audience}`, { detail: 'no-id-token' })
    }
    return token
  }
}

/* lint-disable workspace/lib-require-jsdoc-example */
/**
 * Reads the CI host of a GitLab CI job, or answers that the job is none.
 *
 * @param variables - The job's environment variables.
 * @param options - The files, and what else the adapter is given.
 * @returns The host, the reason a job GitLab's variables claim cannot be read, or null for a process that is no GitLab CI job.
 * @throws {TypeError} `Invalid CI host options:` and one line per problem, whatever the variables hold.
 */
export function gitlabCiHostOf(variables: Readonly<Record<string, string | undefined>>, options: CiHostOptions): Capability<CiHost> | null {
  const { files, now = dateNow, handOffFile, idTokenVariables } = ciOptionsOf(options)
  if (variables['GITLAB_CI'] !== 'true') return null
  const read = (name: string): string | null => textOf(variables[name])
  const run = runOf(read)
  if (typeof run === 'string') return absent(run)
  const handOff = handOffOf(files, handOffFile)
  return present({
    run,
    log: { group: sectionsOf(now), annotation: null },
    handOff,
    fanOut: (names: readonly string[]) => handOff({ legs: stringify(names) }),
    summary: null,
    startRun: null,
    workloadToken: workloadTokenOf(read, idTokenVariables),
    jobs: null,
    credentialVariables: freeze([...CREDENTIAL_VARIABLES, ...values(idTokenVariables ?? {})]),
    kind: gitlabAddress.kind,
    // why: a fork's merge request pipeline runs in the fork, and its change request is the target project's
    repository: jobRepositoryOf(
      gitlabAddress,
      read('CI_SERVER_URL') ?? PUBLIC_SERVER,
      read(run.change === null ? 'CI_PROJECT_PATH' : 'CI_MERGE_REQUEST_PROJECT_PATH')
    ),
  })
}
/* lint-enable workspace/lib-require-jsdoc-example */

/**
 * Reads the CI host of a GitLab CI job: the pipeline, the sections that fold a block of the log, the dotenv report that hands values
 * to later jobs, and the ID tokens the job declared. GitLab shows no summary and lists no annotations, and this adapter neither lists
 * a pipeline's jobs nor starts one, so those members are null.
 *
 * @param variables - The job's environment variables, `process.env` in a script.
 * @param options - The files, and the dotenv report's file, the variables of the declared ID tokens and a clock where they are wanted.
 * @returns The host, or the reason there is none: `not a GitLab CI job` anywhere outside one.
 * @throws {TypeError} `Invalid CI host options:` and one line per problem, whatever the variables hold.
 *
 * @example A later job reads values only from a dotenv report, and GitLab shows no summary
 * ```typescript
 * import { appendFileSync, readFileSync } from 'node:fs'
 * import { gitlabCiHost } from '@hyperfrontend/forge/gitlab'
 *
 * const files = { readText: (path: string) => readFileSync(path, 'utf8'), append: (path: string, text: string) => appendFileSync(path, text) }
 * // in .gitlab-ci.yml: artifacts: { reports: { dotenv: handoff.env } }
 * const { value: ci } = gitlabCiHost(process.env, { files, handOffFile: 'handoff.env' })
 *
 * ci?.run.change?.checkout // => 'merged' in a merged results pipeline, 'head' in a merge request pipeline
 * ci?.summary // => null
 * ci?.handOff({ COVERAGE: '93.4' })
 * ```
 *
 * @example A workload token is the ID token the job declared for that audience
 * ```typescript
 * import { appendFileSync, readFileSync } from 'node:fs'
 * import { gitlabCiHost } from '@hyperfrontend/forge/gitlab'
 *
 * const files = { readText: (path: string) => readFileSync(path, 'utf8'), append: (path: string, text: string) => appendFileSync(path, text) }
 * // in .gitlab-ci.yml: id_tokens: { RUNS_TOKEN: { aud: https://runs.example.com } }
 * const { value: ci } = gitlabCiHost(process.env, { files, idTokenVariables: { 'https://runs.example.com': 'RUNS_TOKEN' } })
 * await ci?.workloadToken?.('https://runs.example.com') // => 'eyJ…'
 * ```
 */
export function gitlabCiHost(variables: Readonly<Record<string, string | undefined>>, options: CiHostOptions): Capability<CiHost> {
  return gitlabCiHostOf(variables, options) ?? absent('not a GitLab CI job')
}
