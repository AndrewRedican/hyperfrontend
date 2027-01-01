import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { extractMarkdownSections } from '@/lib/slug'
import { describe, expect, it } from 'vitest'
import { repositoryAt } from '@hyperfrontend/forge/hosts'
import { EXAMPLE_REMOTES, SENDS, SERVES, TRY_IT_ANCHOR } from './forge-content'

/** The package README the overview page renders. */
const README = readFileSync(resolve(process.cwd(), '../../libs/forge/README.md'), 'utf-8')

/** The README of each Forge entry point a duty links to, by its route. */
const ENTRY_READMES: Readonly<Record<string, string>> = {
  '/docs/libraries/forge/service/': '../../libs/forge/src/service/README.md',
  '/docs/libraries/forge/forge/': '../../libs/forge/src/forge/README.md',
}

/** Where the guides the duties link to are written. */
const GUIDES_DIR = resolve(process.cwd(), 'content/guides')

/**
 * Whether a duty's link opens documentation that exists: a guide that is
 * written, or an entry point's page with the section the anchor names.
 *
 * @param href - The duty's link
 * @returns True when the destination exists
 */
function documented(href: string): boolean {
  const [route, anchor] = href.split('#')
  const guide = /^\/docs\/guides\/([^/]+)\/$/.exec(route)
  if (guide !== null) return existsSync(resolve(GUIDES_DIR, guide[1], 'guide.md'))
  const readme = ENTRY_READMES[route]
  if (readme === undefined) return false
  if (anchor === undefined) return true
  return extractMarkdownSections(readFileSync(resolve(process.cwd(), readme), 'utf-8')).some((section) => section.anchor === anchor)
}

describe('the Forge page content', () => {
  it('sends "Try it on your machine" to a section the package overview has', () => {
    expect(extractMarkdownSections(README).map((section) => section.anchor)).toContain(TRY_IT_ANCHOR)
  })

  it('computes its link example only for remotes the hosts entry recognises', () => {
    expect(EXAMPLE_REMOTES.filter((remote) => repositoryAt(remote) === null)).toEqual([])
  })

  it.each([...SERVES, ...SENDS].map((duty) => [duty.title, duty.href]))('links %s to documentation that exists: %s', (_title, href) => {
    expect(documented(href)).toBe(true)
  })
})
