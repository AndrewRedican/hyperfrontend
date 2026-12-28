/**
 * How a selection becomes tasks: an e2e task joins the chain of the library it tests, every task
 * gains the tasks it needs first as tasks of its own (what its `dependsOn` names, the build of
 * the library an e2e task tests, the build a publish publishes), each planned once however many
 * tasks need it, a built publishable library gains its floor probe and, when its e2e project
 * ships a consumer smoke, its smokes, a built demo, service or Website that declares a Railway service
 * gains its deploy on `main`, the workspace gains the provision those deploys wait on, the Windows and
 * macOS environments each take the typecheck, lint, test, build and e2e of the libraries and tools,
 * and every task learns what it needs.
 *
 * @module pipeline/fold
 */

import type { ProjectRecord, WorkspaceGraph } from '@hyperfrontend/workspace/graph'
import type { Chain, Environment, PlanReason, PlanTask } from './model'
import { posix } from 'node:path'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { compareText, hasTarget, libraryOfE2e, prerequisitesOf, projectOfFile } from '@hyperfrontend/workspace/graph'
import { HOST_LAYOUT } from '../host/layout'
import {
  ALIAS_HOOK,
  declaredFloor,
  DEPLOY_SCRIPT,
  majorOf,
  nodeCommand,
  PipelineTarget,
  PROBE_SCRIPT,
  PROVISION_SCRIPT,
  RAILWAY_CONFIG,
  SIZE_SCRIPT,
  SMOKE_SCRIPT,
  targetRank,
  taskCommand,
} from './commands'
import { Environment as Environments, PipelineRule, planReason, splitTaskId, Weight } from './model'

/** The targets the sibling environments, Windows and macOS, run for every library and tool. */
const SIBLING_TARGETS = createSet(['typecheck', 'lint', 'test', 'build', 'e2e'])

/** The projects the sibling environments cover. */
const SIBLING_PROJECTS = /^(lib|tool)-/

/**
 * The environments whose pipeline runs a project's typecheck, lint, test, build and e2e: Linux for
 * every project, and Windows and macOS too for a library or a tool. A package's declared
 * operating-system support is checked against this, so it never claims an environment no run covers.
 *
 * @param project - The project's name
 * @returns The environments, Linux first
 *
 * @example The environments a library and an application run in
 * ```typescript
 * exercisedEnvironments('lib-logging') // => ['linux', 'windows', 'macos']
 * exercisedEnvironments('docs-site') // => ['linux']
 * ```
 */
export function exercisedEnvironments(project: string): Environment[] {
  return SIBLING_PROJECTS.test(project) ? [Environments.Linux, Environments.Windows, Environments.MacOS] : [Environments.Linux]
}

/** The targets that run after a chain's build, when the plan builds it. */
const AFTER_BUILD = createSet<string>([
  'e2e',
  PipelineTarget.Probe,
  PipelineTarget.SmokeFloor,
  PipelineTarget.SmokeMajor,
  'publish',
  // why: a verify rebuilds the output it checks, so it must never run beside the build writing the same directory
  'verify',
  PipelineTarget.Deploy,
])

/** The targets that run after every other task of their chain. */
// why: the provision runs after the workspace's lint, which checks the file it applies
const CHAIN_LAST = createSet<string>(['publish', PipelineTarget.Provision, PipelineTarget.Deploy])

// why: a size task follows its library's publish, so no task that ends a chain waits for it
const LAST_OF_ALL = createSet<string>([...CHAIN_LAST, PipelineTarget.Size])

/** What a task is made of before its needs are known. */
type TaskFields = Omit<PlanTask, 'needs' | 'env'> & Partial<Pick<PlanTask, 'env'>>

/**
 * A task without needs yet.
 *
 * @param fields - Everything but the needs
 * @returns The task, with an empty environment unless given one
 */
function task(fields: TaskFields): PlanTask {
  return { ...fields, env: fields.env ?? {}, needs: [] }
}

/**
 * Whether a project publishes a package.
 *
 * @param project - Any project of the graph
 * @returns True for a public package with a publish target
 */
