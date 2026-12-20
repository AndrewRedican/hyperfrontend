import { describe, expect, it } from 'vitest'
import { readSizePackages, readSizeReport, readSizeVersions } from './report'

/** A report as the statistics service serves it, with a member a newer analyser might add. */
const REPORT = {
  schema: 1,
  subject: { name: '@hyperfrontend/nexus', version: '3.0.6', integrity: 'sha512-x', packed: 216683, unpacked: 971080, files: 56 },
  measuredWith: { format: 1, rollup: '4.64.10', terser: '5.51.4', node: 'v24.0.0', gzipLevel: 9, brotliQuality: 11 },
  headline: { kind: 'min', entry: '.', bytes: 52418 },
  files: [
    {
      path: 'index.mjs',
      role: 'own',
      owner: null,
      format: 'esm',
      minified: false,
      sha256: 'a',
      raw: 900,
      gzip: 300,
      brotli: 250,
      loaded: { min: 400, minGzip: 150, minBrotli: 120 },
    },
    {
      path: 'bin/tool',
      role: 'binary',
      owner: null,
      format: null,
      minified: false,
      sha256: 'b',
      raw: 5000,
      gzip: null,
      brotli: null,
      loaded: null,
    },
    { path: 7 },
  ],
  entries: [
    {
      subpath: '.',
      conditions: { import: './index.mjs', types: './index.d.ts', browser: { default: './index.iife.js' } },
      bundle: { min: 52418, minGzip: 15483, minBrotli: 13864, files: ['index.mjs'] },
      exports: [{ name: 'a', min: 50000, minGzip: 15000, minBrotli: 13000, files: ['index.mjs'] }],
    },
    { subpath: './cjs', conditions: { require: './index.cjs' }, bundle: null, exports: null },
  ],
  unfollowed: 0,
  modules: [],
}

describe('readSizeReport', () => {
  it('takes the members the pages draw and ignores those it does not know', () => {
    expect(readSizeReport(REPORT)).toEqual({
      name: '@hyperfrontend/nexus',
      version: '3.0.6',
      packed: 216683,
      unpacked: 971080,
      fileCount: 56,
      format: 1,
      toolchain: { rollup: '4.64.10', terser: '5.51.4', node: 'v24.0.0' },
      headline: { kind: 'min', bytes: 52418, smallest: null },
      files: [
        {
          path: 'index.mjs',
          role: 'own',
          owner: null,
          format: 'esm',
          minified: false,
          raw: 900,
          gzip: 300,
          brotli: 250,
          loaded: { min: 400, minGzip: 150, minBrotli: 120 },
        },
        { path: 'bin/tool', role: 'binary', owner: null, format: null, minified: false, raw: 5000, gzip: null, brotli: null, loaded: null },
      ],
      entries: [
        {
          subpath: '.',
          conditions: [
            ['import', './index.mjs'],
            ['types', './index.d.ts'],
          ],
          bundle: { min: 52418, minGzip: 15483, minBrotli: 13864, files: ['index.mjs'], rendered: null, external: null },
          exports: [{ name: 'a', min: 50000, minGzip: 15000, minBrotli: 13000, files: ['index.mjs'], rendered: null, external: null }],
        },
        { subpath: './cjs', conditions: [['require', './index.cjs']], bundle: null, exports: null },
      ],
    })
  })

  it('reads what a format 2 bundle rendered of each file and what it leaves external', () => {
    const bundle = { min: 9, minGzip: 8, minBrotli: 7, files: ['a.mjs', 'b.mjs'], rendered: [30, 10], external: ['node:fs', 7] }
    expect(readSizeReport({ ...REPORT, entries: [{ subpath: '.', bundle, exports: [] }] })?.entries).toEqual([
      {
        subpath: '.',
        conditions: [],
        bundle: { min: 9, minGzip: 8, minBrotli: 7, files: ['a.mjs', 'b.mjs'], rendered: [30, 10], external: ['node:fs'] },
        exports: [],
      },
    ])
  })

  it.each([
    ['fewer figures than files', [30]],
    ['a figure that is no count', [30, -1]],
    ['no list', 'all'],
  ])('reads no rendered bytes from a bundle that states %s', (_case, rendered) => {
    const bundle = { min: 9, minGzip: 8, minBrotli: 7, files: ['a.mjs', 'b.mjs'], rendered, external: [] }
    expect(readSizeReport({ ...REPORT, entries: [{ subpath: '.', bundle, exports: [] }] })?.entries[0]?.bundle?.rendered).toBeNull()
  })

  it('reads no rendered bytes from a bundle that keeps no file', () => {
    const bundle = { min: 0, minGzip: 0, minBrotli: 0, files: [], rendered: [], external: [] }
    expect(readSizeReport({ ...REPORT, entries: [{ subpath: '.', bundle, exports: [] }] })?.entries[0]?.bundle?.rendered).toBeNull()
  })

  it('reads a minified file as one', () => {
    const files = [{ path: 'index.iife.min.js', raw: 9, minified: true }]
    expect(readSizeReport({ ...REPORT, files })?.files).toEqual([
      {
        path: 'index.iife.min.js',
        role: 'other',
        owner: null,
        format: null,
        minified: true,
        raw: 9,
        gzip: null,
        brotli: null,
        loaded: null,
      },
    ])
  })

  it('names no toolchain where the report leaves a version out', () => {
    expect(readSizeReport({ ...REPORT, measuredWith: { format: 1, rollup: '4.64.10', node: 'v24.0.0' } })?.toolchain).toBeNull()
  })

  it('reads the smallest entry of a format 2 headline, and one figure where it names it out of shape', () => {
    const smallest = (value: unknown): unknown =>
      readSizeReport({ ...REPORT, headline: { kind: 'min', entry: './service', bytes: 326997, smallest: value } })?.headline
    expect([smallest({ entry: '.', bytes: 715 }), smallest(null), smallest({ entry: '.', bytes: -1 })]).toEqual([
      { kind: 'min', bytes: 326997, smallest: 715 },
      { kind: 'min', bytes: 326997, smallest: null },
      { kind: 'min', bytes: 326997, smallest: null },
    ])
  })

  it.each([
    ['a schema it does not know', { ...REPORT, schema: 2 }],
    ['a report without its subject', { ...REPORT, subject: null }],
    ['a report whose headline is no figure', { ...REPORT, headline: { kind: 'min', bytes: -1 } }],
    ['no object at all', 'report'],
  ])('refuses %s', (_case, value) => {
    expect(readSizeReport(value)).toBeNull()
  })
})

