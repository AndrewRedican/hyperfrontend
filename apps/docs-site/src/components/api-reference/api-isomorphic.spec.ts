import type { IsomorphicMirror, TypeDocNode, TypeDocOutput } from './types'
import { renderApiReferenceMarkdown } from '@/lib/api-markdown'
import { describe, expect, it } from 'vitest'
import { entryModel, findModule, mirrorPage, missingEntryModules, pageAnchors, sharedPlace, symbolRoutes } from './api-entries'
import { collectModules } from './api-exports'
import { foldIsomorphic, hasPlatformDeclarations, importPathsPhrase, mirrorTable, runtimeLabel, runtimeName } from './api-isomorphic'
import { ReflectionKind } from './types'

const PKG = '@hyperfrontend/iso'

/**
 * A declaration, with the source a platform declares it in.
 *
 * @param id - Its reflection id
 * @param name - The name it is declared under
 * @param kind - Its reflection kind
 * @param file - The file declaring it
 * @returns A declaration carrying that source
 */
function declaration(id: number, name: string, kind: number, file: string): TypeDocNode {
  return {
    id,
    name,
    variant: 'declaration',
    kind,
    flags: {},
    sources: [{ fileName: file, line: 1, character: 0, url: `https://src/${file}` }],
  }
}

/**
 * A re-export of a declaration.
 *
 * @param id - The reflection id of the re-export
 * @param name - The name it exports
 * @param target - The declaration's id
 * @returns A reference node pointing at it
 */
function reference(id: number, name: string, target: number): TypeDocNode {
  return { id, name, variant: 'reference', kind: 4194304, flags: {}, target }
}

/**
 * A module of the package.
 *
 * @param id - Its reflection id
 * @param subpath - Its subpath beneath the package
 * @param children - What it exports
 * @returns A module named after the package and the subpath
 */
function module(id: number, subpath: string, children: TypeDocNode[]): TypeDocNode {
  return { id, name: `${PKG}/${subpath}`, variant: 'declaration', kind: 2, flags: {}, children }
}

const FUNCTION = 64
const INTERFACE = 256
const VARIABLE = 32

/** A package whose `wire` entry and whose platform roots are mirrored, beside a plain `queue` entry. */
const BUNDLE: TypeDocOutput = {
  schemaVersion: '2.0',
  id: 0,
  name: PKG,
  variant: 'project',
  kind: 1,
  flags: {},
  children: [
    module(1, 'browser/wire', [
      declaration(10, 'send', FUNCTION, 'src/browser/wire/send.ts'),
      declaration(12, 'Options', INTERFACE, 'src/lib/options.ts'),
      declaration(14, 'onlyBrowser', FUNCTION, 'src/browser/wire/only.ts'),
      declaration(16, 'version', VARIABLE, 'src/lib/version.ts'),
      declaration(30, 'Kind', FUNCTION, 'src/browser/wire/kind.ts'),
      declaration(31, 'Kind', INTERFACE, 'src/lib/kind.ts'),
    ]),
    module(2, 'node/wire', [
      declaration(20, 'send', FUNCTION, 'src/node/wire/send.ts'),
      reference(21, 'Options', 12),
      reference(22, 'version', 16),
      declaration(32, 'Kind', FUNCTION, 'src/node/wire/kind.ts'),
      reference(33, 'Kind', 31),
    ]),
    module(3, 'browser', [reference(40, 'send', 10)]),
    module(4, 'node', [reference(41, 'send', 20)]),
    module(5, 'queue', [declaration(50, 'enqueue', FUNCTION, 'src/queue/enqueue.ts')]),
  ],
}

/**
 * The platforms of a mirrored entry.
 *
 * @param rest - Where the entry sits below the platform roots, empty for the roots
 * @returns Its browser and Node.js entry points
 */
function mirrorsAt(rest: string): IsomorphicMirror[] {
  return ['browser', 'node'].map((runtime) => ({
    runtime,
    root: runtime,
    subpath: `${runtime}${rest}`,
    importPath: `${PKG}/${runtime}${rest}`,
  }))
}

const FOLDED = foldIsomorphic(BUNDLE, PKG, [
  { shared: '', mirrors: mirrorsAt('') },
  { shared: 'gone', mirrors: mirrorsAt('/gone') },
  { shared: 'wire', mirrors: mirrorsAt('/wire') },
])

/**
 * The exports of one shared module, by name.
 *
 * @param subpath - The module's subpath
 * @returns Its exports
 */
function exportsOf(subpath: string): Record<string, TypeDocNode> {
  return Object.fromEntries((findModule(collectModules(FOLDED), PKG, subpath)?.exports ?? []).map((node) => [node.name, node]))
}

