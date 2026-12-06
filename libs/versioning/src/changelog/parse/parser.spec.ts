import { describe, expect, it } from '@hyperfrontend/testing'
import { parseChangelog } from './parser'

describe('parseChangelog', () => {
  describe('basic parsing', () => {
    it('parses an empty changelog', () => {
      const changelog = parseChangelog('')
      expect(changelog).toMatchObject({ header: { title: '# Changelog' }, entries: [] })
    })

    it('parses a minimal changelog', () => {
      const content = `# Changelog

## [1.0.0] - 2024-01-01

### Added

- Initial release
`

      const changelog = parseChangelog(content)

      expect(changelog).toMatchObject({
        header: { title: '# Changelog' },
        entries: [{ version: '1.0.0', date: '2024-01-01', sections: [{ type: 'features', items: [{ description: 'Initial release' }] }] }],
      })
    })
  })

  describe('header parsing', () => {
    it('parses header description', () => {
      const content = `# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [1.0.0]
`

      const changelog = parseChangelog(content)

      expect(changelog.header.description).toEqual(expect.arrayContaining([expect.stringContaining('notable changes')]))
    })

    it('extracts links from header', () => {
      const content = `# Changelog

Based on [Keep a Changelog](https://keepachangelog.com).

## [1.0.0]
`

      const changelog = parseChangelog(content)

      expect(changelog.header.links).toEqual([{ label: 'Keep a Changelog', url: 'https://keepachangelog.com' }])
    })
  })

  describe('version parsing', () => {
    it('parses version without brackets', () => {
      const changelog = parseChangelog('## 1.0.0 - 2024-01-01\n-test')
      expect(changelog.entries[0]?.version).toBe('1.0.0')
    })

    it('parses version with v prefix', () => {
      const changelog = parseChangelog('## v1.0.0 - 2024-01-01\n-test')
      expect(changelog.entries[0]?.version).toBe('1.0.0')
    })

    it('parses unreleased section', () => {
      const changelog = parseChangelog('## [Unreleased]\n- Upcoming feature')
      expect(changelog.entries[0]).toEqual(expect.objectContaining({ version: 'Unreleased', unreleased: true, date: null }))
    })

    it('parses prerelease versions', () => {
      const changelog = parseChangelog('## [1.0.0-alpha.1] - 2024-01-01\n- test')
      expect(changelog.entries[0]?.version).toBe('1.0.0-alpha.1')
    })

    it('parses multiple versions', () => {
      const content = `# Changelog

## [2.0.0] - 2024-02-01

### Added
- Feature 2

## [1.0.0] - 2024-01-01

### Added
- Feature 1
`

      const changelog = parseChangelog(content)

      expect(changelog.entries.map((entry) => entry.version)).toEqual(['2.0.0', '1.0.0'])
    })
  })

  describe('section parsing', () => {
    it('parses all standard section types', () => {
      const content = `## [1.0.0]

### Breaking Changes
- Breaking 1

### Features
- Feature 1

### Bug Fixes
- Fix 1

### Performance
- Perf 1

### Documentation
- Doc 1
`

      const changelog = parseChangelog(content)

      expect(changelog.entries[0]?.sections.map((section) => section.type)).toEqual([
        'breaking',
        'features',
        'fixes',
        'performance',
        'documentation',
      ])
    })

    it('normalizes section headings', () => {
      const content = `## [1.0.0]

### Added
- Feature (should be 'features')

### Fixed
- Fix (should be 'fixes')
`

      const changelog = parseChangelog(content)

      expect(changelog.entries[0]?.sections.map((section) => section.type)).toEqual(['features', 'fixes'])
    })
  })

  describe('item parsing', () => {
    it('parses simple items', () => {
      const content = `## [1.0.0]

### Added
- First item
- Second item
- Third item
`

      const changelog = parseChangelog(content)

      expect(changelog.entries[0]?.sections[0]?.items.map((item) => item.description)).toEqual(['First item', 'Second item', 'Third item'])
    })

    it('detects breaking change items', () => {
      const content = `## [1.0.0]

### Changed
- BREAKING: Changed API
- Normal change
`

      const changelog = parseChangelog(content)

      expect(changelog.entries[0]?.sections[0]?.items).toMatchObject([{ breaking: true }, { breaking: false }])
    })

    it('reads the serialized breaking marker back off an item', () => {
      const content = `## [1.0.0]

### Breaking Changes
- **BREAKING** Changed API
`

      const changelog = parseChangelog(content)

      expect(changelog.entries[0]?.sections[0]?.items[0]).toEqual(
        expect.objectContaining({ description: 'Changed API', scope: undefined, breaking: true })
      )
    })

    it('detects breaking change with ! prefix', () => {
      const content = `## [1.0.0]

### Changed
- ! This is a breaking change
`

      const changelog = parseChangelog(content)
      const items = changelog.entries[0]?.sections[0]?.items

      expect(items?.[0]?.breaking).toBe(true)
    })

    it('detects breaking change with [breaking] tag', () => {
      const content = `## [1.0.0]

### Changed
- [breaking] Changed configuration format
`

      const changelog = parseChangelog(content)
      const items = changelog.entries[0]?.sections[0]?.items

      expect(items?.[0]?.breaking).toBe(true)
    })

    it('detects breaking change with "breaking change" text', () => {
      const content = `## [1.0.0]

### Changed
- This is a breaking change that affects users
`

      const changelog = parseChangelog(content)
      const items = changelog.entries[0]?.sections[0]?.items

      expect(items?.[0]?.breaking).toBe(true)
    })

    it('parses scope from items', () => {
      const content = `## [1.0.0]

### Added
- **api:** New endpoint
- **cli:** New command
`

      const changelog = parseChangelog(content)

      expect(changelog.entries[0]?.sections[0]?.items.map((item) => item.scope)).toEqual(['api', 'cli'])
    })

    it('creates other section for items without heading', () => {
      const content = `## [1.0.0]

- Item without section heading
- Another item
`

      const changelog = parseChangelog(content)

      expect(changelog.entries[0]).toMatchObject({
        sections: [
          { type: 'other', heading: 'Changes', items: [{ description: 'Item without section heading' }, { description: 'Another item' }] },
        ],
      })
    })
  })

  describe('format detection', () => {
    it('detects Keep a Changelog format', () => {
      const content = `# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [1.0.0]
`

      const changelog = parseChangelog(content)
      expect(changelog.metadata.format).toBe('keep-a-changelog')
    })

    it('detects conventional format', () => {
      const content = `# Changelog

## [1.0.0]

### Features
- Feature one

### Bug Fixes
- Fix one
`

      const changelog = parseChangelog(content)
      expect(changelog.metadata.format).toBe('conventional')
    })

    it('detects conventional format from a Security section alone', () => {
      const content = `# Changelog

## 1.0.1 - 2026-11-21

### Security

- bump a vulnerable dependency
`

      expect(parseChangelog(content).metadata.format).toBe('conventional')
    })

    it('reads a Security heading as the security section', () => {
      const content = `# Changelog

## 1.0.1 - 2026-11-21

### Security

- bump a vulnerable dependency
`

      expect(parseChangelog(content).entries[0]?.sections).toEqual([
        expect.objectContaining({
          type: 'security',
          heading: 'Security',
          items: [expect.objectContaining({ description: 'bump a vulnerable dependency' })],
        }),
      ])
    })
  })

  describe('source tracking', () => {
    it('includes source path if provided', () => {
      const changelog = parseChangelog('# Changelog', 'CHANGELOG.md')
      expect(changelog.source).toBe('CHANGELOG.md')
    })
  })

  describe('repository URL extraction', () => {
    it('extracts repository URL from GitHub links', () => {
      const content = `# Changelog

See [releases](https://github.com/owner/repo/releases).

## [1.0.0]
`

      const changelog = parseChangelog(content)
      expect(changelog.metadata.repositoryUrl).toBe('https://github.com/owner/repo')
    })

    it.each([
      ['https://gitlab.com/group/subgroup/project/-/releases', 'https://gitlab.com/group/subgroup/project'],
      ['https://bitbucket.org/owner/repo/commits/abc1234', 'https://bitbucket.org/owner/repo'],
      ['https://dev.azure.com/org/project/_git/repo/commit/abc1234', 'https://dev.azure.com/org/project/_git/repo'],
      ['https://codeberg.org/owner/repo/releases', 'https://codeberg.org/owner/repo'],
      ['https://github.mycompany.com/team/project/releases', 'https://github.mycompany.com/team/project'],
    ])('extracts the repository URL from a link to %s', (link, repositoryUrl) => {
      expect(parseChangelog(`# Changelog\n\nSee [releases](${link}).\n\n## [1.0.0]\n`).metadata.repositoryUrl).toBe(repositoryUrl)
    })

    it.each([
      'https://keepachangelog.com/en/1.1.0/',
      'https://example.com/github.com/owner/repo',
      'https://example.com/?next=https://github.com/owner/repo',
      'https://github.com/owner',
      'not a link',
    ])('extracts no repository URL from a link to %s', (link) => {
      expect(parseChangelog(`# Changelog\n\nSee [this](${link}).\n\n## [1.0.0]\n`).metadata.repositoryUrl).toBeUndefined()
    })

    it('takes the repository from the first link that names one', () => {
      const content = `# Changelog

Follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). See [releases](https://gitlab.com/group/project/-/releases) and [the mirror](https://github.com/owner/repo).

## [1.0.0]
`

      expect(parseChangelog(content).metadata.repositoryUrl).toBe('https://gitlab.com/group/project')
    })

    it("links an item's commit and references in the shape of the repository's platform", () => {
      const content = `# Changelog

See [releases](https://gitlab.com/group/project/-/releases).

## [1.0.0]

### Features

- add the thing (abc1234), closes #42, PR #123
`

      const item = parseChangelog(content).entries[0]?.sections[0]?.items[0]
      expect({ commits: item?.commits.map((ref) => ref.url), references: item?.references.map((ref) => ref.url) }).toEqual({
        commits: ['https://gitlab.com/group/project/-/commit/abc1234'],
        references: ['https://gitlab.com/group/project/-/issues/42', 'https://gitlab.com/group/project/-/merge_requests/123'],
      })
    })
  })

  describe('real-world changelogs', () => {
    it('parses a full changelog', () => {
      const content = `# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- New feature in development

## [1.1.0] - 2024-02-01

### Added
- **api:** New REST endpoints
- **cli:** Interactive mode

### Fixed
- Memory leak in connection pool
- Incorrect error message

### Changed
- Updated dependencies

## [1.0.0] - 2024-01-01

### Added
- Initial release
- Basic functionality
`

      const changelog = parseChangelog(content)

      expect(changelog).toMatchObject({
        header: {
          title: expect.stringContaining('Changelog'),
          description: expect.arrayContaining([expect.any(String)]),
          links: expect.arrayContaining([expect.any(Object)]),
        },
        entries: [
          { unreleased: true, sections: [{ type: 'features' }] },
          { version: '1.1.0', date: '2024-02-01', sections: [{ type: 'features' }, { type: 'fixes' }, { type: 'other' }] },
          { version: '1.0.0', date: '2024-01-01' },
        ],
        metadata: { format: 'keep-a-changelog' },
      })
    })
  })

  describe('header parsing edge cases', () => {
    it('trims trailing empty lines from description', () => {
      const content = `# My Changelog

This is a description.

Another paragraph.



## [1.0.0]
`

      const changelog = parseChangelog(content)
      expect(changelog.header.description[changelog.header.description.length - 1]).not.toBe('')
    })

    it('handles changelog without h1 title', () => {
      const content = `## [1.0.0]

### Features
- Feature
`

      const changelog = parseChangelog(content)
      expect(changelog.header.title).toBe('# Changelog')
    })
  })

  describe('orphan list items', () => {
    it('creates other section for items without heading', () => {
      const content = `# Changelog

## [1.0.0]

- Item without a section heading
- Another orphan item
`

      const changelog = parseChangelog(content)
      expect(changelog.entries[0]).toMatchObject({
        sections: [{ type: 'other', items: [{ description: 'Item without a section heading' }, { description: 'Another orphan item' }] }],
      })
    })
  })

  describe('breaking change detection', () => {
    it('detects breaking change via [breaking] marker', () => {
      const content = `# Changelog

## [1.0.0]

### Features
- [breaking] This is a breaking change
`

      const changelog = parseChangelog(content)
      expect(changelog.entries[0]?.sections[0]?.items[0]?.breaking).toBe(true)
    })

    it('detects breaking change via breaking: prefix', () => {
      const content = `# Changelog

## [1.0.0]

### Features
- breaking: Removed deprecated API
`

      const changelog = parseChangelog(content)
      expect(changelog.entries[0]?.sections[0]?.items[0]?.breaking).toBe(true)
    })

    it('detects breaking change via ! prefix', () => {
      const content = `# Changelog

## [1.0.0]

### Features
- !Important breaking API change
`

      const changelog = parseChangelog(content)
      expect(changelog.entries[0]?.sections[0]?.items[0]?.breaking).toBe(true)
    })

    it('detects breaking change via "breaking change" text', () => {
      const content = `# Changelog

## [1.0.0]

### Features
- This is a breaking change to the API
`

      const changelog = parseChangelog(content)
      expect(changelog.entries[0]?.sections[0]?.items[0]?.breaking).toBe(true)
    })

    it('does not mark non-breaking items', () => {
      const content = `# Changelog

## [1.0.0]

### Features
- Regular feature addition
`

      const changelog = parseChangelog(content)
      expect(changelog.entries[0]?.sections[0]?.items[0]?.breaking).toBe(false)
    })
  })

  describe('entry parsing edge cases', () => {
    it('handles consecutive entries without content', () => {
      const content = `# Changelog

## [1.0.0]

## [0.9.0]
`

      const changelog = parseChangelog(content)
      expect(changelog.entries).toEqual([
        expect.objectContaining({ version: '1.0.0', sections: [] }),
        expect.objectContaining({ version: '0.9.0' }),
      ])
    })

    it('handles entry with only blank lines', () => {
      const content = `# Changelog

## [1.0.0]



### Features
- Feature
`

      const changelog = parseChangelog(content)
      expect(changelog.entries[0]?.sections).toHaveLength(1)
    })

    it('parses entry with text but no sections', () => {
      const content = `# Changelog

## [1.0.0]

Some text without a proper section heading.
More text here.

## [0.9.0]

### Added
- Feature
`

      const changelog = parseChangelog(content)
      expect(changelog.entries).toHaveLength(2)
    })
  })

  describe('format detection edge cases', () => {
    it('detects unknown format when no patterns match', () => {
      const content = `# Notes

Some random text

## Version 1
`

      const changelog = parseChangelog(content)
      expect(changelog.metadata.format).toBe('unknown')
    })

    it('detects custom format with structured sections', () => {
      const content = `# My Project

## [1.0.0]

### Custom Section
- Item one
- Item two
`

      const changelog = parseChangelog(content)
      expect(changelog.metadata.format).toBe('custom')
    })

    it('detects keepachangelog from lowercase', () => {
      const content = `# Changelog

Based on keepachangelog format.

## [1.0.0]
`

      const changelog = parseChangelog(content)
      expect(changelog.metadata.format).toBe('keep-a-changelog')
    })
  })

  describe('link parsing edge cases', () => {
    it('handles orphan link-text without URL', () => {
      const content = `# Changelog

Some text with [label only] no URL.

## [1.0.0]
`

      const changelog = parseChangelog(content)
      expect(changelog.header.description.length).toBeGreaterThan(0)
    })
  })
})
