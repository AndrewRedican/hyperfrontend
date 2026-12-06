import { join } from 'node:path'
import { after } from 'node:test'
import ts from 'typescript'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createTempDir } from '@hyperfrontend/testing/fs'
import { absolutePaths, checkLinked } from './linked'

/** The compiler options of every configuration of these cases. */
const OPTIONS = { strict: true, target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', skipLibCheck: true, types: [] }

/** The aliases of the repository checked out beside the workspace. */
const ACME_ALIASES = {
  '@acme/data': ['libs/data/src/index.ts'],
  '@acme/data/csv': ['libs/data/src/csv.ts'],
  '@acme/text': ['libs/text/src/index.ts'],
}

/** A repository checked out beside the workspace: a package that imports another through an alias, and a dependency it installs. */
const acme = createTempDir({
  prefix: 'linked-acme-',
  tree: {
    'libs/data/src/index.ts':
      "import { shout } from '@acme/text'\nimport { marker } from 'dep'\nexport const origin: string = shout(marker)\n",
    'libs/data/src/csv.ts': "export const csv: string = 'csv'\n",
    'libs/text/src/index.ts': 'export const shout = (text: string): string => text.toUpperCase()\n',
    'node_modules/dep/package.json': '{ "name": "dep", "types": "./index.d.ts" }',
    'node_modules/dep/index.d.ts': "export { marker } from './marker'\n",
    'node_modules/dep/marker.d.ts': 'export declare const marker: string\n',
  },
})

/** A workspace that installs both packages with other types than their sources have, and aliases a library of its own. */
const product = createTempDir({
  prefix: 'linked-product-',
  tree: {
    'node_modules/@acme/data/package.json':
      '{ "name": "@acme/data", "exports": { ".": { "types": "./index.d.ts" }, "./csv": { "types": "./csv.d.ts" } } }',
    'node_modules/@acme/data/index.d.ts': 'export declare const origin: number\n',
    'node_modules/@acme/data/csv.d.ts': 'export declare const csv: number\n',
    'node_modules/@acme/text/package.json': '{ "name": "@acme/text", "types": "./index.d.ts" }',
    'node_modules/@acme/text/index.d.ts': 'export declare const shout: number\n',
    'libs/util/index.ts': 'export const util: boolean = true\n',
    'src/sources.ts':
      "import { origin } from '@acme/data'\nimport { csv } from '@acme/data/csv'\nexport const texts: string[] = [origin, csv]\n",
    'src/installed.ts': "import { origin } from '@acme/data'\nexport const count: number = origin\n",
    'src/neighbour.ts': "import { shout } from '@acme/text'\nexport const count: number = shout\n",
    'src/aliased.ts':
      "import { util } from '@product/util'\nimport { origin } from '@acme/data'\nexport const both: [boolean, string] = [util, origin]\n",
    'tsconfig.sources.json': stringify({ compilerOptions: OPTIONS, files: ['src/sources.ts'] }),
    'tsconfig.installed.json': stringify({ compilerOptions: OPTIONS, files: ['src/installed.ts'] }),
    'tsconfig.neighbour.json': stringify({ compilerOptions: OPTIONS, files: ['src/neighbour.ts'] }),
    'tsconfig.aliased.json': stringify({
      compilerOptions: { ...OPTIONS, paths: { '@product/util': ['./libs/util/index.ts'] } },
      files: ['src/aliased.ts'],
    }),
  },
})

/** What the clone of the workspace overrides: one package of the repository beside it. */
const LINKED = [{ root: acme.path, packages: ['@acme/data'], aliases: ACME_ALIASES }]

after(() => {
  acme.remove()
  product.remove()
})

/** What a check answered and wrote. */
interface Check {
  /** Whether the configuration checked without an error. */
  readonly passes: boolean
  /** What it wrote. */
  readonly written: string
}

/**
 * Checks a configuration of the workspace with its clone's overrides in effect.
 *
 * @param config - The configuration's file name, at the workspace root
 * @returns What the check answered and wrote
 */
function check(config: string): Check {
  let written = ''
  const passes = checkLinked(ts, join(product.path, config), LINKED, (text) => void (written += text))
  return { passes, written }
}

describe('absolutePaths', () => {
  it('makes every target absolute', () => {
    expect(absolutePaths(acme.path, { '@acme/text': ['libs/text/src/index.ts'] })).toEqual({
      '@acme/text': [join(acme.path, 'libs', 'text', 'src', 'index.ts')],
    })
  })

  it('keeps the aliases a filter names', () => {
    expect(Object.keys(absolutePaths(acme.path, ACME_ALIASES, (alias) => alias.startsWith('@acme/data')))).toEqual([
      '@acme/data',
      '@acme/data/csv',
    ])
  })
})

describe('checkLinked', () => {
  it('reads an overridden package from its sources, its entries and the aliases its own files import included', () => {
    expect(check('tsconfig.sources.json')).toEqual({ passes: true, written: '' })
  })

  it('answers failure for code that fits the installed package alone', () => {
    expect(check('tsconfig.installed.json').passes).toBe(false)
  })

  it('writes each error with its file and its code', () => {
    expect(check('tsconfig.installed.json').written).toMatch(/src\/installed\.ts\(2,14\): error TS2322/)
  })

  it('leaves a package the clone does not override to the install, though the repository beside the workspace aliases it', () => {
    expect(check('tsconfig.neighbour.json')).toEqual({ passes: true, written: '' })
  })

  it('keeps the aliases of the workspace itself', () => {
    expect(check('tsconfig.aliased.json')).toEqual({ passes: true, written: '' })
  })

  it('answers failure for a configuration that cannot be read', () => {
    expect(check('tsconfig.absent.json').passes).toBe(false)
  })

  it('writes why a configuration cannot be read', () => {
    expect(check('tsconfig.absent.json').written).toMatch(/error TS5083/)
  })
})
