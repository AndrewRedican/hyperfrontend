/**
 * The tags a main run pushes: one `<project>@<version>` for each project whose publish task
 * succeeded in the run, whether it published the version or found it on the registry already,
 * at the version its manifest holds. A tag that exists already is never moved.
 *
 * @module release/tags
 */

import type { RunResults } from '../pipeline/model'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { Outcome } from '../pipeline/model'

/** The target that publishes a project's version. */
const PUBLISH = 'publish'

/** A project as the graph names it. */
export interface TaggedProject {
  /** The project's name. */
  readonly name: string
  /** Its root, workspace-relative. */
  readonly root: string
}

/** What tagging needs of the workspace and its repository. */
export interface TagOptions {
  /** The projects whose publish task succeeded. */
  readonly published: readonly string[]
  /** Every project of the workspace. */
  readonly projects: readonly TaggedProject[]
  /** The version a project's manifest holds, or null where it holds none. */
  readonly versionOf: (root: string) => string | null
  /** Whether the repository holds a tag. */
  readonly exists: (tag: string) => boolean
}

/** The tags to create, and a line for each project that publishes. */
export interface Tagging {
  /** The tags to create, in the order of the projects' roots. */
  readonly created: readonly string[]
  /** What the job says of each. */
  readonly lines: readonly string[]
}

/**
 * The projects whose publish task succeeded, in the results of every leg handed.
 *
 * @param results - The legs' results
 * @returns The projects, each once
 */
export function publishedProjects(results: readonly RunResults[]): string[] {
  const published = results.flatMap((leg) =>
    leg.tasks.filter((task) => task.target === PUBLISH && task.outcome === Outcome.Success).map((task) => task.project)
  )
  return [...createSet(published)]
}

/**
 * The tags of the published versions that the repository lacks.
 *
 * @param options - The published projects, the workspace's projects, their versions and the tags held
 * @returns The tags to create, and what to say of each project
 */
export function tagsToCreate(options: TagOptions): Tagging {
  const created: string[] = []
  const lines: string[] = []
  const projects = options.projects
    .filter((project) => options.published.includes(project.name))
    .sort((left, right) => (left.root < right.root ? -1 : left.root > right.root ? 1 : 0))
  for (const project of projects) {
    const version = options.versionOf(project.root)
    if (version === null) {
      lines.push(`${project.name} has no version in its manifest, so it is not tagged`)
      continue
    }
    const tag = `${project.name}@${version}`
    if (options.exists(tag)) lines.push(`${tag} exists`)
    else {
      created.push(tag)
      lines.push(`Created ${tag}`)
    }
  }
  return { created, lines }
}
