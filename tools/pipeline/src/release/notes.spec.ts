import { describe, expect, it } from '@hyperfrontend/testing'
import { changelogEntry, compareVersions, recentTags, releaseOf, versionTagOf } from './notes'

/** A changelog of three versions, the newest first. */
const CHANGELOG = [
  '# Changelog',
  '',
  '## [1.1.0](https://example.test/compare/a...b) - 2026-12-08',
  '',
  '### Features',
  '',
  '- a feature',
  '',
  '',
  '## 1.0.0 - 2026-12-01',
  '',
  '- the first',
  '',
].join('\n')

/** The links of a project the workspace has. */
const LINKS = {
  changelogPath: 'libs/a/CHANGELOG.md',
  changelog: CHANGELOG,
  packagePage: 'https://registry.example/a',
  changelogPage: 'https://host.example/a/CHANGELOG.md',
}

describe('versionTagOf', () => {
  it('reads a tag as a project and a version, at its last at sign', () => {
    expect(versionTagOf('@scope/lib-a@1.2.3-rc.1')).toEqual({
      tag: '@scope/lib-a@1.2.3-rc.1',
      project: '@scope/lib-a',
      version: '1.2.3-rc.1',
    })
  })

  it('reads nothing of a tag of another shape', () => {
    expect(versionTagOf('v1.2.3')).toBeNull()
  })
})

describe('compareVersions', () => {
  it.each([
    ['1.2.3', '1.10.0', -1],
    ['2.0.0', '1.9.9', 1],
    ['1.0.0', '1.0.0', 0],
    ['1.0.0', '1.0.0-rc.1', -1],
    ['1.0.0-rc.1', '1.0.0', 1],
    ['1.0.0-rc.1', '1.0.0-rc.2', -1],
    ['1.0.0-rc.2', '1.0.0-rc.1', 1],
  ])('orders %s and %s as a version sort does', (left, right, sign) => {
    const order = compareVersions(left, right)
    expect(order < 0 ? -1 : order > 0 ? 1 : 0).toBe(sign)
  })
})

describe('recentTags', () => {
  it("keeps each project's newest tags in version order, the projects in name order, and nothing that is no version tag", () => {
    const tags = ['lib-b@1.0.0', 'lib-a@1.10.0', 'lib-a@1.2.0', 'lib-a@1.9.0', 'plugin-c@0.1.0', 'v1.0.0', 'other@1.0.0', 'lib-a@x']
    expect(recentTags(tags, 2).map((tag) => tag.tag)).toEqual(['lib-a@1.9.0', 'lib-a@1.10.0', 'lib-b@1.0.0', 'plugin-c@0.1.0'])
  })
})

describe('changelogEntry', () => {
  it('cuts the newest section up to the next heading, its trailing blank lines left out', () => {
    expect(changelogEntry(CHANGELOG, '1.1.0')).toBe(
      '## [1.1.0](https://example.test/compare/a...b) - 2026-12-08\n\n### Features\n\n- a feature'
    )
  })

  it('cuts the last section to the end of the file', () => {
    expect(changelogEntry(CHANGELOG, '1.0.0')).toBe('## 1.0.0 - 2026-12-01\n\n- the first')
  })

  it('answers null for a version the changelog has no section for', () => {
    expect(changelogEntry(CHANGELOG, '2.0.0')).toBeNull()
  })
})

describe('releaseOf', () => {
  it('titles the page by project and version, its notes the section and both links', () => {
    expect(releaseOf({ tag: 'lib-a@1.0.0', project: 'lib-a', version: '1.0.0' }, LINKS)).toEqual({
      tag: 'lib-a@1.0.0',
      title: 'lib-a v1.0.0',
      notes:
        '## 1.0.0 - 2026-12-01\n\n- the first\n\n---\n📦 [View on npm](https://registry.example/a)\n📄 [Full Changelog](https://host.example/a/CHANGELOG.md)',
      prerelease: false,
    })
  })

  it('says what was released where the changelog has no section, and marks a prerelease', () => {
    expect(
      releaseOf({ tag: 'lib-a@2.0.0-rc.1', project: 'lib-a', version: '2.0.0-rc.1' }, { ...LINKS, changelog: null, packagePage: null })
    ).toEqual({
      tag: 'lib-a@2.0.0-rc.1',
      title: 'lib-a v2.0.0-rc.1',
      notes: 'Release of lib-a version 2.0.0-rc.1\n\n---\n📄 [Full Changelog](https://host.example/a/CHANGELOG.md)',
      prerelease: true,
    })
  })

  it('says only what was released for a project the workspace no longer has', () => {
    expect(releaseOf({ tag: 'lib-z@1.0.0', project: 'lib-z', version: '1.0.0' }, { ...LINKS, changelogPath: null }).notes).toBe(
      'Release of lib-z version 1.0.0'
    )
  })

  it('says only what was released where there is nothing to link', () => {
    expect(
      releaseOf({ tag: 'lib-a@1.0.0', project: 'lib-a', version: '1.0.0' }, { ...LINKS, packagePage: null, changelogPage: null }).notes
    ).toBe('Release of lib-a version 1.0.0')
  })
})
