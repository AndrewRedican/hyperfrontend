import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { entries, freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/**
 * Content type the deployed site answers for the machine-readable counterpart
 * of every documentation page, the same one `next.config.js` states for the
 * local server and for the reason written there.
 */
export const MARKDOWN_CONTENT_TYPE = 'text/plain; charset=utf-8'

/** How many rules Railway reads from one `_headers` file. */
export const EDGE_RULE_LIMIT = 2048

/** One rule of the `_headers` file: a path pattern and the headers its answers gain. */
export interface EdgeHeaderRule {
  /** The path, exact or ending in `*` */
  readonly path: string
  /** The headers, by name */
  readonly headers: Readonly<Record<string, string>>
}

/**
 * The rules that hold whatever the export contains.
 *
 * The edge adds up the rules of every pattern a path matches, so a file under
 * `/video/` is answered with the headers of `/*` and its own.
 */
export const STANDING_RULES = freeze<readonly EdgeHeaderRule[]>([
  {
    path: '/*',
    headers: {
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "frame-ancestors 'none'",
      'X-XSS-Protection': '1; mode=block',
      // why: every page has a Markdown counterpart meant to be fetched by scripts and agents from any origin, and nothing the site serves is private
      'Access-Control-Allow-Origin': '*',
    },
  },
  {
    // why: every file under this path carries its content hash in its name, so a copy never goes stale
    path: '/_next/static/*',
    headers: { 'Cache-Control': 'public, max-age=31536000, immutable' },
  },
  {
    path: '/video/*',
    headers: { 'Cross-Origin-Resource-Policy': 'cross-origin' },
  },
])

/**
 * Write the `_headers` file of an export: the standing rules, then one rule
 * for each Markdown file.
 *
 * The edge sets a content type only through a rule for one exact path, and no
 * pattern with a suffix matches, so every Markdown file is named.
 *
 * @param markdownPaths - URL path of every Markdown file in the export, each starting with `/`
 * @returns The file's text
 * @throws {Error} When the rules outnumber what the edge reads from one file
 *
 * @example The file of an export holding one Markdown page
 * ```ts
 * edgeHeaders(['/docs/quick-start.md'])
 * // '/*\n  X-Content-Type-Options: nosniff\n  …\n\n/docs/quick-start.md\n  Content-Type: text/plain; charset=utf-8\n'
 * ```
 */
export function edgeHeaders(markdownPaths: readonly string[]): string {
  const rules: EdgeHeaderRule[] = [
    ...STANDING_RULES,
    ...[...markdownPaths].sort().map((path) => ({ path, headers: { 'Content-Type': MARKDOWN_CONTENT_TYPE } })),
  ]
  if (rules.length > EDGE_RULE_LIMIT) {
    throw createError(
      `The export needs ${rules.length} header rules, ${markdownPaths.length} of them for its Markdown files, and the edge reads ${EDGE_RULE_LIMIT} from one _headers file.`
    )
  }
  return `${rules
    .map((rule) => [rule.path, ...entries(rule.headers).map(([name, value]) => `  ${name}: ${value}`)].join('\n'))
    .join('\n\n')}\n`
}
