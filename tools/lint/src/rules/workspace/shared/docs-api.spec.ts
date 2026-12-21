import type { DocsSymbol } from './docs-api.ts'
import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createDocsWorkspace } from '../__test-utils__/docs-workspace.ts'
import { listSources, readDeclarations, readSymbols } from './docs-api.ts'

const root = createDocsWorkspace()
const alpha = join(root, 'libs/alpha/src')
const boundary = join(root, 'libs/alpha')
const symbols = readSymbols(join(alpha, 'index.ts'), boundary)

/**
 * A symbol of the alpha entry, compactly.
 *
 * @param name - The symbol
 * @returns Its kind, members, properties and methods, and whether a base outside the package leaves them open
 */
function described(name: string): string {
  const symbol = symbols.get(name) as DocsSymbol
  return `${symbol.kind} [${symbol.members.join(',')}] [${symbol.properties.join(',')}] [${symbol.methods.join(',')}]${symbol.open ? ' open' : ''}`
}

describe('readSymbols', () => {
  it('lists the names the entry exports, through star and named re-exports', () => {
    expect([...symbols.keys()].sort()).toEqual(
      [
        'thing',
        'sharedName',
        'aliased',
        'plain',
        'quotedName',
        'hidden',
        'config',
        'literal',
        'nothing',
        'main',
        'declared',
        'Shape',
        'Union',
        'Color',
        'Widget',
        'createWidget',
        'shape',
        'Other',
        'Child',
        'Loop',
        'Framed',
        'Borrowed',
        'Grandchild',
        'Qualified',
        'Aliased',
        'Defaulted',
        'Missing',
        'Nameless',
        'Special',
        'Mixed',
      ].sort()
    )
  })

  it('reads an interface, anchoring its method signatures as methods and the rest as properties', () => {
    expect(described('Shape')).toBe('interface [width,area,resize,onDone,label,2] [width,onDone,label,2] [area,resize]')
  })

  it('reads a type alias of unions, intersections and literal types', () => {
    expect(described('Union')).toBe('type [left,right,tag,inner,other] [] []')
  })

  it('reads an enum with its string values', () => {
    expect(described('Color')).toBe('enum [Red,red,Blue,Quoted] [] []')
  })

  it('reads a class, leaving out private members and the constructor', () => {
    expect(described('Widget')).toBe(
      'class [size,run,handler,typed,legacy,guarded,count,value,ping] [size,typed,legacy,guarded,count,value] [run,handler,ping]'
    )
  })

  it('anchors an accessor as a property and a property holding a function expression as a property', () => {
    const widget = symbols.get('Widget') as DocsSymbol
    expect({
      properties: widget.properties.filter((name) => name === 'value' || name === 'legacy'),
      legacyMethod: widget.methods.includes('legacy'),
    }).toEqual({
      properties: ['legacy', 'value'],
      legacyMethod: false,
    })
  })

  it('reads the members a type inherits from bases declared in the package, its own taking precedence', () => {
    expect([described('Child'), described('Special')]).toEqual([
      'interface [own,shared,parentProp,grandMethod] [parentProp] [own,shared,grandMethod]',
      'class [extra,inherited] [extra] [inherited]',
    ])
  })

  it('cuts an inheritance cycle where it closes', () => {
    expect(described('Loop')).toBe('interface [first,second] [first,second] []')
  })

  it('leaves a type open when a base is not a class or interface the package declares', () => {
    expect(
      ['Framed', 'Borrowed', 'Grandchild', 'Qualified', 'Aliased', 'Defaulted', 'Missing', 'Nameless', 'Mixed'].map(described)
    ).toEqual([
      'interface [framed] [framed] [] open',
      'interface [borrowed] [borrowed] [] open',
      'interface [grand,framed] [grand,framed] [] open',
      'interface [] [] [] open',
      'interface [] [] [] open',
      'interface [] [] [] open',
      'interface [] [] [] open',
      'interface [] [] [] open',
      'class [] [] [] open',
    ])
  })

  it('reads a variable initialised with an object literal through a call or an assertion', () => {
    expect([described('config'), described('literal'), described('shape')]).toEqual([
      'variable [mode,fast,method,key,size,v] [] []',
      'variable [a] [] []',
      'variable [] [] []',
    ])
  })

  it('reads functions, declared functions and re-exported variables', () => {
    expect([described('main'), described('declared'), described('aliased'), described('nothing')]).toEqual([
      'function [] [] []',
      'function [] [] []',
      'variable [] [] []',
      'variable [] [] []',
    ])
  })

  it('leaves a name exported without a source unknown', () => {
    expect(described('hidden')).toBe('unknown [] [] []')
  })

  it('reads nothing from a missing or broken file', () => {
    expect([readSymbols(join(alpha, 'missing.ts'), boundary).size, readSymbols(join(alpha, 'broken.ts'), boundary).size]).toEqual([0, 0])
  })
})

describe('listSources', () => {
  it('lists the sources, leaving out tests, fixtures, hidden directories and other extensions', () => {
    const sources = listSources(alpha).map((file) => file.slice(alpha.length + 1))
    expect(sources.filter((file) => /spec|__fixtures__|hidden|tsx/.test(file))).toEqual([])
  })

  it('lists nothing for a missing directory', () => {
    expect(listSources(join(root, 'nowhere'))).toEqual([])
  })
})

describe('readDeclarations', () => {
  it('maps each declaration other than a variable to its files', () => {
    const declarations = readDeclarations(listSources(alpha))
    expect([declarations.get('onlyHere'), declarations.get('twice')?.length, declarations.has('variableOnly')]).toEqual([
      [join(alpha, 'local.ts')],
      2,
      false,
    ])
  })
})

describe('the disposable workspace', () => {
  it('is removed at the end', () => {
    rmSync(root, { recursive: true, force: true })
    expect(existsSync(root)).toBe(false)
  })
})
