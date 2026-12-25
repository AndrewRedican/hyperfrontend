/**
 * The workspace graph, built once per process for a root: the projects and their files, the
 * imports of every code file, the project edges they draw as Nx draws them, the qualified edge
 * records behind them, the npm packages each project uses, the path aliases and the installed
 * versions.
 *
 * @module graph/build
 */

import type { ImportTable } from './imports'
import type { Edge, EdgeGroup, EntryNode, GraphNode, NpmUse, ProjectEdge, ProjectRecord, Resolution, ToolNode } from './model'
import type { Resolver } from './resolve'
import { join, posix } from 'node:path'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { compileGlob } from '@hyperfrontend/linter/helpers'
import { declaredEdges } from './declared-edges'
import { entriesOfProject } from './entries'
import { fileEdge, unresolvedEdge } from './file-edges'
import { importsOfFiles, isCodeFile } from './imports'
import { readJson } from './json'
import { installedPackages } from './lockfile'
import { nodeId } from './model'
import { sortEdges } from './order'
import { packagesOf, projectOfFile, resolveSpecifier } from './resolve'
import { roleOf } from './roles'
import { discoverProjects, listFiles, readAliases } from './workspace'

/** A workspace's graph. */
export interface WorkspaceGraph extends Resolver {
  /** The workspace root, absolute. */
  readonly root: string
  /** The edges by source project, then by target project and type, as Nx draws them. */
  readonly edges: ReadonlyMap<string, readonly ProjectEdge[]>
  /** The npm packages each project's files import. */
  readonly npmUses: ReadonlyMap<string, readonly NpmUse[]>
  /** The installed version of each top-level package. */
  readonly versions: ReadonlyMap<string, string>
  /** Each `name@version` installed below another package. */
  readonly nested: ReadonlySet<string>
  /** The imports of each code file, null for a file the parser could not read. */
  readonly imports: ImportTable
  /** Every node, by id. */
  readonly nodes: ReadonlyMap<string, GraphNode>
  /** Every qualified edge, in canonical order. */
  readonly records: readonly Edge[]
  /** The qualified edges between a project and each node outside it, grouped by kind and role, by source project. */
  readonly groups: ReadonlyMap<string, readonly EdgeGroup[]>
  /** The project owning a file. */
  readonly projectOf: (file: string) => ProjectRecord | null
  /** What a specifier names, seen from a file. */
  readonly resolve: (from: string, specifier: string) => Resolution
}

/** The object form of a root manifest's workspaces. */
interface WorkspaceGlobs {
  /** The globs. */
  readonly packages?: readonly string[]
}

/** The root manifest, as far as the workspaces are read. */
interface RootManifest {
  /** The package-manager workspaces: globs, or an object holding them. */
  readonly workspaces?: readonly string[] | WorkspaceGlobs
}

/** What a build may be given instead of reading it. */
export interface BuildOptions {
  /** The workspace's files, in place of asking git. */
  readonly files?: readonly string[]
  /** The imports of the code files, in place of reading them through the import cache. */
  readonly imports?: ImportTable
}

/** The graphs built so far, by root. */
const graphs = /*#__PURE__*/ createMap<string, WorkspaceGraph>()

/**
 * The graph of a workspace, built on first request.
 *
 * @param root - The workspace root, absolute
 * @returns The graph, the same object on every later request
 *
 * @example Asking the graph what a file imports and who owns it
 * ```typescript
 * import { workspaceGraph } from '@hyperfrontend/workspace/graph'
 *
 * const graph = workspaceGraph(root)
 * graph.projectOf('libs/features/src/index.ts')?.name // => 'lib-features'
 * graph.resolve('libs/features/src/index.ts', '@hyperfrontend/nexus')
 * // => { kind: 'project', project: <lib-nexus>, file: 'libs/nexus/src/index.ts', path: null }
 * graph.edges.get('lib-features') // => [{ source: 'lib-features', target: 'lib-nexus', type: 'static', files: [...] }]
 * workspaceGraph(root) === graph // => true, built once per root
 * ```
 */
