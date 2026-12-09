import type { RunResults } from '../../pipeline/model'
import { addressesOf } from '@hyperfrontend/forge/hosts'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { describe, expect, it } from '@hyperfrontend/testing'
import { releaseOf, versionTagOf } from '../../release/notes'
import { publishedProjects, tagsToCreate } from '../../release/tags'
import { HOST_LAYOUT } from '../layout'
import { FORGE_CHANGELOG, FORGE_RELEASE, PUBLISHED, PUSHED } from './__test-utils__/recorded-release'

/** The recorded run's Linux results, as far as tagging reads them: its publish tasks, every one a success. */
const RESULTS: RunResults = {
  environment: 'linux',
  base: 'all',
  head: null,
  mode: 'affected',
  startedAt: 0,
  endedAt: 1,
  durationMs: 1,
  complete: true,
  tasks: PUBLISHED.map((project) => ({
    id: `${project.name}:publish`,
    project: project.name,
    target: 'publish',
    environment: 'linux',
    reasons: [],
    outcome: 'success',
    exitCode: 0,
    detail: null,
    startedAt: 0,
    endedAt: 1,
    durationMs: 1,
    log: null,
  })),
}

/** The tags the repository held before the run: every published version but the one the run pushed. */
const HELD = createSet(PUBLISHED.map((project) => `${project.name}@${project.version}`).filter((tag) => !PUSHED.includes(tag)))

describe('a recorded main run', () => {
  it('pushes the same tags the run pushed', () => {
    const versions = createMap(PUBLISHED.map((project) => [project.root, project.version] as const))
    const tagging = tagsToCreate({
      published: publishedProjects([RESULTS]),
      projects: PUBLISHED,
      versionOf: (root) => versions.get(root) ?? null,
      exists: (tag) => HELD.has(tag),
    })
    expect(tagging.created).toEqual(PUSHED)
  })

  it('cuts the same release page the run cut', () => {
    const tag = versionTagOf('lib-forge@0.2.0')
    const page =
      tag === null
        ? null
        : releaseOf(tag, {
            changelogPath: 'libs/forge/CHANGELOG.md',
            changelog: FORGE_CHANGELOG,
            packagePage: 'https://www.npmjs.com/package/@hyperfrontend/forge',
            changelogPage: addressesOf(HOST_LAYOUT.repository).file({
              revision: { kind: 'branch', name: 'main' },
              path: 'libs/forge/CHANGELOG.md',
            }),
          })
    expect(page).toEqual({ tag: 'lib-forge@0.2.0', title: FORGE_RELEASE.title, notes: FORGE_RELEASE.notes, prerelease: false })
  })
})