export function isPublishable(project: ProjectRecord): boolean {
  return project.manifest !== null && project.manifest.private !== true && hasTarget(project, 'publish')
}

/** What a project's `metadata.deploy` declares, as far as the pipeline reads it. */
interface DeployMetadata {
  /** The provider. */
  readonly provider?: unknown
  /** The service. */
  readonly service?: unknown
  /** Where the deployed service answers. */
  readonly origin?: unknown
  /** How the project is deployed. */
  readonly kind?: unknown
  /** The directory its build writes the files of a Website to, from the workspace root. */
  readonly publishDir?: unknown
}

/**
 * The Railway service a project deploys to.
 *
 * @param project - Any project of the graph
 * @returns The service `metadata.deploy` names when its provider is `railway`, else null
 */
export function railwayService(project: ProjectRecord): string | null {
  const deploy = project.configuration?.metadata?.['deploy'] as DeployMetadata | undefined
  return deploy?.provider === 'railway' && typeof deploy.service === 'string' ? deploy.service : null
}

/**
 * The directory a project deployed as a Website pushes: Railway's edge serves files and builds no
 * commit for them, so the deploy sends what the run's own build wrote.
 *
 * @param project - Any project of the graph
 * @returns The directory `metadata.deploy.publishDir` names when its kind is `website`, else null
 */
export function publishedDirectory(project: ProjectRecord): string | null {
  const deploy = project.configuration?.metadata?.['deploy'] as DeployMetadata | undefined
  return deploy?.kind === 'website' && typeof deploy.publishDir === 'string' ? deploy.publishDir : null
}

/**
 * Whether a project deploys the statistics service a main run uploads its size reports to: its `metadata.deploy` names that service's
 * origin.
 *
 * @param project - A project of the graph, or undefined
 * @returns True for the statistics service's own project
 */
function deploysStatistics(project: ProjectRecord | undefined): boolean {
  const deploy = project?.configuration?.metadata?.['deploy'] as DeployMetadata | undefined
  return deploy?.origin === HOST_LAYOUT.statistics.service
}

/**
 * The e2e projects testing a library.
 *
 * @param graph - The graph the projects belong to
 * @param library - The library tested
 * @returns The projects with an e2e target naming the library as an implicit dependency, by name
 */
export function e2eProjectsOf(graph: WorkspaceGraph, library: ProjectRecord): ProjectRecord[] {
  return [...graph.projects.values()]
    .filter((project) => hasTarget(project, 'e2e') && project.implicitDependencies.includes(library.name))
    .sort((left, right) => compareText(left.name, right.name))
}

/**
 * The workspace packages a library's published manifest depends on.
 *
 * @param graph - The graph the projects belong to
 * @param project - The library
 * @returns The projects named by the manifest's dependencies and peer dependencies
 */
export function upstreamPackages(graph: WorkspaceGraph, project: ProjectRecord): ProjectRecord[] {
  const byPackage = createMap<string, ProjectRecord>()
  for (const candidate of graph.projects.values()) {
    if (candidate.manifest?.name !== undefined) byPackage.set(candidate.manifest.name, candidate)
  }
  const named = [...keys(project.manifest?.dependencies ?? {}), ...keys(project.manifest?.peerDependencies ?? {})]
  return named.map((name) => byPackage.get(name)).filter((candidate): candidate is ProjectRecord => candidate !== undefined)
}

/**
 * The tasks the pipeline runs after a library's build on the Linux environment: the floor probe
 * of a publishable package, and the consumer smokes of a library whose e2e project ships one.
 *
 * @param graph - The graph the projects belong to
 * @param library - The built library
 * @param environment - Where the tasks run
 * @param smokesOnly - Whether to leave the probe out
 * @returns The tasks
 */
