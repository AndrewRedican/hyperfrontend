import type { EntryView } from './entries'
import type { SizeBundle } from './report'
import { describe, expect, it } from 'vitest'
import { REPORT } from './__test-utils__/report'
import {
  codeEntries,
  compositionOf,
  entryViews,
  filesByPath,
  medianExportShare,
  pathInPackage,
  vendoredOwner,
  vendoredShare,
} from './entries'

/** The fixture's files, by path. */
const FILES = filesByPath(REPORT)

/** The fixture's entries. */
const ENTRIES = entryViews(REPORT)

/**
 * One entry of the fixture.
 *
 * @param subpath - Its subpath
 * @returns Its view, with its sizes, make-up and exports
 */
function entry(subpath: string): EntryView {
  return ENTRIES.find((candidate) => candidate.subpath === subpath) as EntryView
}

/**
 * The bundle of one entry of the fixture.
 *
 * @param subpath - The entry's subpath
 * @returns Its bundle
 */
function bundle(subpath: string): SizeBundle {
  return REPORT.entries.find((candidate) => candidate.subpath === subpath)?.bundle as SizeBundle
}

describe('vendoredOwner', () => {
  it.each([
    ['the owner a report states', { path: '_dependencies/rollup/index.mjs', owner: 'rollup' }, 'rollup'],
    [
      'the scoped package a declaration sits under',
      { path: '_dependencies/@hyperfrontend/server/index.d.ts', owner: null },
      '@hyperfrontend/server',
    ],
    ['the package a declaration sits under', { path: '_dependencies/rollup/index.d.ts', owner: null }, 'rollup'],
    ["none for the package's own file", { path: 'service/index.mjs', owner: null }, null],
    ['none for a file that sits under no package', { path: '_dependencies/notes.md', owner: null }, null],
  ])('names %s', (_case, file, owner) => {
    expect(vendoredOwner(file)).toBe(owner)
  })
})

describe('pathInPackage', () => {
  it('reads a vendored file as its package holds it', () => {
    expect(pathInPackage({ path: '_dependencies/@hyperfrontend/server/store/index.mjs', owner: '@hyperfrontend/server' })).toBe(
      'store/index.mjs'
    )
  })

  it("keeps the path of the package's own file", () => {
    expect(pathInPackage({ path: '_shared/memo/index.mjs', owner: null })).toBe('_shared/memo/index.mjs')
  })
})

describe('compositionOf', () => {
  it('shares a bundle out by the bytes rendered of each module, largest first', () => {
    expect(compositionOf(bundle('./service'), FILES).modules).toEqual([
      { path: 'service/index.mjs', owner: null, name: 'service/index.mjs', share: 0.5 },
      { path: '_dependencies/@hyperfrontend/server/store/index.mjs', owner: '@hyperfrontend/server', name: 'store/index.mjs', share: 0.3 },
      { path: '_dependencies/rollup/index.mjs', owner: 'rollup', name: 'index.mjs', share: 0.1 },
      { path: '_shared/memo/index.mjs', owner: null, name: '_shared/memo/index.mjs', share: 0.1 },
    ])
  })

  it("puts the package's own part first, then vendored packages by share", () => {
    expect(compositionOf(bundle('./service'), FILES).parts).toEqual([
      { owner: null, share: 0.6, modules: 2 },
      { owner: '@hyperfrontend/server', share: 0.3, modules: 1 },
      { owner: 'rollup', share: 0.1, modules: 1 },
    ])
  })

  it("puts the package's own part first where a vendored package takes more", () => {
    const kept = {
      min: 1,
      minGzip: 1,
      minBrotli: 1,
      files: ['_dependencies/rollup/index.mjs', 'index.mjs'],
      rendered: [900, 100],
      external: [],
    }
    expect(compositionOf(kept, FILES).parts.map((part) => part.owner)).toEqual([null, 'rollup'])
  })

  it('says its shares are measured where the report holds rendered bytes', () => {
    expect(compositionOf(bundle('.'), FILES).measured).toBe(true)
  })

  it('estimates from each whole file minified alone where the report holds none', () => {
    const kept = { min: 1, minGzip: 1, minBrotli: 1, files: ['index.mjs', '_shared/memo/index.mjs'], rendered: null, external: null }
    expect(compositionOf(kept, FILES)).toEqual({
      parts: [{ owner: null, share: 1, modules: 2 }],
      modules: [
        { path: 'index.mjs', owner: null, name: 'index.mjs', share: 100 / 150 },
        { path: '_shared/memo/index.mjs', owner: null, name: '_shared/memo/index.mjs', share: 50 / 150 },
      ],
      measured: false,
    })
  })

  it('weighs a file that is never minified by its bytes, and one the report does not list by nothing', () => {
    const kept = { min: 1, minGzip: 1, minBrotli: 1, files: ['index.d.ts', 'gone.mjs'], rendered: null, external: null }
    expect(compositionOf(kept, FILES).modules).toEqual([
      { path: 'index.d.ts', owner: null, name: 'index.d.ts', share: 1 },
      { path: 'gone.mjs', owner: null, name: 'gone.mjs', share: 0 },
    ])
  })

  it('gives every module no share of a bundle that weighs nothing', () => {
    const kept = { min: 0, minGzip: 0, minBrotli: 0, files: ['gone.mjs'], rendered: null, external: null }
    expect(compositionOf(kept, FILES).modules).toEqual([{ path: 'gone.mjs', owner: null, name: 'gone.mjs', share: 0 }])
  })
})

