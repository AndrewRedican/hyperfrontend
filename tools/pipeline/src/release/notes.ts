/**
 * The release pages a main run cuts: for each project, its newest few version tags, and for each
 * tag that has no page yet, the page's title and its notes, the version's section of the
 * project's changelog with a link to the package and to the whole changelog.
 *
 * @module release/notes
 */

import type { NewRelease } from '@hyperfrontend/forge'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { parseVersionFromHeading } from '@hyperfrontend/versioning/changelog/parse'

/** A version tag of a project: `<project>@<major>.<minor>.<patch>`, with whatever follows. */
const VERSION_TAG = /^(lib-|plugin-).+@[0-9]+\.[0-9]+\.[0-9]+/

/** A tag split into its project and its version. */
const TAG_PARTS = /^(.+)@(\d+\.\d+\.\d+.*)$/

/** The heading of a version's section in a changelog. */
const SECTION = '## '

/** A tag read as a project's version. */
export interface VersionTag {
  /** The tag. */
  readonly tag: string
  /** The project. */
  readonly project: string
  /** The version. */
  readonly version: string
}

/** What the notes of a project's release link to. */
export interface ReleaseLinks {
  /** The changelog's path, workspace-relative, or null for a project the workspace no longer has. */
  readonly changelogPath: string | null
  /** The changelog's text, or null where it is absent. */
  readonly changelog: string | null
  /** The package's page on the registry, or null where it cannot be told. */
  readonly packagePage: string | null
  /** The changelog's page on the repository's host, or null where it cannot be told. */
  readonly changelogPage: string | null
}

/**
 * A tag as a project's version.
 *
 * @param tag - The tag as Git lists it, `<project>@<version>`
 * @returns The project and version, or null for a tag of another shape
 */
export function versionTagOf(tag: string): VersionTag | null {
  const parts = TAG_PARTS.exec(tag)
  return parts === null ? null : { tag, project: parts[1] as string, version: parts[2] as string }
}

/**
 * Orders two versions as a version sort does: by major, minor and patch as numbers, a version with nothing after the patch first.
 *
 * @param left - One version
 * @param right - The other
 * @returns Negative when the left is older
 */
export function compareVersions(left: string, right: string): number {
  const split = (version: string): [number[], string] => {
    const [core = '', ...rest] = version.split('-')
    return [core.split('.').map(Number), rest.join('-')]
  }
  const [leftCore, leftRest] = split(left)
  const [rightCore, rightRest] = split(right)
  for (let index = 0; index < 3; index += 1) {
    const order = (leftCore[index] as number) - (rightCore[index] as number)
    if (order !== 0) return order
  }
  if (leftRest === rightRest) return 0
  if (leftRest === '') return -1
  if (rightRest === '') return 1
  return leftRest < rightRest ? -1 : 1
}

/**
 * The newest version tags of each project: a release is cut once, and only the newest few can be ones a run has tagged.
 *
 * @param tags - Every tag of the repository
 * @param lookback - How many of each project's newest tags are looked at
 * @returns The tags, each project's in version order, the projects in name order
 */
export function recentTags(tags: readonly string[], lookback: number): VersionTag[] {
  const byProject = createMap<string, VersionTag[]>()
  for (const tag of tags) {
    const parsed = VERSION_TAG.test(tag) ? versionTagOf(tag) : null
    if (parsed === null) continue
    const project = tag.slice(0, tag.indexOf('@'))
    byProject.set(project, [...(byProject.get(project) ?? []), parsed])
  }
  return [...byProject.keys()]
    .sort()
    .flatMap((project) =>
      (byProject.get(project) as VersionTag[]).sort((left, right) => compareVersions(left.version, right.version)).slice(-lookback)
    )
}

/**
 * A version's section of a changelog: its heading and every line up to the next version's heading, trailing blank lines left out.
 *
 * @param changelog - The changelog's text
 * @param version - The version whose heading opens the section, as versioning's parser reads a heading
 * @returns The section, or null where the changelog has none for the version
 */
export function changelogEntry(changelog: string, version: string): string | null {
  const entry: string[] = []
  for (const line of changelog.split(/\r?\n/)) {
    if (line.startsWith(SECTION)) {
      if (entry.length > 0) break
      if (parseVersionFromHeading(line.slice(SECTION.length)).version === version) entry.push(line)
    } else if (entry.length > 0) entry.push(line)
  }
  while (entry.length > 0 && (entry[entry.length - 1] as string).trim() === '') entry.pop()
  return entry.length === 0 ? null : entry.join('\n')
}

/**
 * The release page of a version tag.
 *
 * @param tag - The tag, read as a project's version
 * @param links - The project's changelog and the pages the notes link to
 * @returns The page to create
 */
export function releaseOf(tag: VersionTag, links: ReleaseLinks): NewRelease {
  const { project, version } = tag
  const plain = `Release of ${project} version ${version}`
  const entry = links.changelog === null ? null : changelogEntry(links.changelog, version)
  const footer = [
    ...(links.packagePage === null ? [] : [`📦 [View on npm](${links.packagePage})`]),
    ...(links.changelogPage === null ? [] : [`📄 [Full Changelog](${links.changelogPage})`]),
  ]
  const notes = links.changelogPath === null || footer.length === 0 ? plain : `${entry ?? plain}\n\n---\n${footer.join('\n')}`
  return { tag: tag.tag, title: `${project} v${version}`, notes, prerelease: version.includes('-') }
}
