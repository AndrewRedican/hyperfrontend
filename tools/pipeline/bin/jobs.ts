/**
 * The commands of the jobs around the legs. Of a main run's release jobs: `tag` pushes a tag for
 * each version the run published and hands the new tags on, `release` cuts the release page of each
 * recent tag that has none, and `dispatch-native` starts the native builds of the new tags. Of the
 * job that always runs: `verdict` says whether the run passed from how the jobs it needs ended. Of
 * the plan job and the legs: `graph-state` builds the graph and hands its digest on, or compares it.
 * Of the job that always runs too: `portable` compares what the legs built that must be the same
 * bytes on every platform.
 * Of a change run: `budget` runs the binary budget check, an overrun allowed by the approval label
 * the pull request carries now, `cla` checks that everyone the pull request asks has signed the
 * Contributor License Agreement, and `version-check` checks the version of each library the change
 * reaches, keeping a note on the pull request where one is not the version called for. Of a native
 * build: `attach` attaches files to the release of a tag.
 *
 * @module bin/jobs
 */

import type { Capability, ChangeRequests, ChangeRun, CiHost } from '@hyperfrontend/forge'
import type { Envelope, GraphBody } from '@hyperfrontend/workspace/graph'
import type { Environment, RunResults } from '../src/pipeline/model'
import type { PortableVerdict } from '../src/pipeline/portable'
import type { VersionNote } from '../src/release/version-check'
import { execFileSync } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { posix, resolve } from 'node:path'
import { addressesOf } from '@hyperfrontend/forge/hosts'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { values } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { buildState, stateStatus } from '@hyperfrontend/workspace/graph'
import { CREDENTIAL_VARIABLES } from '../src/host/github/actions'
import { githubArtifactFile } from '../src/host/github/artifacts'
import { githubCla } from '../src/host/github/cla'
import { neededJobs } from '../src/host/github/needs'
import { githubReleases } from '../src/host/github/releases'
import { HOST_LAYOUT } from '../src/host/layout'
import { runCommand } from '../src/pipeline/execute'
import { Environment as Environments } from '../src/pipeline/model'
import { comparePortable, PORTABLE_VERDICT, portableRecords } from '../src/pipeline/portable'
import { verdictOf } from '../src/pipeline/verdict'
import { fileAsset } from '../src/release/asset'
import { claCheck } from '../src/release/cla'
import { registerTextAt } from '../src/release/cla-register'
import { cutReleases } from '../src/release/cut'
import { nativeDispatches } from '../src/release/native'
import { recentTags, releaseOf } from '../src/release/notes'
import { publishedProjects, tagsToCreate } from '../src/release/tags'
import { versionCheck, versionChecker } from '../src/release/version-check'

/** Where the pipeline keeps its files, workspace-relative. */
const PIPELINE_DIRECTORY = '.hf/pipeline'

/** The branch the native builds run on, and the changelogs are linked on. */
const MAIN_BRANCH = 'main'

/** The binary budget check, workspace-relative. */
const BUDGET_SCRIPT = 'tools/pipeline/scripts/check-binary-budget.mjs'

/** The registry's page of a package. */
const PACKAGE_PAGE = 'https://www.npmjs.com/package/'

/** The Contributor License Agreement, workspace-relative. */
const AGREEMENT = 'CLA.md'

/** The heading the CI host shows above the one line that says who does what next about the agreement. */
const AGREEMENT_TITLE = 'Contributor License Agreement'

/** What the commands share with the pipeline's command line. */
export interface JobContext {
  /** The workspace root, absolute. */
  readonly root: string
  /** The CI host the process runs on, or null. */
  readonly host: CiHost | null
  /** Writes a line of the job's log. */
  readonly say: (line: string) => void
  /** Reads a workspace-relative file, or answers null where it is absent. */
  readonly readText: (path: string) => string | null
  /** The host's change requests, or the reason there are none. */
  readonly changes: Capability<ChangeRequests>
}

/** The note key the version check keeps its note under. */
const VERSION_NOTE = 'version-check'

/**
 * The note the version check keeps on the change request a run checks.
 *
 * @param changes - The host's change requests, or the reason there are none
 * @param change - The change request the run checks, or null
 * @returns The note, under the version check's key, or the reason none can be kept
 */
function versionNoteOf(changes: Capability<ChangeRequests>, change: ChangeRun | null): VersionNote | string {
  if (change === null) return 'the run checks no change request'
  const { value: requests, reason } = changes
  if (requests === null) return reason
  return { branch: change.headBranch, set: (body) => requests.setNote(change.id, VERSION_NOTE, body) }
}

/** A project of the graph the plan was made from: its name and its root. */
interface ProjectRoot {
  /** The project's name. */
  readonly name: string
  /** Its root, workspace-relative with forward slashes. */
  readonly root: string
}

/** What a project's manifest says of it, as far as it is read. */
interface Manifest {
  /** The package's name. */
  readonly name?: unknown
  /** Its version. */
  readonly version?: unknown
}