describe('entryViews', () => {
  it('names each entry by what a consumer imports', () => {
    expect(ENTRIES.map((view) => view.specifier)).toEqual([
      '@hyperfrontend/forge/package.json',
      '@hyperfrontend/forge',
      '@hyperfrontend/forge/service',
      '@hyperfrontend/forge/types',
    ])
  })

  it('reads the three figures of an entry that bundles', () => {
    expect(entry('.').sizes).toEqual([100, 50, 25])
  })

  it('holds no figures, make-up or imports for an entry without an import condition', () => {
    expect(entry('./package.json')).toEqual(expect.objectContaining({ sizes: null, composition: null, external: null, exports: [] }))
  })

  it('lists exports largest first, and by name where two weigh the same', () => {
    expect(entry('./service').exports.map((item) => item.name)).toEqual(['runForge', 'restore', 'define', 'settings'])
  })

  it('reads what a bundle leaves external', () => {
    expect(entry('./service').external).toEqual(['node:fs'])
  })

  it('keeps the conditions of the manifest', () => {
    expect(entry('.').conditions).toEqual([
      ['import', './index.mjs'],
      ['require', './index.cjs'],
      ['types', './index.d.ts'],
    ])
  })
})

describe('codeEntries', () => {
  it('keeps the entries whose bundles hold code, largest first', () => {
    expect(codeEntries(ENTRIES).map((view) => view.subpath)).toEqual(['./service', '.'])
  })
})

describe('vendoredShare', () => {
  it('adds up what vendored packages take of a bundle', () => {
    expect(vendoredShare(compositionOf(bundle('./service'), FILES))).toBeCloseTo(0.4, 10)
  })

  it("is nothing for a bundle of the package's own code", () => {
    expect(vendoredShare(compositionOf(bundle('.'), FILES))).toBe(0)
  })
})

describe('medianExportShare', () => {
  it('takes the middle share of an odd number of exports', () => {
    const service = entry('./service')
    expect(medianExportShare({ ...service, exports: service.exports.slice(0, 3) })).toBeCloseTo(0.2, 10)
  })

  it('takes the mean of the two middle shares of an even number', () => {
    expect(medianExportShare(entry('./service'))).toBeCloseTo(0.15, 10)
  })

  it.each([
    ['an entry without a bundle', './package.json'],
    ['an entry that bundles to nothing', './types'],
  ])('is null for %s', (_case, subpath) => {
    expect(medianExportShare(entry(subpath))).toBeNull()
  })

  it('is null for an entry that exports nothing', () => {
    expect(medianExportShare({ ...entry('.'), exports: [] })).toBeNull()
  })
})
