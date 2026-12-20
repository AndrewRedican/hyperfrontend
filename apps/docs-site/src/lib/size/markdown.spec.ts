import type { SizeVersion } from './report'
import { describe, expect, it } from 'vitest'
import { DOCS } from './__test-utils__/docs'
import { REPORT } from './__test-utils__/report'
import { NO_DOCS } from './docs'
import { reportMarkdown } from './markdown'

/** Where the fixture's links lead. */
const ORIGINS = { site: 'https://site.example', report: 'https://stats.example/v1/sizes/@hyperfrontend/forge/0.7.0' }

/** The measured versions: the fixture's, one whose badge shows the tarball, and one with no figures. */
const VERSIONS: SizeVersion[] = [
  {
    version: '0.7.0',
    format: 2,
    state: 'verified',
    publishedAt: '2026-12-20T00:55:49.815Z',
    headline: { kind: 'min', bytes: 300, smallest: 100 },
    packed: 1000,
    unpacked: 6840,
    files: 13,
  },
  {
    version: '0.6.0',
    format: 1,
    state: 'verified',
    publishedAt: null,
    headline: { kind: 'packed', bytes: 900, smallest: null },
    packed: 900,
    unpacked: 6000,
    files: 12,
  },
  { version: '0.5.0', format: 1, state: 'verified', publishedAt: null, headline: null, packed: null, unpacked: null, files: null },
]

/** The fixture as Markdown, line by line. */
const LINES = reportMarkdown(REPORT, VERSIONS, DOCS, ORIGINS).split('\n')

describe('reportMarkdown', () => {
  it('opens with the package, the version, the day it was published and where the report is', () => {
    expect(LINES.slice(0, 3)).toEqual([
      '# Size of @hyperfrontend/forge 0.7.0',
      '',
      'Published 20 Dec 2026. Report: https://stats.example/v1/sizes/@hyperfrontend/forge/0.7.0',
    ])
  })

  it('names no day for a version the list does not date', () => {
    expect(reportMarkdown(REPORT, [], DOCS, ORIGINS).split('\n')[2]).toBe(
      'Report: https://stats.example/v1/sizes/@hyperfrontend/forge/0.7.0'
    )
  })

  it('states the publish size, then each kind of file', () => {
    expect(LINES).toEqual(
      expect.arrayContaining([
        '| 1.00 kB | 6.84 kB | 13 |',
        '| Package code | 6 | 5.12 kB | 2.56 kB | 1.28 kB |',
        '| Vendored | 2 | 1.20 kB | 600 B | 300 B |',
        '| Declarations | 2 | 100 B | 50 B | 25 B |',
        '| Other | 3 | 420 B | 360 B | 330 B |',
      ])
    )
  })

  it('lists the entry points that hold code, each linked where it has a page', () => {
    expect(LINES).toEqual(
      expect.arrayContaining([
        '| [`@hyperfrontend/forge/service`](https://site.example/docs/libraries/forge/service/) | 300 B | 150 B | 75 B | 40% | 4 |',
        '| `@hyperfrontend/forge` | 100 B | 50 B | 25 B | 0% | 2 |',
      ])
    )
  })

  it('leaves out an entry point that holds no code', () => {
    expect(LINES.filter((line) => line.includes('forge/types') || line.includes('forge/package.json'))).toEqual([])
  })

  it('says so where no entry point bundles to code', () => {
    expect(reportMarkdown({ ...REPORT, entries: [] }, VERSIONS, DOCS, ORIGINS)).toContain('No entry point of this version bundles to code.')
  })

  it('names what an entry point vendors and what it leaves external', () => {
    const at = LINES.indexOf('### `@hyperfrontend/forge/service`')
    expect(LINES.slice(at, at + 5)).toEqual([
      '### `@hyperfrontend/forge/service`',
      '',
      'Vendored: `@hyperfrontend/server` (30%), `rollup` (10%).',
      '',
      'External imports: `node:fs`.',
    ])
  })

  it('sets figures to the right and names to the left', () => {
    expect(LINES[LINES.indexOf('| Export | Kind | min | min + gzip | min + brotli |') + 1]).toBe('| --- | --- | ---: | ---: | ---: |')
  })

  it('lists every export alone, linked to its reference with its kind where it has one', () => {
    expect(LINES).toEqual(
      expect.arrayContaining([
        '| [`runForge`](https://site.example/docs/libraries/forge/service/#api-runForge) | function | 300 B | 150 B | 75 B |',
        '| `restore` | – | 60 B | 30 B | 15 B |',
        '| [`settings`](https://site.example/docs/libraries/forge/service/#api-settings) | const | 30 B | 15 B | 8 B |',
        '| [`forge`](https://site.example/docs/libraries/forge/#api-forge) | namespace | 80 B | 40 B | 20 B |',
      ])
    )
  })

  it('links nothing on a page built without documentation', () => {
    expect(reportMarkdown(REPORT, VERSIONS, NO_DOCS, ORIGINS)).not.toContain('https://site.example')
  })

  it('gives an entry point that exports nothing a heading and no table', () => {
    const bare = { ...REPORT, entries: REPORT.entries.map((entry) => (entry.subpath === '.' ? { ...entry, exports: [] } : entry)) }
    const lines = reportMarkdown(bare, VERSIONS, DOCS, ORIGINS).split('\n')
    expect(lines.slice(lines.indexOf('### `@hyperfrontend/forge`'), lines.indexOf('## Formats'))).toEqual([
      '### `@hyperfrontend/forge`',
      '',
      '',
    ])
  })

  it('compares the formats as published and as minified, a dash where a row holds no code', () => {
    expect(LINES).toEqual(
      expect.arrayContaining([
        '| ESM | 5 | 4.70 kB | 2.35 kB | 1.18 kB | 470 B | 235 B | 117 B |',
        '| IIFE | 2 | 420 B | 210 B | 105 B | 12 B | 6 B | 3 B |',
        '| Declarations | 2 | 100 B | 50 B | 25 B | – | – | – |',
      ])
    )
  })

  it('lists every file of the tarball', () => {
    expect(REPORT.files.filter((file) => !LINES.some((line) => line.startsWith(`| \`${file.path}\` |`)))).toEqual([])
  })

  it('lists the files largest first, each with its kind', () => {
    expect(LINES[LINES.indexOf('## Files') + 4]).toBe('| `service/index.mjs` | Package code | 2.00 kB | 1.00 kB | 500 B |')
  })

  it('lists every measured version, a dash for a figure it does not hold', () => {
    expect(LINES).toEqual(
      expect.arrayContaining([
        '| 0.7.0 | 20 Dec 2026 | 100 B – 300 B | 1.00 kB | 6.84 kB | 13 |',
        '| 0.6.0 | – | 900 B packed | 900 B | 6.00 kB | 12 |',
        '| 0.5.0 | – | – | – | – | – |',
      ])
    )
  })

  it('names the toolchain a report was measured with', () => {
    expect(LINES.slice(-4)).toEqual([
      '## Method',
      '',
      'Measured with rollup 4.64.10, terser 5.51.4 and Node.js v24.24.0; gzip at level 9, brotli at quality 11.',
      '',
    ])
  })

  it('names no method for a report that names no toolchain', () => {
    expect(reportMarkdown({ ...REPORT, toolchain: null }, VERSIONS, DOCS, ORIGINS)).not.toContain('## Method')
  })
})