function afterBuild(graph: WorkspaceGraph, library: ProjectRecord, environment: Environment, smokesOnly: boolean): PlanTask[] {
  const build = `${library.name}:build`
  const floor = declaredFloor(library.manifest?.engines?.['node'])
  const tasks: PlanTask[] = []
  if (!smokesOnly && isPublishable(library)) {
    tasks.push(
      task({
        id: `${library.name}:${PipelineTarget.Probe}`,
        project: library.name,
        target: PipelineTarget.Probe,
        environment,
        weight: Weight.Light,
        reasons: [
          planReason(PipelineRule.PipelineTask, `loads every entry of the built package on Node.js ${floor ?? 'of the workspace'}`, [
            build,
          ]),
        ],
        command: nodeCommand(floor, PROBE_SCRIPT),
        env: { HF_DIST: posix.join('dist', library.root) },
      })
    )
  }
  for (const e2e of e2eProjectsOf(graph, library)) {
    const script = posix.join(e2e.root, SMOKE_SCRIPT)
    if (!e2e.files.includes(script)) continue
    const releases: [string, string | null][] =
      floor === null
        ? [[PipelineTarget.SmokeFloor, null]]
        : [
            [PipelineTarget.SmokeFloor, floor],
            [PipelineTarget.SmokeMajor, majorOf(floor)],
          ]
    for (const [target, release] of releases) {
      tasks.push(
        task({
          id: `${library.name}:${target}`,
          project: library.name,
          target,
          environment,
          weight: Weight.Light,
          reasons: [
            planReason(PipelineRule.PipelineTask, `drives the packed package from a consumer on Node.js ${release ?? 'of the workspace'}`, [
              build,
            ]),
          ],
          command: nodeCommand(release, script),
        })
      )
    }
  }
  return tasks
}

/**
 * The size analysis of a publishable library: on a main run of the package npm holds for the version its manifest names, after its
 * publish where one is planned; on a pull request of its build, packed. Heavy, since terser and rollup run over every entry.
 *
 * @param project - The library
 * @param environment - Where the task runs
 * @param main - Whether the run publishes, which measures npm's tarball rather than the build
 * @param afterPublish - Whether a publish of the library precedes it, so npm is given time to know the version
 * @returns The task, without needs
 */
function sizeTask(project: ProjectRecord, environment: Environment, main: boolean, afterPublish: boolean): PlanTask {
  const flags = main ? (afterPublish ? ['--after-publish'] : []) : ['--local']
  const what = main ? `the package npm holds for ${project.manifest?.name}@${project.manifest?.version}` : 'the packed build'
  return task({
    id: `${project.name}:${PipelineTarget.Size}`,
    project: project.name,
    target: PipelineTarget.Size,
    environment,
    weight: Weight.Heavy,
    reasons: [planReason(PipelineRule.PipelineTask, `measures ${what}`, main ? [] : [`${project.name}:build`])],
    command: ['node', '--import', ALIAS_HOOK, SIZE_SCRIPT, project.name, ...flags],
  })
}

/**
 * The deploy after the build of a demo, a service or a Website: the commit the run is of goes to the
 * Railway service the project declares, once the chain's other tasks have passed. Railway builds that
 * commit with the build command its configuration states, so a demo served as files and a service
 * started from its built main deploy through the same task. A Website is pushed the directory the
 * run's build of it wrote instead, since Railway builds nothing for one. A deploy is the project's
 * release, so it follows a build the change can alter and never a build selected only to check the
 * engine that runs it.
 *
 * @param project - The built project
 * @param environment - Where the task runs
 * @returns The task, or null when the project declares no Railway service
 */
function deployTask(project: ProjectRecord, environment: Environment): PlanTask | null {
  const service = railwayService(project)
  if (service === null) return null
  const published = publishedDirectory(project)
  return task({
    id: `${project.name}:${PipelineTarget.Deploy}`,
    project: project.name,
    target: PipelineTarget.Deploy,
    environment,
    weight: Weight.Light,
    reasons: [
      planReason(
        PipelineRule.PipelineTask,
        `${published === null ? 'deploys the commit' : 'pushes the build'} to the Railway service ${service}`,
        [`${project.name}:build`]
      ),
    ],
    command: ['node', DEPLOY_SCRIPT],
    env: published === null ? { HF_DEPLOY_SERVICE: service } : { HF_DEPLOY_SERVICE: service, HF_DEPLOY_PUBLISH_DIR: published },
  })
}

