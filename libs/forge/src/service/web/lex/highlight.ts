import type { Lexer } from './paint'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { escapeHtml } from '../html'
import { endingOf } from '../roles'
import { lexCode } from './code'
import { lexJson } from './json'
import { lexMarkdown } from './markdown'
import { paint } from './paint'
import { lexToml } from './toml'
import { lexYaml } from './yaml'

/** The largest file whose text is coloured, in bytes; a larger one is shown in one ink. */
export const HIGHLIGHT_BYTES = 262144

const LEXERS = /*#__PURE__*/ createMap<string, Lexer>([
  ...['ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs'].map((ending): [string, Lexer] => [ending, lexCode]),
  ...['json', 'jsonc', 'json5'].map((ending): [string, Lexer] => [ending, lexJson]),
  ...['yaml', 'yml'].map((ending): [string, Lexer] => [ending, lexYaml]),
  ['toml', lexToml],
  ...['md', 'markdown'].map((ending): [string, Lexer] => [ending, lexMarkdown]),
])

/**
 * Writes a file's text as lines of HTML: coloured for TypeScript and JavaScript, JSON, YAML, TOML and Markdown, by the ending of the
 * file's name, and in one ink for every other file and for one past 262,144 bytes.
 *
 * @param name - The file's name.
 * @param text - The file's text.
 * @returns The lines, each escaped, without their line ends; a text that ends with a line end has no line after it.
 *
 * @example A line of JSON
 * ```typescript
 * highlight('package.json', '{"name": "widgets"}\n')
 * // => ['{<span class="d">&quot;name&quot;</span>: <span class="s">&quot;widgets&quot;</span>}']
 * ```
 */
export function highlight(name: string, text: string): string[] {
  const lexer = text.length > HIGHLIGHT_BYTES ? undefined : LEXERS.get(endingOf(name))
  const lines = lexer === undefined ? text.split(/\r?\n/).map((line) => escapeHtml(line)) : paint(text, lexer(text))
  // how: a file that ends with a line feed has no line after it
  return lines.length > 1 && lines[lines.length - 1] === '' ? lines.slice(0, -1) : lines
}