describe('readSizeVersions', () => {
  it('reads every version with what it needs, a failure without figures, and skips the rest', () => {
    const versions = [
      {
        version: '3.0.6',
        format: 1,
        state: 'verified',
        publishedAt: '2026-12-01T00:00:00.000Z',
        headline: { kind: 'min', bytes: 52418 },
        packed: 2,
        unpacked: 3,
        files: 4,
        npm: null,
      },
      {
        version: '3.0.5',
        format: 1,
        state: 'failed',
        reason: 'analyser-error',
        publishedAt: null,
        headline: null,
        packed: null,
        unpacked: null,
        files: null,
      },
      { version: 1 },
    ]
    expect(readSizeVersions({ schema: 1, versions })).toEqual([
      {
        version: '3.0.6',
        format: 1,
        state: 'verified',
        publishedAt: '2026-12-01T00:00:00.000Z',
        headline: { kind: 'min', bytes: 52418, smallest: null },
        packed: 2,
        unpacked: 3,
        files: 4,
      },
      { version: '3.0.5', format: 1, state: 'failed', publishedAt: null, headline: null, packed: null, unpacked: null, files: null },
    ])
  })

  it('refuses a schema it does not know', () => {
    expect(readSizeVersions({ schema: 2, versions: [] })).toBeNull()
  })
})

describe('readSizePackages', () => {
  it("reads each package's newest verified headline, none where it has no report", () => {
    const packages = [
      {
        package: '@hyperfrontend/nexus',
        version: '3.0.6',
        size: { version: '3.0.6', format: 1, headline: { kind: 'min', entry: '.', bytes: 52418 } },
      },
      { package: '@hyperfrontend/forge', version: '0.1.0', size: null },
    ]
    expect(readSizePackages({ schema: 1, packages, repository: {} })).toEqual([
      {
        name: '@hyperfrontend/nexus',
        version: '3.0.6',
        size: { version: '3.0.6', headline: { kind: 'min', bytes: 52418, smallest: null } },
      },
      { name: '@hyperfrontend/forge', version: '0.1.0', size: null },
    ])
  })

  it('refuses a schema it does not know', () => {
    expect(readSizePackages({ schema: 3, packages: [] })).toBeNull()
  })
})
