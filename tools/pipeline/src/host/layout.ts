/**
 * The one description of what this repository keeps on its host beyond Git: where the repository
 * is, which pipeline definitions decide how a leg runs, the services a main run writes to and how
 * the run's jobs are reported there. The only module of the tooling that names files under the
 * host's own directory.
 *
 * @module host/layout
 */

import type { RepositoryAddress } from '@hyperfrontend/forge/address'
import { repositoryAt } from '@hyperfrontend/forge/hosts'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** The statistics service a main run uploads each size report to. */
export interface StatisticsService {
  /** The service's origin. */
  readonly service: string
  /** The audience a workload token for the service is asked for. */
  readonly audience: string
}

/** Where a leg's job leaves the results of its run. */
export interface LegResultsFile {
  /** The artifact the leg's job uploads. */
  readonly artifact: string
  /** The results file's path inside the artifact. */
  readonly file: string
}

/** The run-state service a main run writes its state to, and how it names this repository and its host. */
export interface RunStateService {
  /** The service's origin. */
  readonly service: string
  /** The service's name for this repository. */
  readonly tenant: string
  /** The service's name for the host. */
  readonly host: string
  /** The audience a workload token for the service is asked for. */
  readonly audience: string
  /** What the address of every page the service takes for this repository starts with: the pages of its runs. */
  readonly runPages: string
}

/** The pipeline definitions a change to which reaches past every task. */
export interface DefinitionFiles {
  /** Those whose change makes every leg run its own steps; one ending in a slash is a directory. */
  readonly everyLeg: readonly string[]
  /** Those an inheriting run must not skip past; one ending in a slash is a directory. */
  readonly inheritance: readonly string[]
}

/** What this repository keeps on its host beyond Git. Private to the tooling. */
export interface RepositoryHostLayout {
  /** The repository. */
  readonly repository: RepositoryAddress
  /** The pipeline definitions whose change makes every leg run its own steps, and those an inheriting run must not skip past. */
  readonly definitionFiles: DefinitionFiles
  /** The pipeline definition of a push to the main branch, workspace-relative. */
  readonly mainDefinition: string
  /** The run-state service a main run writes to. */
  readonly runState: RunStateService
  /** The statistics service a main run uploads size reports to. */
  readonly statistics: StatisticsService
  /** The phase each job that is no leg is reported as, by the job's name on the host. A job that is not listed sends no phase. */
  readonly phases: Readonly<Record<string, string>>
  /** The one phase that what others report on a run's commit is reported as: the runs of the other pipeline definitions, the checks of the host's applications and the marks set on the commit. */
  readonly otherChecksPhase: string
  /** The one phase that the comparison of what the legs built for every platform is reported as. */
  readonly portablePhase: string
  /** The jobs that are neither a leg nor a phase whose failure still fails the run, by their names on the host. */
  readonly watchedJobs: readonly string[]
  /** The few of the host's credential variables a publishing task keeps, because the registry's client asks the host with them. */
  readonly provenanceVariables: readonly string[]
  /** The pipeline that builds a project's binaries for a new tag of it, by project. */
  readonly nativeBuilds: Readonly<Record<string, string>>
  /**
   * Where a leg's job leaves the results of its run for the other jobs of the run: the artifact the pipeline definitions upload, and the
   * file inside it.
   *
   * @param leg - Whose job left the results
   * @returns The artifact's name and the file's path inside it
   */
  legResults(leg: string): LegResultsFile
  /** The label that asks a change request's runs to run every task, inheriting nothing. */
  readonly runAllLabel: string
  /** The label that allows a change request's binaries to grow past their budget. */
  readonly budgetApprovalLabel: string
  /** The register of the accounts that signed the Contributor License Agreement, workspace-relative; read as the branch a change is proposed to holds it. */
  readonly claRegister: string
}

/** The directory the host reads its own configuration from. */
const HOST_DIRECTORY = '.github'

/** The pipeline definition of a pull request. */
const CHANGE_DEFINITION = `${HOST_DIRECTORY}/workflows/ci-pr.yml`

/** The pipeline definition of a push to the main branch. */
const MAIN_DEFINITION = `${HOST_DIRECTORY}/workflows/ci-main.yml`

/** The steps the definitions share. */
const SHARED_STEPS = `${HOST_DIRECTORY}/actions/`

/** Where this repository lives. */
const REMOTE = 'https://github.com/AndrewRedican/hyperfrontend'

/**
 * The repository a remote names, which the layout cannot do without.
 *
 * @param remote - A Git remote or a repository's home address
 * @returns The repository it names
 * @throws {Error} When no known host claims the remote
 */
export function repositoryOf(remote: string): RepositoryAddress {
  const repository = repositoryAt(remote)
  if (repository === null) throw createError(`no known host claims ${remote}`)
  return repository
}

/** The repository the remote names. */
const REPOSITORY = repositoryOf(REMOTE)

/** This repository's layout on GitHub. */
export const HOST_LAYOUT: RepositoryHostLayout = freeze({
  repository: REPOSITORY,
  definitionFiles: freeze({
    everyLeg: freeze([CHANGE_DEFINITION, MAIN_DEFINITION, SHARED_STEPS]),
    inheritance: freeze([CHANGE_DEFINITION, SHARED_STEPS]),
  }),
  mainDefinition: MAIN_DEFINITION,
  runState: freeze({
    service: 'https://runs.hyperfrontend.dev',
    tenant: 'hyperfrontend',
    host: 'github',
    audience: 'hyperfrontend-run-state',
    // context: the service's settings hold a page to the same prefix, as `runPagePrefix` of this repository
    runPages: `${REMOTE}/actions/runs/`,
  }),
  statistics: freeze({ service: 'https://stats.hyperfrontend.dev', audience: 'hyperfrontend-statistics' }),
  phases: freeze({
    plan: 'plan',
    'binary-budget': 'binary-budget',
    cla: 'cla',
    'version-check': 'version-check',
    'push-tags': 'push-tags',
    'github-release': 'release',
    'dispatch-native-builds': 'native-builds',
    shells: 'shells',
    'artifact-host': 'artifact-host',
  }),
  otherChecksPhase: 'other-checks',
  portablePhase: 'portable',
  watchedJobs: freeze([]),
  provenanceVariables: freeze(['ACTIONS_ID_TOKEN_REQUEST_URL', 'ACTIONS_ID_TOKEN_REQUEST_TOKEN']),
  nativeBuilds: freeze({ 'lib-builder': 'ci-lib-builder-native' }),
  // context: the `Upload results` step of both pipeline definitions names the artifact `pipeline-results-<leg>` and uploads the results file at its root
  legResults: (leg: string) => freeze({ artifact: `pipeline-results-${leg}`, file: `results-${leg}.json` }),
  runAllLabel: 'pipeline-run-all',
  budgetApprovalLabel: 'binary-budget-approved',
  claRegister: `${HOST_DIRECTORY}/cla-signatures.json`,
})
