/**
 * Cutting the release pages of a main run: each recent version tag that has no page gets one, a
 * failure costing that tag alone, so a page an earlier run failed to cut is cut by the next.
 *
 * @module release/cut
 */

import type { NewRelease, Releases } from '@hyperfrontend/forge'
import type { VersionTag } from './notes'

/** What cutting the pages needs. */
export interface CutOptions {
  /** The recent version tags. */
  readonly tags: readonly VersionTag[]
  /** The host's releases. */
  readonly releases: Pick<Releases, 'find' | 'create'>
  /** The page of a tag. */
  readonly pageOf: (tag: VersionTag) => NewRelease
  /** Where each line goes. */
  readonly say: (line: string) => void
}

/** How many pages were cut and how many failed. */
export interface CutCount {
  /** The pages created. */
  readonly created: number
  /** The tags whose page could not be looked up or created. */
  readonly failed: number
}

/**
 * Creates the page of every tag that has none.
 *
 * @param options - The tags, the host's releases, how a page is made and where lines go
 * @returns How many were created and how many failed
 */
export async function cutReleases(options: CutOptions): Promise<CutCount> {
  let created = 0
  let failed = 0
  for (const tag of options.tags) {
    try {
      if ((await options.releases.find(tag.tag)) !== null) {
        options.say(`Release for ${tag.tag} already exists, skipping`)
        continue
      }
      options.say(`Creating release for ${tag.tag}`)
      await options.releases.create(options.pageOf(tag))
      options.say(`Created release for ${tag.tag}`)
      created += 1
    } catch (error) {
      options.say(`Failed to create release for ${tag.tag}: ${error instanceof Error ? error.message : String(error)}`)
      failed += 1
    }
  }
  return { created, failed }
}