/** The commands of the jobs around the legs. */
export interface JobCommands {
  /** Tags the published versions; answers whether it succeeded. */
  tag(): boolean
  /** Cuts the missing release pages of the newest `lookback` tags of each project. */
  release(lookback: number): Promise<boolean>
  /** Starts the native builds of the tags given. */
  dispatchNative(tags: string): Promise<boolean>
  /** Says whether the run passed, from the needed jobs the environment hands over. */
  verdict(required: string, needs: string | undefined): boolean
  /** Builds the graph and hands its digest on; with a digest to expect, fails on another. */
  graphState(expect: string | undefined): boolean
  /** Compares the outputs the legs recorded as the same on every platform; answers whether every leg built the same bytes. */
  portable(): Promise<boolean>
  /** Runs the binary budget check against the change request's base; answers whether it passed. */
  budget(): Promise<boolean>
  /** Checks that everyone the change request asks has signed the Contributor License Agreement, by the register its base branch holds; answers whether it passed. */
  cla(): Promise<boolean>
  /** Checks the version of each of the given libraries, keeping the change request's note; answers whether every version is valid. */
  versionCheck(projects: () => readonly string[]): Promise<boolean>
  /** Attaches files to the release of a tag, each replacing one of the same name; answers whether every one was attached. */
  attach(tag: string, files: readonly string[]): Promise<boolean>
}

/**
 * The commands of the jobs around the legs, on the pipeline's host and workspace.
 *
 * @param context - The workspace, the host and where lines go
 * @returns What `tag`, `release`, `dispatch-native`, `verdict`, `graph-state`, `portable`, `budget`, `cla`, `version-check` and `attach` call
 */
