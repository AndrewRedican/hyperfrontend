import type { NewRelease, Release } from '@hyperfrontend/forge'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { describe, expect, it } from '@hyperfrontend/testing'
import { cutReleases } from './cut'
import { versionTagOf } from './notes'

/**
 * Version tags.
 *
 * @param tags - Each as Git lists it
 * @returns Each read as a project's version
 */
function tagsOf(...tags: string[]): NonNullable<ReturnType<typeof versionTagOf>>[] {
  return tags.flatMap((tag) => {
    const parsed = versionTagOf(tag)
    return parsed === null ? [] : [parsed]
  })
}

describe('cutReleases', () => {
  it('creates the page of each tag that has none, skips those that have one, and goes on past a failure', async () => {
    const created: NewRelease[] = []
    const lines: string[] = []
    const count = await cutReleases({
      tags: tagsOf('lib-a@1.0.0', 'lib-b@1.0.0', 'lib-c@1.0.0', 'lib-d@1.0.0'),
      releases: {
        find: async (tag): Promise<Release | null> => {
          if (tag === 'lib-c@1.0.0') throw createError('GET answered 500')
          if (tag === 'lib-d@1.0.0') throw 'offline'
          return tag === 'lib-b@1.0.0' ? { tag, url: 'page' } : null
        },
        create: async (release) => (created.push(release), { tag: release.tag, url: 'page' }),
      },
      pageOf: (tag) => ({ tag: tag.tag, title: tag.project, notes: '', prerelease: false }),
      say: (line) => lines.push(line),
    })
    expect({ count, created: created.map((release) => release.tag), lines }).toEqual({
      count: { created: 1, failed: 2 },
      created: ['lib-a@1.0.0'],
      lines: [
        'Creating release for lib-a@1.0.0',
        'Created release for lib-a@1.0.0',
        'Release for lib-b@1.0.0 already exists, skipping',
        'Failed to create release for lib-c@1.0.0: GET answered 500',
        'Failed to create release for lib-d@1.0.0: offline',
      ],
    })
  })
})