export function workspaceGraph(root: string): WorkspaceGraph {
  let graph = graphs.get(root)
  if (graph === undefined) {
    graph = buildGraph(root)
    graphs.set(root, graph)
  }
  return graph
}

/**
 * The project a qualified edge's target belongs to, or the target itself for a node no project
 * holds.
 *
 * @param edge - The edge whose target is placed
 * @param nodes - Every node by id
 * @param projects - The projects by name
 * @returns `project:<name>` for a file, entry or project target; the target id otherwise
 */
function groupTarget(edge: Edge, nodes: ReadonlyMap<string, GraphNode>, projects: ReadonlyMap<string, ProjectRecord>): string {
  const node = nodes.get(edge.target)
  if (node?.kind === 'entry') return `project:${node.project}`
  if (node?.kind === 'file' || (node === undefined && edge.target.startsWith('file:'))) {
    const owner = projectOfFile(projects, edge.target.slice('file:'.length))
    return owner === null ? edge.target : `project:${owner.name}`
  }
  return edge.target
}

/**
 * The qualified edges grouped by source project, target, kind and role, edges within one project
 * left out.
 *
 * @param records - The qualified edges
 * @param nodes - Every node by id
 * @param projects - The projects by name
 * @returns The groups by source project, in the order the edges were found
 */
function groupEdges(
  records: readonly Edge[],
  nodes: ReadonlyMap<string, GraphNode>,
  projects: ReadonlyMap<string, ProjectRecord>
): Map<string, EdgeGroup[]> {
  const groups = createMap<string, EdgeGroup[]>()
  for (const edge of records) {
    const sourceNode = nodes.get(edge.source)
    const source = sourceNode?.kind === 'file' ? sourceNode.project : sourceNode?.kind === 'project' ? sourceNode.name : null
    if (source === null) continue
    const target = groupTarget(edge, nodes, projects)
    if (target === `project:${source}`) continue
    const own = groups.get(source) ?? []
    const group = own.find((candidate) => candidate.target === target && candidate.kind === edge.kind && candidate.role === edge.role)
    if (group === undefined) own.push({ source, target, kind: edge.kind, role: edge.role, files: [edge.evidence.file] })
    else if (!group.files.includes(edge.evidence.file)) (group.files as string[]).push(edge.evidence.file)
    groups.set(source, own)
  }
  return groups
}

/**
 * Whether a project is configured by a `project.json` of its own, as against being read from a
 * manifest alone.
 *
 * @param project - The project asked about
 * @returns True when its root holds a `project.json`
 */
function hasProjectFile(project: ProjectRecord): boolean {
  return project.files.includes(posix.join(project.root, 'project.json'))
}

/**
 * Builds the graph of a workspace.
 *
 * @param root - The workspace root, absolute
 * @param options - The files and imports to build from, where the caller has them
 * @returns The graph of projects, edges, npm uses, aliases and versions
 *
 * @example Building from a file list and imports the caller already holds
 * ```typescript
 * const files = listFiles(root)
 * const imports = importsOfFiles(root, files)
 * const graph = buildGraph(root, { files, imports })
 * graph.npmUses.get('lib-workspace') // => [{ name: '@hyperfrontend/linter', files: ['libs/workspace/src/...'] }, ...]
 * ```
 *
 * @example A fresh graph each call, unlike `workspaceGraph`
 * ```typescript
 * buildGraph(root) === buildGraph(root) // => false
 * ```
 */