/**
 * The provision before the deploys: the Railway configuration goes to the production environment
 * in the chain of the project owning it, the workspace's root project.
 *
 * @param graph - The graph the projects belong to
 * @param environment - Where the task runs
 * @returns The task, or null when no project owns the configuration
 */
function provisionTask(graph: WorkspaceGraph, environment: Environment): PlanTask | null {
  const owner = projectOfFile(graph.projects, RAILWAY_CONFIG)
  if (owner === null) return null
  return task({
    id: `${owner.name}:${PipelineTarget.Provision}`,
    project: owner.name,
    target: PipelineTarget.Provision,
    environment,
    weight: Weight.Light,
    reasons: [planReason(PipelineRule.PipelineTask, `applies ${RAILWAY_CONFIG} to the production environment before the deploys`)],
    command: ['node', PROVISION_SCRIPT],
  })
}

/**
 * A task of a project's target: an e2e task in the chain of the library it tests, any other in
 * its own project's chain; heavy for a library build, light otherwise.
 *
 * @param graph - The graph the projects belong to
 * @param id - `<project>:<target>`, of a project the graph knows
 * @param reasons - Why the task is in the plan
 * @param environment - Where the task runs
 * @returns The task, without needs
 */
function projectTask(graph: WorkspaceGraph, id: string, reasons: readonly PlanReason[], environment: Environment): PlanTask {
  const { project: name, target } = splitTaskId(id)
  const project = graph.projects.get(name) as ProjectRecord
  const library = target === 'e2e' ? libraryOfE2e(graph, project) : null
  const folded =
    library === null
      ? []
      : [planReason(PipelineRule.Folded, `runs in the chain of ${library.name}, the library it tests`, [`${library.name}:build`])]
  return task({
    id,
    project: library?.name ?? name,
    target,
    environment,
    weight: target === 'build' && project.type === 'lib' ? Weight.Heavy : Weight.Light,
    reasons: [...reasons, ...folded],
    command: taskCommand(id),
  })
}

/**
 * The tasks a task needs first, as its `dependsOn` names them.
 *
 * @param graph - The graph the projects belong to
 * @param item - The task, of a project the graph knows
 * @returns The task ids, each once
 */
function prerequisiteIds(graph: WorkspaceGraph, item: PlanTask): string[] {
  const { project: name, target } = splitTaskId(item.id)
  return prerequisitesOf(graph, graph.projects.get(name) as ProjectRecord, target).map((prerequisite) => prerequisite.id)
}

/**
 * Adds the tasks the tasks of one environment need first, transitively and each once. A task
 * already planned keeps its reasons; a task added runs the owned task command, joins its own
 * project's chain and carries a reason naming the tasks that need it.
 *
 * @param graph - The graph the projects belong to
 * @param tasks - The environment's tasks by id, which the added tasks join
 * @param environment - Where the tasks run
 */
function addPrerequisites(graph: WorkspaceGraph, tasks: Map<string, PlanTask>, environment: Environment): void {
  const dependents = createMap<string, string[]>()
  const queue = [...tasks.values()]
  // why: the loop also visits the tasks it appends, so the prerequisites of an added task are added too.
  for (const item of queue) {
    for (const id of prerequisiteIds(graph, item)) {
      const known = tasks.get(id)
      if (known !== undefined && !dependents.has(id)) continue
      dependents.set(id, [...(dependents.get(id) ?? []), item.id])
      if (known !== undefined) continue
      const added = projectTask(graph, id, [], environment)
      tasks.set(id, added)
      queue.push(added)
    }
  }
  for (const [id, needing] of dependents) {
    const added = tasks.get(id) as PlanTask
    const names = [...needing].sort(compareText)
    tasks.set(id, {
      ...added,
      reasons: [planReason(PipelineRule.PipelineTask, `needed first by ${names.join(', ')}`, names), ...added.reasons],
    })
  }
}

