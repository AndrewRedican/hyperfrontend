import { describe, expect, it } from '@hyperfrontend/testing'
import { bundleEntry, moduleSideEffects } from './bundle'

/** A package's files by path: an entry with a heavy and a light export, a module with a side effect, and an external import. */
const FILES: Readonly<Record<string, string>> = {
  'index.mjs':
    "import './effect.mjs'\nexport { heavy } from './heavy.mjs'\nexport const light = () => 1\nexport { default } from './default.mjs'\nexport * as ns from './ns.mjs'\n",
  'heavy.mjs':
    "import { join } from 'node:path'\nexport const heavy = () => join(...Array.from({ length: 30 }, (_, index) => `part-${index}`))\n",
  'effect.mjs': "globalThis.touched = 'yes'\n",
  'default.mjs': 'export default function () { return 2 }\n',
  'ns.mjs': 'export const inner = 3\n',
  'odd.mjs': "const value = 4\nexport { value as 'odd-name' }\n",
  'dynamic.mjs': "export const later = () => import('./ns.mjs')\n",
  'broken.mjs': "export { gone } from './missing.mjs'\n",
  'warns.mjs': 'export const self = this\n',
}

/**
 * Reads a file of the sample package.
 *
 * @param path - A path inside the package.
 * @returns Its text, or null for a path it does not hold.
 */
function read(path: string): string | null {
  return FILES[path] ?? null
}

describe('moduleSideEffects', () => {
  it('reads false as no module, an absent member as every module', () => {
    expect([moduleSideEffects(false)('a.mjs'), moduleSideEffects(undefined)('a.mjs'), moduleSideEffects(true)('a.mjs')]).toEqual([
      false,
      true,
      true,
    ])
  })

  it('matches a list of patterns by base name or by path', () => {
    const effects = moduleSideEffects(['*.css', './polyfills/**', 'setup.mjs', 7])
    expect(['a.css', 'deep/b.css', 'polyfills/x/y.mjs', 'setup.mjs', 'other/setup.mjs', 'a.mjs'].map(effects)).toEqual([
      true,
      true,
      true,
      true,
      true,
      false,
    ])
  })
})

describe('bundleEntry', () => {
  it('keeps a module with side effects only where the manifest allows them', async () => {
    const [kept, dropped] = [await bundleEntry('./index.mjs', read, undefined), await bundleEntry('./index.mjs', read, false)]
    expect([kept.bundle.files.includes('effect.mjs'), dropped.bundle.files.includes('effect.mjs')]).toEqual([true, false])
  })

  it('measures each export alone, sorted by name, with the files each keeps', async () => {
    const { exports } = await bundleEntry('./index.mjs', read, false)
    expect(exports.map(({ name, files }) => [name, files])).toEqual([
      ['default', ['default.mjs']],
      ['heavy', ['heavy.mjs']],
      ['light', ['index.mjs']],
      ['ns', ['ns.mjs']],
    ])
  })

  it('costs an export alone less than the whole entry', async () => {
    const { bundle, exports } = await bundleEntry('./index.mjs', read, false)
    expect(exports.every((alone) => alone.min < bundle.min)).toBe(true)
  })

  it('bundles an export whose name is no identifier', async () => {
    expect((await bundleEntry('odd.mjs', read, false)).exports.map((alone) => alone.name)).toEqual(['odd-name'])
  })

  it('inlines a dynamic import into the one bundle', async () => {
    expect((await bundleEntry('dynamic.mjs', read, false)).bundle.files).toEqual(['dynamic.mjs', 'ns.mjs'])
  })

  it('bundles a module rollup warns about', async () => {
    expect((await bundleEntry('warns.mjs', read, false)).exports.map((alone) => alone.name)).toEqual(['self'])
  })

  it('fails on a relative specifier the package does not hold', async () => {
    await expect(bundleEntry('broken.mjs', read, false)).rejects.toThrow()
  })

  it('measures the loaded sizes of the minified bundle', async () => {
    expect((await bundleEntry('./index.mjs', read, false)).bundle).toEqual(
      expect.objectContaining({ min: expect.any(Number), minGzip: expect.any(Number), minBrotli: expect.any(Number) })
    )
  })
})
