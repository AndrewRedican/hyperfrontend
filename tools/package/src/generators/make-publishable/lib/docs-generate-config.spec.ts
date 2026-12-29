import { describe, expect, it } from '@hyperfrontend/testing'
import { registerLibraryInGenerateDocs } from './docs-generate-config'
import { deriveLibraryFacts } from './library-facts'

const TESTING = deriveLibraryFacts({
  projectName: 'lib-testing',
  projectRoot: 'libs/testing',
  packageName: '@hyperfrontend/testing',
  description: '',
  tags: ['type:core'],
  exports: {},
  hasArchitecture: false,
})

const JSON_UTILS = deriveLibraryFacts({
  projectName: 'lib-json-utils',
  projectRoot: 'libs/utils/json',
  packageName: '@hyperfrontend/json-utils',
  description: '',
  tags: [],
  exports: {},
  hasArchitecture: false,
})

const SCRIPT = [
  'const LIBRARIES: LibraryConfig[] = [',
  "  { name: 'Nexus', packageName: '@hyperfrontend/nexus', slug: 'nexus', srcPath: 'libs/nexus', category: 'core' },",
  ']',
  '',
].join('\n')

const TESTING_ENTRY =
  "  { name: 'Testing', packageName: '@hyperfrontend/testing', slug: 'testing', srcPath: 'libs/testing', category: 'core' },"

describe('registerLibraryInGenerateDocs', () => {
  it('appends a core package to the libraries', () => {
    expect(registerLibraryInGenerateDocs(SCRIPT, TESTING).split(/\r?\n/)).toEqual([
      'const LIBRARIES: LibraryConfig[] = [',
      "  { name: 'Nexus', packageName: '@hyperfrontend/nexus', slug: 'nexus', srcPath: 'libs/nexus', category: 'core' },",
      TESTING_ENTRY,
      ']',
      '',
    ])
  })

  it('lists a utility by its manifest slug', () => {
    expect(registerLibraryInGenerateDocs(SCRIPT, JSON_UTILS).split(/\r?\n/)[2]).toBe(
      "  { name: 'Json Utils', packageName: '@hyperfrontend/json-utils', slug: 'json-utils', srcPath: 'libs/utils/json', category: 'utils' },"
    )
  })

  it('breaks an entry across lines when it would not fit the print width', () => {
    const wide = { ...TESTING, displayName: 'A Package With A Name Long Enough To Push The Entry Past The Width The Formatter Wraps At' }
    expect(registerLibraryInGenerateDocs(SCRIPT, wide).split(/\r?\n/).slice(2, 9)).toEqual([
      '  {',
      "    name: 'A Package With A Name Long Enough To Push The Entry Past The Width The Formatter Wraps At',",
      "    packageName: '@hyperfrontend/testing',",
      "    slug: 'testing',",
      "    srcPath: 'libs/testing',",
      "    category: 'core',",
      '  },',
    ])
  })

  it('changes nothing the second time', () => {
    const once = registerLibraryInGenerateDocs(SCRIPT, TESTING)
    expect(registerLibraryInGenerateDocs(once, TESTING)).toBe(once)
  })

  it('refuses a script without the libraries', () => {
    expect(() => registerLibraryInGenerateDocs('const OTHER = []\n', TESTING)).toThrow(
      'generate-docs.ts LIBRARIES: the block that opens it was not found'
    )
  })
})