/** Which libraries a plan measures the size of. */
export interface Measured {
  /** Off a main run: whether each planned build of a publishable library is packed and measured. */
  readonly builds: boolean
  /** On a main run: the publishable libraries whose current version has no measurement of the analyser's format. */
  readonly versions: readonly string[]
}

/**
 * The Linux tasks of a selection: one per selected task, e2e tasks folded into their library's
 * chain, then every task they need first, then the probes and smokes after the library builds
 * and, on `main`, the deploy after the build of a demo or a service that declares a Railway service and whose
 * build the change can alter, and the provision, whenever a deploy is planned or the Railway
 * configuration changed.
 *
 * @param graph - The graph the projects belong to
 * @param selected - The selected task ids with their reasons
 * @param main - Whether publish, provision and deploy tasks are kept
 * @param railwayChanged - Whether the change reaches the Railway configuration
 * @param shipped - The builds whose output the change can alter, by task id; a project deploys only after one of them
 * @param measured - Which libraries the plan measures the size of
 * @returns The tasks, without needs
 */
export function linuxTasks(
  graph: WorkspaceGraph,
  selected: ReadonlyMap<string, readonly PlanReason[]>,
  main: boolean,
  railwayChanged = false,
  shipped: ReadonlySet<string> = createSet(),
  measured: Measured = { builds: false, versions: [] }
): PlanTask[] {
  const tasks = createMap<string, PlanTask>()
  for (const [id, reasons] of selected) {
    const { project: name, target } = splitTaskId(id)
    const project = graph.projects.get(name)
    if (project === undefined) continue
    if (target === 'publish' && (!main || !isPublishable(project))) continue
    tasks.set(id, projectTask(graph, id, reasons, Environments.Linux))
  }
  addPrerequisites(graph, tasks, Environments.Linux)
  for (const item of [...tasks.values()]) {
    if (item.target !== 'build') continue
    const project = graph.projects.get(item.project) as ProjectRecord
    for (const added of afterBuild(graph, project, Environments.Linux, false)) tasks.set(added.id, added)
    if (!main && measured.builds && isPublishable(project))
      tasks.set(`${project.name}:${PipelineTarget.Size}`, sizeTask(project, Environments.Linux, false, false))
    const deploy = main && shipped.has(item.id) ? deployTask(project, Environments.Linux) : null
    if (deploy !== null) tasks.set(deploy.id, deploy)
  }
  for (const name of main ? measured.versions : []) {
    const project = graph.projects.get(name)
    if (project === undefined || !isPublishable(project)) continue
    tasks.set(`${name}:${PipelineTarget.Size}`, sizeTask(project, Environments.Linux, true, tasks.has(`${name}:publish`)))
  }
  const deploys = [...tasks.values()].some((item) => item.target === PipelineTarget.Deploy)
  const provision = main && (deploys || railwayChanged) ? provisionTask(graph, Environments.Linux) : null
  if (provision !== null) tasks.set(provision.id, provision)
  return [...tasks.values()]
}

/**
 * The tasks of a sibling environment, Windows or macOS: the typecheck, lint, test, build and e2e
 * of every library and tool among the Linux tasks, the smokes of a library whose e2e project
 * ships a consumer smoke, and every task they need first.
 *
 * @param graph - The graph the projects belong to
 * @param linux - What the Linux environment runs
 * @param environment - The sibling environment the tasks run on
 * @returns The tasks, without needs
 */
export function siblingTasks(graph: WorkspaceGraph, linux: readonly PlanTask[], environment: Environment): PlanTask[] {
  const tasks = createMap<string, PlanTask>()
  for (const item of linux) {
    if (SIBLING_TARGETS.has(item.target) && exercisedEnvironments(item.project).includes(environment))
      tasks.set(item.id, { ...item, environment })
  }
  for (const item of [...tasks.values()]) {
    if (item.target !== 'build') continue
    for (const smoke of afterBuild(graph, graph.projects.get(item.project) as ProjectRecord, environment, true)) tasks.set(smoke.id, smoke)
  }
  addPrerequisites(graph, tasks, environment)
  return [...tasks.values()]
}