describe('foldIsomorphic', () => {
  it('adds a shared module for each mirrored entry whose platforms have modules, and documents through it alone', () => {
    expect(collectModules(FOLDED).map((entry) => [entry.name, entry.mirrors?.map((mirror) => mirror.subpath)])).toEqual([
      [PKG, ['browser', 'node']],
      [`${PKG}/queue`, undefined],
      [`${PKG}/wire`, ['browser/wire', 'node/wire']],
    ])
  })

  it('keeps every platform module in the bundle, marked with its shared subpath', () => {
    expect(collectModules(FOLDED, true).filter((entry) => entry.name.includes('/browser') || entry.name.includes('/node')).length).toBe(4)
  })

  it('gives a name each platform declares separately every platform, with its own import path and source', () => {
    expect(exportsOf('wire')['send']?.platforms?.map(({ importPath, sources }) => [importPath, sources?.[0]?.fileName])).toEqual([
      [`${PKG}/browser/wire`, 'src/browser/wire/send.ts'],
      [`${PKG}/node/wire`, 'src/node/wire/send.ts'],
    ])
  })

  it('leaves a name every platform resolves to one declaration platform-neutral', () => {
    expect([exportsOf('wire')['Options']?.platforms, exportsOf('wire')['version']?.platforms]).toEqual([undefined, undefined])
  })

  it('marks a name only some platforms export as exclusive to them', () => {
    const { onlyBrowser } = exportsOf('wire')
    expect([onlyBrowser?.exclusive, onlyBrowser?.platforms?.map((platform) => platform.runtime)]).toEqual([true, ['browser']])
  })

  it('compares a value and a type sharing a name apart, so the value is isomorphic and the type it partners stays shared', () => {
    const { Kind } = exportsOf('wire')
    expect([Kind?.platforms?.length, Kind?.partner?.kind, Kind?.partner?.platforms]).toEqual([2, INTERFACE, undefined])
  })

  it('adds ids no node of the bundle already holds', () => {
    const ids = (FOLDED.children ?? []).flatMap((child) => [child.id, ...(child.children ?? []).map((inner) => inner.id)])
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('refuses an entry whose shared subpath a module already holds', () => {
    expect(() => foldIsomorphic(BUNDLE, PKG, [{ shared: 'queue', mirrors: mirrorsAt('/wire') }])).toThrow(/has a module at 'queue'/)
  })
})

describe('the pages of a folded bundle', () => {
  it("tells a platform's entry point from any other, with the shared subpath documenting it", () => {
    expect([mirrorPage(FOLDED, PKG, 'node/wire'), mirrorPage(FOLDED, PKG, 'browser'), mirrorPage(FOLDED, PKG, 'queue')]).toEqual([
      { shared: 'wire', runtime: 'node' },
      { shared: '', runtime: 'browser' },
      null,
    ])
  })

  it('names the shared subpath of every page under a platform root, entry points and folders alike', () => {
    expect(['browser/wire', 'node', 'browser/deep/folder', 'queue', 'browserish'].map((subpath) => sharedPlace(FOLDED, subpath))).toEqual([
      'wire',
      '',
      'deep/folder',
      null,
      null,
    ])
  })

  it("places what lies below a nested root under the roots' parent", () => {
    const nested = {
      ...BUNDLE,
      children: [
        {
          id: 1,
          name: `${PKG}/v3`,
          variant: 'declaration' as const,
          kind: ReflectionKind.Module,
          flags: {},
          mirrors: [{ runtime: 'browser', root: 'v3/browser', subpath: 'v3/browser', importPath: `${PKG}/v3/browser` }],
        },
      ],
    }
    expect([sharedPlace(nested, 'v3/browser'), sharedPlace(nested, 'v3/browser/wire')]).toEqual(['v3', 'v3/wire'])
  })

  it('tables every mirrored entry as its import path on each platform', () => {
    expect(mirrorTable(FOLDED)[0]).toEqual([
      { runtime: 'browser', importPath: `${PKG}/browser` },
      { runtime: 'node', importPath: `${PKG}/node` },
    ])
  })

  it("anchors a platform's page as the shared page it renders", () => {
    expect(pageAnchors(FOLDED, PKG, 'browser/wire')).toEqual(pageAnchors(FOLDED, PKG, 'wire'))
  })

  it('models the shared module of the package root as its root entry', () => {
    expect(entryModel(FOLDED, PKG, '')?.module.name).toBe(PKG)
  })

  it('routes a name to the deepest shared page exporting it', () => {
    const routes = symbolRoutes(FOLDED, PKG, '/docs/libraries/iso/')
    expect([routes['send'], routes['onlyBrowser'], routes['enqueue']]).toEqual([
      '/docs/libraries/iso/wire/',
      '/docs/libraries/iso/wire/',
      '/docs/libraries/iso/queue/',
    ])
  })

  it("counts each platform's module as its entry point's module", () => {
    expect(missingEntryModules(FOLDED, PKG, ['browser/wire', 'node/wire', 'queue', 'absent'])).toEqual(['absent'])
  })

  it('says whether a module has an export declared per platform', () => {
    expect(collectModules(FOLDED).map((entry) => [entry.name, hasPlatformDeclarations(entry)])).toEqual([
      [PKG, true],
      [`${PKG}/queue`, false],
      [`${PKG}/wire`, true],
    ])
  })
})

describe('the markdown of a shared page', () => {
  const markdown = renderApiReferenceMarkdown(FOLDED, { packageName: PKG, subpath: 'wire', libraryHref: '/docs/libraries/iso/' }) ?? ''

  it('says where each platform imports an isomorphic export from', () => {
    expect(markdown).toContain(
      `_Isomorphic: declared separately for each platform, imported from \`${PKG}/browser/wire\` (browser) or \`${PKG}/node/wire\` (Node.js)._`
    )
  })

  it('says which platform alone exports an exclusive one', () => {
    expect(markdown).toContain(`_Exported only from \`${PKG}/browser/wire\` (browser)._`)
  })
})

describe('runtime wording', () => {
  it('labels and names the known runtimes, and passes an unknown one through', () => {
    expect([runtimeLabel('webWorker'), runtimeName('webWorker'), runtimeLabel('deno'), runtimeName('deno')]).toEqual([
      'Web Worker',
      'web worker',
      'deno',
      'deno',
    ])
  })

  it('lists three platforms with commas', () => {
    expect(
      importPathsPhrase([...mirrorsAt(''), { runtime: 'webWorker', root: 'worker', subpath: 'worker', importPath: `${PKG}/worker` }])
    ).toBe(`\`${PKG}/browser\` (browser), \`${PKG}/node\` (Node.js) or \`${PKG}/worker\` (web worker)`)
  })
})