export function buildGraph(root: string, options: BuildOptions = {}): WorkspaceGraph {
  const fileList = options.files ?? listFiles(root)
  const files = createSet(fileList)
  const projects = discoverProjects(root, fileList)
  const aliases = readAliases(root)
  const declared = readJson<RootManifest>(join(root, 'package.json'))?.workspaces ?? []
  const globs = isArray(declared) ? (declared as readonly string[]) : ((declared as WorkspaceGlobs).packages ?? [])
  const entries = createMap<string, EntryNode>()
  const byPackage = createMap<string, ProjectRecord>()
  const nodes = createMap<string, GraphNode>()
  for (const project of projects.values()) {
    nodes.set(`project:${project.name}`, { kind: 'project', name: project.name, root: project.root })
    for (const file of project.files)
      nodes.set(`file:${file}`, { kind: 'file', path: file, project: project.name, role: roleOf(file, project.root) })
    for (const entry of entriesOfProject(project, aliases, files)) {
      entries.set(entry.id, entry)
      nodes.set(nodeId(entry), entry)
    }
    const name = project.manifest?.name
    // why: a manifest that only links a bin into the root install, as the engine's bin folder's does, repeats the package's name without being the project that implements it; the configured project owns the name
    const holder = name === undefined ? undefined : byPackage.get(name)
    if (name !== undefined && (holder === undefined || (!hasProjectFile(holder) && hasProjectFile(project)))) byPackage.set(name, project)
  }
  const resolver: Resolver = { root, files, projects, aliases, packages: packagesOf(globs.map(compileGlob), projects), entries }
  const imports = options.imports ?? importsOfFiles(root, fileList)
  const installed = installedPackages(root)
  const edges = createMap<string, ProjectEdge[]>()
  const npmUses = createMap<string, NpmUse[]>()
  const records: Edge[] = []
  const tools = createMap<string, ToolNode>()
  const context = { root, projects, byPackage, versions: installed.hoisted, files, tools, entries }
  for (const project of projects.values()) {
    const own: ProjectEdge[] = []
    const uses = createMap<string, string[]>()
    for (const dependency of project.implicitDependencies)
      own.push({ source: project.name, target: dependency, type: 'implicit', files: [] })
    for (const file of project.files) {
      if (!isCodeFile(file)) continue
      const items = imports.get(file)
      if (items === null) {
        records.push(unresolvedEdge(project, file, null))
        continue
      }
      // why: the file list can name a tracked file the working tree has deleted, which has no imports to read.
      for (const item of items ?? []) {
        if (item.kind === 'unresolved') {
          records.push(unresolvedEdge(project, file, item))
          continue
        }
        const resolution = resolveSpecifier(resolver, file, item.specifier)
        const record = fileEdge(context, project, file, item, resolution)
        if (record !== null) {
          records.push(record)
          if (!nodes.has(record.target) && record.target.startsWith('external:') && resolution.kind === 'npm')
            nodes.set(record.target, { kind: 'external', name: resolution.name, version: installed.hoisted.get(resolution.name) ?? null })
        }
        if (resolution.kind === 'npm') {
          const list = uses.get(resolution.name) ?? []
          if (!list.includes(file)) list.push(file)
          uses.set(resolution.name, list)
          continue
        }
        // why: Nx keeps an edge into the workspace's own root project only when the root project draws it.
        if (resolution.kind !== 'project' || resolution.project === project || (resolution.project.root === '.' && project.root !== '.'))
          continue
        const type = item.dynamic ? 'dynamic' : 'static'
        const existing = own.find((edge) => edge.target === resolution.project.name && edge.type === type)
        if (existing === undefined) own.push({ source: project.name, target: resolution.project.name, type, files: [file] })
        else if (!existing.files.includes(file)) (existing.files as string[]).push(file)
      }
    }
    const configured = declaredEdges(context, project)
    records.push(...configured.edges)
    for (const node of configured.nodes) nodes.set(nodeId(node), node)
    edges.set(project.name, own)
    npmUses.set(
      project.name,
      [...uses].map(([name, list]) => ({ name, files: list }))
    )
  }
  return {
    ...resolver,
    edges,
    npmUses,
    versions: installed.hoisted,
    nested: installed.nested,
    imports,
    nodes,
    records: sortEdges(records),
    groups: groupEdges(records, nodes, projects),
    projectOf: (file) => projectOfFile(projects, file),
    resolve: (from, specifier) => resolveSpecifier(resolver, from, specifier),
  }
}
