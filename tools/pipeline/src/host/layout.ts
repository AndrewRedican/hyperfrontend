/**
 * The one description of what this repository keeps on its host beyond Git: where the repository
 * is, which pipeline definitions decide how a leg runs, the files and the coverage entry every
 * publishable library must have there, the badges a library's README carries, the run-state
 * service a main run writes to and how the run's jobs are reported there. The only module of the
 * tooling that names files under the host's own directory.
 *
 * @module host/layout
 */

import type { RepositoryAddress } from '@hyperfrontend/forge/address'
import { repositoryAt } from '@hyperfrontend/forge/hosts'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** A file a publishable library must have on the host, with what the generator writes into it. */
export interface LibraryFile {
  /** Workspace-relative, forward slashes. */
  readonly path: string
  /** The content the generator writes. */
  readonly content: string
}

/** The host a badge is served from. */
export interface BadgeHost {
  /** The hostname, matched exactly. */
  readonly host: string
}

/** A badge's mark: a fragment of its URL, or the host serving it. */
export type BadgeMark = RegExp | BadgeHost

/** A badge a library's README must carry. */
export interface ReadmeBadge {
  /** How its absence is reported. */
  readonly name: string
  /** What finds it in the README's badge block. */
  readonly mark: BadgeMark
}

/** The build badge of a library: the page it links to and the image it shows. */
export interface BuildBadge {
  /** The page of the library's status. */
  readonly page: string
  /** The image of the library's status. */
  readonly image: string
}

/** The statistics service a main run uploads each size report to. */
export interface StatisticsService {
  /** The service's origin. */
  readonly service: string
  /** The audience a workload token for the service is asked for. */
  readonly audience: string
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
  /**
   * The files a publishable library must have on the host, with what the generator writes into each.
   *
   * @param project - The library's project name
   * @param libraryPath - The library's workspace-relative root
   * @returns The files
   */
  libraryFiles(project: string, libraryPath: string): readonly LibraryFile[]
  /** The pipeline definition of a push to the main branch, which registers every library's coverage, workspace-relative. */
  readonly mainDefinition: string
  /**
   * How a library's coverage is registered, as the text the main definition must hold.
   *
   * @param flag - The coverage flag
   * @param libraryPath - The library's workspace-relative root
   * @returns The entry
   */
  coverageEntry(flag: string, libraryPath: string): string
  /** The badges a library's README must carry, in the order their absence is reported. */
  readonly badges: readonly ReadmeBadge[]
  /**
   * The build badge of a library.
   *
   * @param project - The library's project name
   * @returns The page and the image
   */
  buildBadge(project: string): BuildBadge
  /** The run-state service a main run writes to. */
  readonly runState: RunStateService
  /** The statistics service a main run uploads size reports to. */
  readonly statistics: StatisticsService
  /** The phase each job that is no leg is reported as, by the job's name on the host. A job that is not listed sends no phase. */
  readonly phases: Readonly<Record<string, string>>
  /** The jobs that are neither a leg nor a phase whose failure still fails the run, by their names on the host. */
  readonly watchedJobs: readonly string[]
  /** The few of the host's credential variables a publishing task keeps, because the registry's client asks the host with them. */
  readonly provenanceVariables: readonly string[]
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

/**
 * The status workflow of a library: it reads the main runs and answers the library's badge.
 *
 * @param project - The library's project name
 * @param libraryPath - The library's workspace-relative root
 * @returns The text of the workflow file
 */
function statusWorkflow(project: string, libraryPath: string): string {
  return `name: ${project}

on:
  workflow_run:
    workflows: [ci]
    types: [completed]
    branches: [main]

permissions:
  actions: read

jobs:
  status:
    uses: ./${HOST_DIRECTORY}/workflows/_lib-status.yml
    with:
      project-name: ${project}
      library-path: ${libraryPath}
`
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
  libraryFiles: (project: string, libraryPath: string) =>
    freeze([{ path: `${HOST_DIRECTORY}/workflows/ci-${project}.yml`, content: statusWorkflow(project, libraryPath) }]),
  mainDefinition: MAIN_DEFINITION,
  coverageEntry: (flag: string, libraryPath: string) => `"${flag}:${libraryPath}"`,
  badges: freeze([
    { name: 'Build badge', mark: /\/github\/actions\/workflow\/status/i },
    { name: 'Coverage badge', mark: { host: 'codecov.io' } },
    { name: 'npm version badge', mark: /\/npm\/v\//i },
    { name: 'Bundle size badge', mark: { host: 'bundlephobia.com' } },
    { name: 'Contributors badge', mark: /\/all-contributors/i },
    { name: 'License badge', mark: /\/license-MIT/i },
    { name: 'npm downloads badge', mark: /\/npm\/dm\//i },
    { name: 'GitHub stars badge', mark: /\/github\/stars/i },
    { name: 'Node version badge', mark: /[/=]node-%3E%3D/i },
    { name: 'Tree-shakeable badge', mark: /[/=]tree%20shakeable/i },
  ]),
  buildBadge: (project: string) => {
    const workflow = `ci-${project}.yml`
    return {
      page: `${REPOSITORY.base}/actions/workflows/${workflow}`,
      image: `https://img.shields.io/github/actions/workflow/status/${REPOSITORY.path}/${workflow}?style=flat-square&logo=github&label=build`,
    }
  },
  runState: freeze({
    service: 'https://runs.hyperfrontend.dev',
    tenant: 'hyperfrontend',
    host: 'github',
    audience: 'hyperfrontend-run-state',
  }),
  statistics: freeze({ service: 'https://stats.hyperfrontend.dev', audience: 'hyperfrontend-statistics' }),
  phases: freeze({
    plan: 'plan',
    'binary-budget': 'binary-budget',
    'version-check': 'version-check',
    'push-tags': 'push-tags',
    'github-release': 'release',
    'dispatch-native-builds': 'native-builds',
  }),
  watchedJobs: freeze(['records']),
  provenanceVariables: freeze(['ACTIONS_ID_TOKEN_REQUEST_URL', 'ACTIONS_ID_TOKEN_REQUEST_TOKEN']),
})
