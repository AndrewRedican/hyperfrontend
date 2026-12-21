import { existsSync, readFileSync } from 'node:fs'
import { builtinModules } from 'node:module'
import { dirname, join } from 'node:path'
import { describe, expect, it } from '@hyperfrontend/testing'

// note: The package's sources, and the entry whose reach is checked.
const SOURCES = join(import.meta.dirname, '..')
const ENTRY = join(import.meta.dirname, 'index.ts')

// note: The globals only Node.js gives a module, which an import scan alone would miss.
const NODE_GLOBALS = /(?<![\w$.])(Buffer|process|require)(?![\w$])/g

// note: The source of an import or a re-export: after `from`, or after `import` for one with no bindings or one at run time.
const SPECIFIER = /(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"]+)['"]/g

// note: A character after which a slash starts a regular expression rather than a division.
const BEFORE_REGEX = /[(,=:[!&|?{};+\-*%<>~^]/

/** A source without its comments: once with its texts, for the imports, and once with every text blanked, for the globals. */
interface Code {
  /** The code and its texts. */
  readonly withTexts: string
  /** The code alone. */
  readonly bare: string
}

// how: Finds where a quoted text ends, past its escapes.
function endOfText(source: string, start: number, quote: string): number {
  let index = start + 1
  while (index < source.length && source[index] !== quote) index += source[index] === '\\' ? 2 : 1
  return index + 1
}

// how: Finds where a regular expression ends, past its escapes, its character classes and its flags.
function endOfRegex(source: string, start: number): number {
  let index = start + 1
  let inClass = false
  while (index < source.length && (inClass || source[index] !== '/')) {
    if (source[index] === '\\') index += 1
    else if (source[index] === '[') inClass = true
    else if (source[index] === ']') inClass = false
    index += 1
  }
  index += 1
  while (index < source.length && /[a-z]/.test(source[index] as string)) index += 1
  return index
}

// how: Finds where the text of a template ends: at its closing backtick, or at a `${` that opens code.
function endOfTemplateText(source: string, start: number): { readonly end: number; readonly opensCode: boolean } {
  let index = start
  while (index < source.length) {
    if (source[index] === '\\') index += 2
    else if (source[index] === '`') return { end: index + 1, opensCode: false }
    else if (source[index] === '$' && source[index + 1] === '{') return { end: index + 2, opensCode: true }
    else index += 1
  }
  return { end: index, opensCode: false }
}

// how: Splits a TypeScript source into its code and its texts, leaving its comments out.
function codeOf(source: string): Code {
  let withTexts = ''
  let bare = ''
  let previous = ''
  let depth = 0
  const templates: number[] = []
  let index = 0
  const text = (end: number): void => {
    withTexts += source.slice(index, end)
    bare += ' '
    previous = 'a'
    index = end
  }
  const template = (from: number): void => {
    const { end, opensCode } = endOfTemplateText(source, from)
    if (opensCode) templates.push(depth)
    text(end)
  }
  while (index < source.length) {
    const character = source[index] as string
    const next = source[index + 1]
    if (character === '/' && next === '/') index = source.indexOf('\n', index) === -1 ? source.length : source.indexOf('\n', index)
    else if (character === '/' && next === '*') index = source.indexOf('*/', index + 2) + 2
    else if (character === "'" || character === '"') text(endOfText(source, index, character))
    else if (character === '`') template(index + 1)
    else if (character === '/' && (previous === '' || BEFORE_REGEX.test(previous))) text(endOfRegex(source, index))
    else if (character === '}' && templates.length > 0 && templates[templates.length - 1] === depth) {
      templates.pop()
      template(index + 1)
    } else {
      depth += character === '{' ? 1 : character === '}' ? -1 : 0
      withTexts += character
      bare += character
      if (!/\s/.test(character)) previous = character
      index += 1
    }
  }
  return { withTexts, bare }
}

// how: Resolves a relative specifier to the file it names: a module beside it, or a directory's index.
function resolve(from: string, specifier: string): string {
  const base = join(dirname(from), specifier)
  return existsSync(`${base}.ts`) ? `${base}.ts` : join(base, 'index.ts')
}

// how: Every file the entry reaches through relative imports and re-exports, type-only ones included, each with its code.
function reach(entry: string): ReadonlyMap<string, Code> {
  const reached = new Map<string, Code>()
  const pending = [entry]
  while (pending.length > 0) {
    const file = pending.pop() as string
    if (reached.has(file)) continue
    const code = codeOf(readFileSync(file, 'utf8'))
    reached.set(file, code)
    for (const [, specifier] of code.withTexts.matchAll(SPECIFIER)) {
      if ((specifier as string).startsWith('.')) pending.push(resolve(file, specifier as string))
    }
  }
  return reached
}

// how: The specifiers of a file's imports that name a Node.js built-in.
function builtinsIn(code: Code): string[] {
  return [...code.withTexts.matchAll(SPECIFIER)]
    .map(([, specifier]) => specifier as string)
    .filter((specifier) => specifier.startsWith('node:') || builtinModules.includes(specifier))
}

// how: The Node.js globals a file's code names.
function globalsIn(code: Code): string[] {
  return [...code.bare.matchAll(NODE_GLOBALS)].map(([name]) => name)
}

const REACHED = reach(ENTRY)

describe('/any-host runs wherever JavaScript does', () => {
  it('reaches the files of every member, Forge reader and push event check among them', () => {
    expect([...REACHED.keys()]).toEqual(
      expect.arrayContaining([
        join(SOURCES, 'any-host', 'change-requests-of.ts'),
        join(SOURCES, 'any-host', 'webhook.ts'),
        join(SOURCES, 'forge', 'event.ts'),
        join(SOURCES, 'forge', 'push-event-check.ts'),
        join(SOURCES, 'ci-host.ts'),
      ])
    )
  })

  it('imports no Node.js built-in in any file it reaches', () => {
    expect([...REACHED].flatMap(([file, code]) => builtinsIn(code).map((specifier) => `${file}: ${specifier}`))).toEqual([])
  })

  it("never reaches Forge's signature check, which needs node:crypto", () => {
    expect([...REACHED.keys()]).not.toContain(join(SOURCES, 'forge', 'push-event.ts'))
  })

  it('names no global only Node.js gives in any file it reaches', () => {
    expect([...REACHED].flatMap(([file, code]) => globalsIn(code).map((name) => `${file}: ${name}`))).toEqual([])
  })

  it("finds the built-in Forge's signature check imports", () => {
    expect(builtinsIn(codeOf(readFileSync(join(SOURCES, 'forge', 'push-event.ts'), 'utf8')))).toEqual(['node:crypto'])
  })

  it("finds the global in Forge's signature check, which an import scan alone would miss", () => {
    expect(globalsIn(codeOf(readFileSync(join(SOURCES, 'forge', 'push-event.ts'), 'utf8')))).toEqual(['Buffer'])
  })
})
