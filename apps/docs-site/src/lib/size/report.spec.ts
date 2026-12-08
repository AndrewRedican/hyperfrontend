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
      conditions: {},
      bundle: { min: 52418, minGzip: 15483, minBrotli: 13864, files: ['index.mjs'] },
      exports: [{ name: 'a', min: 50000, minGzip: 15000, minBrotli: 13000, files: ['index.mjs'] }],
    },
    { subpath: './cjs', conditions: {}, bundle: null, exports: null },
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
      headline: { kind: 'min', bytes: 52418 },
      files: [
        {
          path: 'index.mjs',
          role: 'own',
          owner: null,
          format: 'esm',
          raw: 900,
          gzip: 300,
          brotli: 250,
          loaded: { min: 400, minGzip: 150, minBrotli: 120 },
        },
        { path: 'bin/tool', role: 'binary', owner: null, format: null, raw: 5000, gzip: null, brotli: null, loaded: null },
      ],
      entries: [
        {
          subpath: '.',
          bundle: { min: 52418, minGzip: 15483, minBrotli: 13864, files: ['index.mjs'] },
          exports: [{ name: 'a', min: 50000, minGzip: 15000, minBrotli: 13000, files: ['index.mjs'] }],
        },
        { subpath: './cjs', bundle: null, exports: null },
      ],
    })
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
        headline: { kind: 'min', bytes: 52418 },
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
      { name: '@hyperfrontend/nexus', version: '3.0.6', size: { version: '3.0.6', headline: { kind: 'min', bytes: 52418 } } },
      { name: '@hyperfrontend/forge', version: '0.1.0', size: null },
    ])
  })

  it('refuses a schema it does not know', () => {
    expect(readSizePackages({ schema: 3, packages: [] })).toBeNull()
  })
})
