import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { EDGE_RULE_LIMIT, edgeHeaders, MARKDOWN_CONTENT_TYPE, STANDING_RULES } from './edge-headers'

/**
 * Markdown paths, each distinct.
 *
 * @param count - How many
 * @returns One path for each, as an export would name its Markdown files
 */
const markdownPaths = (count: number): string[] => Array.from({ length: count }, (_, index) => `/docs/page-${index}.md`)

describe('MARKDOWN_CONTENT_TYPE', () => {
  it('is the content type next.config.js states for the local server', () => {
    expect(readFileSync(resolve(__dirname, '../../next.config.js'), 'utf8')).toContain(
      `const MARKDOWN_CONTENT_TYPE = '${MARKDOWN_CONTENT_TYPE}'`
    )
  })
})

describe('edgeHeaders', () => {
  it('writes the standing rules alone for an export without Markdown', () => {
    expect(edgeHeaders([])).toBe(
      [
        '/*',
        '  X-Content-Type-Options: nosniff',
        '  X-Frame-Options: DENY',
        "  Content-Security-Policy: frame-ancestors 'none'",
        '  X-XSS-Protection: 1; mode=block',
        '  Access-Control-Allow-Origin: *',
        '',
        '/_next/static/*',
        '  Cache-Control: public, max-age=31536000, immutable',
        '',
        '/video/*',
        '  Cross-Origin-Resource-Policy: cross-origin',
        '',
      ].join('\n')
    )
  })

  it('names each Markdown file in a rule of its own, by path', () => {
    expect(edgeHeaders(['/llms-full.md', '/docs/quick-start.md']).split('\n\n').slice(STANDING_RULES.length)).toEqual([
      `/docs/quick-start.md\n  Content-Type: ${MARKDOWN_CONTENT_TYPE}`,
      `/llms-full.md\n  Content-Type: ${MARKDOWN_CONTENT_TYPE}\n`,
    ])
  })

  it('leaves the paths it was given in the order it was given them', () => {
    const paths = ['/b.md', '/a.md']
    edgeHeaders(paths)
    expect(paths).toEqual(['/b.md', '/a.md'])
  })

  it('writes as many rules as the edge reads from one file', () => {
    expect(edgeHeaders(markdownPaths(EDGE_RULE_LIMIT - STANDING_RULES.length)).split('\n\n')).toHaveLength(EDGE_RULE_LIMIT)
  })

  it('refuses one rule more than the edge reads, saying how many are for Markdown', () => {
    expect(() => edgeHeaders(markdownPaths(EDGE_RULE_LIMIT - STANDING_RULES.length + 1))).toThrow(
      `The export needs ${EDGE_RULE_LIMIT + 1} header rules, ${EDGE_RULE_LIMIT - STANDING_RULES.length + 1} of them for its Markdown files, and the edge reads ${EDGE_RULE_LIMIT} from one _headers file.`
    )
  })
})