/**
 * The tasks with their needs: a build after its chain's typecheck, what runs after a build
 * after it, a publish, a provision or a deploy after everything else of its chain, a publish after
 * the publishes of the packages it depends on, a deploy after the provision, a size after the
 * deploy of the statistics service it reports to, and a task after
 * every task it needs first (what its `dependsOn` names, another project's task included),
 * whenever the task needed is in the same environment.
 *
 * @param graph - The graph the projects belong to
 * @param tasks - The tasks of every environment
 * @returns The same tasks with their needs filled in
 */
export function withNeeds(graph: WorkspaceGraph, tasks: readonly PlanTask[]): PlanTask[] {
  const present = createSet(tasks.map((item) => `${item.environment} ${item.id}`))
  const has = (environment: Environment, id: string): boolean => present.has(`${environment} ${id}`)
  return tasks.map((item) => {
    const needs = createSet<string>()
    const own = (target: string): string => `${item.project}:${target}`
    if (item.target === 'build' && has(item.environment, own('typecheck'))) needs.add(own('typecheck'))
    if (AFTER_BUILD.has(item.target) && has(item.environment, own('build'))) needs.add(own('build'))
    const measuredAfter = has(item.environment, own('publish')) ? own('publish') : own('build')
    if (item.target === PipelineTarget.Size && has(item.environment, measuredAfter)) needs.add(measuredAfter)
    if (item.target === PipelineTarget.Size) {
      // why: a report of a format the deployed statistics does not know yet is refused, so a size waits for a deploy of statistics in the same run
      for (const other of tasks) {
        if (
          other.environment === item.environment &&
          other.target === PipelineTarget.Deploy &&
          deploysStatistics(graph.projects.get(other.project))
        )
          needs.add(other.id)
      }
    }
    if (CHAIN_LAST.has(item.target)) {
      for (const other of tasks) {
        if (other.environment === item.environment && other.project === item.project && !LAST_OF_ALL.has(other.target)) needs.add(other.id)
      }
    }
    if (item.target === 'publish') {
      const project = graph.projects.get(item.project) as ProjectRecord
      for (const upstream of upstreamPackages(graph, project)) {
        if (upstream.name !== project.name && has(item.environment, `${upstream.name}:publish`)) needs.add(`${upstream.name}:publish`)
      }
    }
    if (item.target === PipelineTarget.Deploy) {
      for (const other of tasks) {
        if (other.environment === item.environment && other.target === PipelineTarget.Provision) needs.add(other.id)
      }
    }
    for (const id of prerequisiteIds(graph, item)) {
      if (has(item.environment, id)) needs.add(id)
    }
    return { ...item, needs: [...needs].sort(compareText) }
  })
}

/**
 * The tasks grouped into chains, each chain's tasks in an order that places every need before
 * the task needing it.
 *
 * @param tasks - The tasks with their needs
 * @returns One chain per project and environment, by environment then project, unranked
 */
export function buildChains(tasks: readonly PlanTask[]): Chain[] {
  const groups = createMap<string, PlanTask[]>()
  for (const item of tasks) {
    const key = `${item.environment} ${item.project}`
    groups.set(key, [...(groups.get(key) ?? []), item])
  }
  return [...groups.values()]
    .map((members) => {
      const ordered: PlanTask[] = []
      const placed = createSet<string>()
      const remaining = [...members].sort(
        (left, right) => targetRank(left.target) - targetRank(right.target) || compareText(left.id, right.id)
      )
      while (remaining.length > 0) {
        const index = remaining.findIndex((item) =>
          item.needs.every((need) => placed.has(need) || !members.some((member) => member.id === need))
        )
        const [next] = remaining.splice(index === -1 ? 0 : index, 1)
        ordered.push(next as PlanTask)
        placed.add((next as PlanTask).id)
      }
      const [first] = ordered
      return { project: (first as PlanTask).project, environment: (first as PlanTask).environment, order: 0, tasks: ordered }
    })
    .sort((left, right) => compareText(left.environment, right.environment) || compareText(left.project, right.project))
}
