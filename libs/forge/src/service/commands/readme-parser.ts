import type { ReadmeParser } from '../web/markdown'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { getEnvironmentData, setEnvironmentData } from 'node:worker_threads'
import { createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { serveReadmeWorker } from '../web/readme-worker'

// context: the linter depends on the versioning package and that one on this, so this package names the linter in no manifest and finds it only when the command runs.
const PARSER_ENTRY = '@hyperfrontend/linter/helpers'

// note: The key the parser's address crosses to the worker under: a worker's module is started without the query of its URL, and without the arguments of the process.
const PARSER_KEY = 'hyperfrontend.forge.readme-parser'

/** An install that holds the parser. */
export interface FoundReadmeParser {
  /** Found. */
  readonly kind: 'found'
  /** The parser's module, as a URL. */
  readonly href: string
}

/** An install without the parser. */
export interface MissingReadmeParser {
  /** `absent` for an install without the linter, `outdated` for one whose linter is from before it exported a parser. */
  readonly kind: 'absent' | 'outdated'
}

/** What the parser's module exports, of which an older linter's lacks the one member the worker needs. */
interface ParserModule {
  /** The parser: Markdown in, its tree out. */
  readonly parseMarkdown?: ReadmeParser
}

/**
 * Finds the linter's Markdown parser as Node.js finds a package, without loading it: from a module, the command's own file, or from a
 * directory the operator named.
 *
 * @param from - The module's URL, or the directory's absolute path.
 * @param entry - The entry that exports the parser; the linter's when omitted.
 * @returns The parser's module, or why there is none.
 *
 * @example The parser of a project's install
 * ```typescript
 * findReadmeParser('/srv/forge')
 * // => { kind: 'found', href: 'file:///srv/forge/node_modules/@hyperfrontend/linter/helpers/index.cjs' }
 * ```
 */
export function findReadmeParser(from: URL | string, entry: string = PARSER_ENTRY): FoundReadmeParser | MissingReadmeParser {
  const resolver = createRequire(typeof from === 'string' ? join(from, 'forge.json') : from)
  try {
    return freeze({ kind: 'found', href: pathToFileURL(resolver.resolve(/* hf-graph: opaque */ entry)).href })
  } catch (error) {
    // how: Node.js answers this code for a package it found whose exports lack the entry, and another for a package it did not find
    return freeze({ kind: (error as NodeJS.ErrnoException).code === 'ERR_PACKAGE_PATH_NOT_EXPORTED' ? 'outdated' : 'absent' })
  }
}

/**
 * Hands the parser's address to the workers this thread starts from now on.
 *
 * @param href - The parser's module, as `findReadmeParser` answers it.
 *
 * @example A parser for the render worker
 * ```typescript
 * handReadmeParser('file:///srv/forge/node_modules/@hyperfrontend/linter/helpers/index.cjs')
 * ```
 */
export function handReadmeParser(href: string): void {
  setEnvironmentData(PARSER_KEY, href)
}

/**
 * Serves renders on the render worker with the parser whose address the main thread handed over. A module without the parser, an
 * older linter's for one, fails the worker, which the instance reports and answers with READMEs shown as text.
 *
 * @example The whole of the command on the render worker
 * ```typescript
 * if (isReadmeWorker()) await serveHandedParser()
 * ```
 */
export async function serveHandedParser(): Promise<void> {
  const { parseMarkdown } = (await import(/* hf-graph: opaque */ getEnvironmentData(PARSER_KEY) as string)) as ParserModule
  if (typeof parseMarkdown !== 'function') throw createTypeError(`${PARSER_ENTRY} exports no parseMarkdown: install a newer version of it`)
  serveReadmeWorker(parseMarkdown)
}
