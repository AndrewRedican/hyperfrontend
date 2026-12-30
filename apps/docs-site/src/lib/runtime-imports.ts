import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'

/** One platform's import path of a mirrored entry. */
export interface ImportMirror {
  /** The runtime: `browser`, `node` or `webWorker` */
  runtime: string
  /** The specifier a consumer imports the entry by on that runtime */
  importPath: string
}

/**
 * Rewrites the import paths of a code text for a runtime, leaving those inside its comments, or
 * those at the offsets `skip` names, as written.
 */
export type ImportTranslator = (text: string, runtime: string, skip?: (index: number) => boolean) => string

/** A character that continues a specifier, so a match followed or preceded by one is part of a longer path. */
const PATH_CHARACTER = /[\w@/.-]/

/** A fenced code block of markdown, its fences included. */
const FENCE = /(^|\n)(```|~~~)[^\n]*\n[\s\S]*?\n\2[^\n]*(?=\n|$)/g

/**
 * The spans of a JavaScript or TypeScript text that are comments, found outside its string
 * literals, so a `//` inside a quoted URL opens none.
 *
 * @param code - The source text to scan, whole or one code block
 * @returns Each comment's start and end offsets, the end exclusive, in order
 *
 * @example
 * ```typescript
 * commentRanges("const a = 'x//y' // note") // [[17, 24]]
 * ```
 */
export function commentRanges(code: string): [number, number][] {
  const ranges: [number, number][] = []
  let index = 0
  while (index < code.length) {
    const character = code[index] as string
    if (character === "'" || character === '"' || character === '`') {
      let end = index + 1
      while (end < code.length && code[end] !== character && !(character !== '`' && code[end] === '\n')) end += code[end] === '\\' ? 2 : 1
      index = end + 1
    } else if (code.startsWith('//', index)) {
      const end = code.indexOf('\n', index)
      ranges.push([index, end === -1 ? code.length : end])
      index = end === -1 ? code.length : end
    } else if (code.startsWith('/*', index)) {
      const end = code.indexOf('*/', index + 2)
      ranges.push([index, end === -1 ? code.length : end + 2])
      index = end === -1 ? code.length : end + 2
    } else index += 1
  }
  return ranges
}

/**
 * Whether an offset falls inside one of a text's comments.
 *
 * @param ranges - The comments, as {@link commentRanges} finds them
 * @returns The test of an offset
 */
export function insideAny(ranges: readonly (readonly [number, number])[]): (index: number) => boolean {
  return (index) => ranges.some(([start, end]) => index >= start && index < end)
}

/**
 * A translator of the import paths of a package's mirrored entries: every specifier of one
 * platform's entry point becomes the specifier of the same entry point on the runtime asked
 * for. A specifier is matched whole, so a path that only starts with one, such as a deeper
 * entry point, is left alone, and so is an entry point the runtime asked for has no counterpart
 * of. A specifier inside a comment is prose about a path rather than an import, and is kept.
 *
 * @param table - Each mirrored entry's import paths, one per platform
 * @returns The translator, which returns the text itself where nothing matches
 *
 * @example
 * ```typescript
 * const translate = importTranslator([[{ runtime: 'browser', importPath: '@s/pkg/browser' }, { runtime: 'node', importPath: '@s/pkg/node' }]])
 * translate("import { a } from '@s/pkg/browser'", 'node') // "import { a } from '@s/pkg/node'"
 * ```
 */
export function importTranslator(table: readonly (readonly ImportMirror[])[]): ImportTranslator {
  const entryOf = createMap<string, readonly ImportMirror[]>()
  for (const entry of table) for (const mirror of entry) entryOf.set(mirror.importPath, entry)
  if (entryOf.size === 0) return (text) => text
  // why: the longest first, so a specifier that another one starts is matched as itself
  const specifiers = [...entryOf.keys()].sort((a, b) => b.length - a.length)
  const continues = (character: string | undefined): boolean => character !== undefined && PATH_CHARACTER.test(character)
  return (text, runtime, skip = insideAny(commentRanges(text))) => {
    let shown = ''
    let index = 0
    while (index < text.length) {
      const specifier =
        continues(text[index - 1]) || skip(index)
          ? undefined
          : specifiers.find((candidate) => text.startsWith(candidate, index) && !continues(text[index + candidate.length]))
      if (specifier === undefined) {
        shown += text[index]
        index += 1
        continue
      }
      shown += entryOf.get(specifier)?.find((mirror) => mirror.runtime === runtime)?.importPath ?? specifier
      index += specifier.length
    }
    return shown
  }
}

/**
 * Applies a rewrite to the fenced code blocks of a markdown text alone, so the prose around them
 * keeps naming each platform's path as written.
 *
 * @param markdown - The markdown text
 * @param rewrite - The rewrite each block's text goes through, fences included
 * @returns The text with every fenced block rewritten
 *
 * @example
 * ```typescript
 * inFences('Use `a`.\n```ts\nimport a\n```', (block) => block.replace('a', 'b')) // 'Use `a`.\n```ts\nimport b\n```'
 * ```
 */
export function inFences(markdown: string, rewrite: (block: string) => string): string {
  return markdown.replace(FENCE, (block) => rewrite(block))
}