export function jobCommands(context: JobContext): JobCommands {
  const { root, host, say, readText, changes } = context
  const git = (args: readonly string[]): string => execFileSync('git', [...args], { cwd: root, encoding: 'utf8' })
  const warn = (line: string): void => say(host?.log.annotation?.('warning', line) ?? line)
  const projects = (): readonly ProjectRoot[] => {
    const text = readText(`${PIPELINE_DIRECTORY}/graph.json`)
    return text === null
      ? []
      : (parse(text) as Envelope<GraphBody>).body.projects.map((project) => ({ name: project.name, root: project.root }))
  }
  const manifestOf = (projectRoot: string): Manifest | null => {
    const text = readText(posix.join(projectRoot, 'package.json'))
    return text === null ? null : (parse(text) as Manifest)
  }
  const textOf = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null)

  return {
    tag: () => {
      const results = values(Environments).flatMap((environment: Environment) => {
        const text = readText(`${PIPELINE_DIRECTORY}/results-${environment}.json`)
        return text === null ? [] : [parse(text) as RunResults]
      })
      if (results.length === 0) warn('No leg left results, so nothing is tagged')
      const tagging = tagsToCreate({
        published: publishedProjects(results),
        projects: projects(),
        versionOf: (projectRoot) => textOf(manifestOf(projectRoot)?.version),
        exists: (tag) => {
          try {
            git(['rev-parse', '-q', '--verify', `refs/tags/${tag}`])
            return true
          } catch {
            return false
          }
        },
      })
      for (const line of tagging.lines) say(line)
      for (const tag of tagging.created) git(['tag', tag])
      if (tagging.created.length > 0) git(['push', 'origin', ...tagging.created.map((tag) => `refs/tags/${tag}`)])
      // why: handed on after the push, so the jobs behind this one only ever see tags that exist on the host
      host?.handOff({ tags: tagging.created.join(',') })
      return true
    },
    release: async (lookback) => {
      const { value: releases, reason } = githubReleases(process.env, fetch)
      if (releases === null) {
        warn(`No release page is cut: ${reason}`)
        return false
      }
      const tags = recentTags(
        git(['tag'])
          .split(/\r?\n/)
          .filter((line) => line !== ''),
        lookback
      )
      say(`Checking the newest ${lookback} version tags of each project: ${tags.map((tag) => tag.tag).join(', ')}`)
      const roots = createMap(projects().map((project) => [project.name, project.root] as const))
      const addresses = addressesOf(HOST_LAYOUT.repository)
      await cutReleases({
        tags,
        releases,
        say,
        pageOf: (tag) => {
          const projectRoot = roots.get(tag.project) ?? null
          const changelogPath = projectRoot === null ? null : posix.join(projectRoot, 'CHANGELOG.md')
          const name = projectRoot === null ? null : textOf(manifestOf(projectRoot)?.name)
          return releaseOf(tag, {
            changelogPath,
            changelog: changelogPath === null ? null : readText(changelogPath),
            packagePage: name === null ? null : `${PACKAGE_PAGE}${name}`,
            changelogPage:
              changelogPath === null ? null : addresses.file({ revision: { kind: 'branch', name: MAIN_BRANCH }, path: changelogPath }),
          })
        },
      })
      return true
    },
    dispatchNative: async (tags) => {
      const created = tags.split(',').filter((tag) => tag !== '')
      const { runs, lines } = nativeDispatches(created, HOST_LAYOUT.nativeBuilds, MAIN_BRANCH)
      for (const line of lines) say(line)
      if (runs.length === 0) return true
      const start = host?.startRun ?? null
      if (start === null) {
        say('the CI host cannot start a run, so no native build is dispatched')
        return false
      }
      for (const run of runs) await start(run)
      return true
    },
    verdict: (required, needs) => {
      const jobs = neededJobs(needs)
      if (jobs === null) {
        say('the jobs the run needs were not handed over, so the run cannot be said to have passed')
        return false
      }
      const verdict = verdictOf(
        jobs,
        required.split(',').filter((name) => name !== '')
      )
      for (const line of verdict.lines) say(line)
      return verdict.passed
    },
    graphState: (expect) => {
      const { outcome } = buildState(root, { force: true })
      const lines = [`graph state ${outcome.plan.mode}: ${outcome.plan.reparse.length} files parsed`]
      const digest = stateStatus(root).digests?.['graph.json'] ?? ''
      for (const line of lines) say(line)
      host?.summary?.(`${lines.join('\n')}\n\n`)
      if (expect === undefined) {
        host?.handOff({ digest })
        return true
      }
      say(`graph.json digest ${digest}, the plan's ${expect}`)
      return digest === expect
    },
    portable: async () => {
      const startedAt = dateNow()
      const legs = values(Environments).flatMap((environment: Environment) => {
        const text = readText(`${PIPELINE_DIRECTORY}/results-${environment}.json`)
        return text === null ? [] : [parse(text) as RunResults]
      })
      const { records, lines: unread } = await portableRecords(legs, async (run, environment) => {
        // why: a task that kept an earlier run's outcome recorded its outputs there, in the results that run's leg uploaded
        const read = githubArtifactFile(process.env, fetch, run)
        if (read === null) throw createError('no CI host hands the results of an earlier run')
        const { artifact, file } = HOST_LAYOUT.legResults(environment)
        return parse(await read(artifact, file)) as RunResults
      })
      for (const line of unread) warn(line)
      const { passed, compared, lines } = comparePortable(records)
      // why: the step that ends the attempt runs after this one and reports the comparison as a phase of the run from this file
      const verdict: PortableVerdict = { passed, compared, startedAt, endedAt: dateNow() }
      writeFileSync(resolve(root, PORTABLE_VERDICT), `${stringify(verdict, null, 2)}\n`)
      for (const line of lines) say(line)
      host?.summary?.(`${[...unread, ...lines].join('\n')}\n\n`)
      return passed
    },
    budget: async () => {
      const change = host?.run.change ?? null
      // why: the label is read when the job runs, so running the job again after labelling the pull request sees it; a host that cannot be asked rejects, which fails the step
      const labels = change === null || changes.value === null ? [] : ((await changes.value.get(change.id))?.labels ?? [])
      const approved = labels.includes(HOST_LAYOUT.budgetApprovalLabel)
      if (approved) say(`the pull request carries ${HOST_LAYOUT.budgetApprovalLabel}, so an overrun is allowed`)
      const base = change === null ? 'origin/main' : `origin/${change.baseBranch}`
      try {
        execFileSync(process.execPath, [BUDGET_SCRIPT, '--base', base, ...(approved ? ['--allow-over-budget'] : [])], {
          cwd: root,
          stdio: 'inherit',
        })
        return true
      } catch {
        return false
      }
    },
    cla: () =>
      claCheck({
        change: host?.run.change?.id ?? null,
        reads: githubCla(process.env, fetch),
        // why: read from the base branch as the clone fetched it and never from the checkout, which holds the change's own tree: a change cannot sign for itself
        registerAt: (branch) => registerTextAt(git, `origin/${branch}`, HOST_LAYOUT.claRegister),
        register: HOST_LAYOUT.claRegister,
        agreementOn: (branch) => addressesOf(HOST_LAYOUT.repository).file({ revision: { kind: 'branch', name: branch }, path: AGREEMENT }),
        say,
        fail: (line) => say(host?.log.annotation?.('error', line, AGREEMENT_TITLE) ?? line),
      }),
    versionCheck: (projects) =>
      versionCheck({
        projects,
        // why: the check needs none of the job's credentials, on a CI host or off one, where a shell may hold a token too
        check: versionChecker({ root, withhold: host?.credentialVariables ?? CREDENTIAL_VARIABLES, run: runCommand }),
        note: versionNoteOf(changes, host?.run.change ?? null),
        say,
        warn,
      }),
    attach: async (tag, files) => {
      if (files.length === 0) {
        say('attach needs at least one file')
        return false
      }
      // why: a pattern the shell found nothing for reaches the command as it was written, and names no file
      const missing = files.filter((file) => !existsSync(resolve(root, file)))
      if (missing.length > 0) {
        say(`no such file: ${missing.join(', ')}`)
        return false
      }
      const { value: releases, reason } = githubReleases(process.env, fetch)
      const attachFile = releases?.attach ?? null
      if (attachFile === null) {
        warn(`No file is attached: ${reason ?? 'the host keeps no files on a release'}`)
        return false
      }
      for (const file of files) {
        const asset = fileAsset(resolve(root, file))
        await attachFile(tag, asset)
        say(`attached ${asset.name} to ${tag}`)
      }
      return true
    },
  }
}
