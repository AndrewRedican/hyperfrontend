/**
 * The native builds a main run starts: for each tag the run created of a project whose binaries
 * are built apart, one run of that project's build, which attaches the binaries to the tag's page.
 *
 * @module release/native
 */

import type { StartRunRequest } from '@hyperfrontend/forge'
import { entries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** The runs to start, and what to say of each project that builds binaries. */
export interface NativeDispatch {
  /** The runs to start, one per tag. */
  readonly runs: readonly StartRunRequest[]
  /** What the job says of each project. */
  readonly lines: readonly string[]
}

/**
 * The native builds of the tags a run created.
 *
 * @param created - The tags this run created
 * @param builds - The pipeline that builds each project's binaries, by project
 * @param branch - The branch the builds run on
 * @returns The runs to start and what to say
 */
export function nativeDispatches(created: readonly string[], builds: Readonly<Record<string, string>>, branch: string): NativeDispatch {
  const runs: StartRunRequest[] = []
  const lines: string[] = []
  for (const [project, pipeline] of entries(builds)) {
    const tags = created.filter((tag) => tag.startsWith(`${project}@`))
    if (tags.length === 0) lines.push(`This run created no ${project}@* tag, so nothing is dispatched`)
    for (const tag of tags) {
      lines.push(`Dispatching ${pipeline} for tag ${tag}`)
      runs.push({ pipeline, branch, inputs: { 'release-tag': tag } })
    }
  }
  return { runs, lines }
}
