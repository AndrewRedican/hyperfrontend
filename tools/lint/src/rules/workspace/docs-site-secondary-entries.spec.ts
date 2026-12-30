import type { ExpectedError } from '@hyperfrontend/linter/testing'
import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { testRule } from '@hyperfrontend/linter/testing'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createTempDir } from '@hyperfrontend/testing/fs'
import { CONTENT, LISTING, createSiteWorkspaces } from './__test-utils__/site-workspace.ts'
import rule from './docs-site-secondary-entries.ts'

const workspaces = createSiteWorkspaces()

/**
 * A workspace of its own holding a library with an isomorphic group, so the shared site
 * workspace stays as the other site rules read it.
 *
 * @param navigation - The text of the site's navigation module, or null for a site without one
 * @returns Its root, and how to remove it
 */
function isomorphicWorkspace(navigation: string | null): { path: string; remove: () => void } {
  return createTempDir({
    prefix: 'lint-site-isomorphic-',
    tree: {
      'hf.json': '{}',
      'libs/iso/README.md': '# iso\n',
      'libs/iso/project.json': stringify({ metadata: { isomorphic: [{ browser: './browser', node: './node' }] } }),
      'libs/iso/package.json': stringify({
        name: '@ws/iso',
        exports: {
          './browser': './src/browser/index.js',
          './node': './src/node/index.js',
          './browser/wire': './src/browser/wire/index.js',
          './node/wire': './src/node/wire/index.js',
          './package.json': './package.json',
        },
      }),
      ...fromEntries(
        ['browser', 'node', 'browser/wire', 'node/wire', 'wire'].map((subpath) => [
          `apps/docs-site/src/app/docs/libraries/iso/${subpath}/page.tsx`,
          '',
        ])
      ),
      ...(navigation === null ? {} : { 'apps/docs-site/src/lib/navigation.ts': navigation }),
    },
  })
}

const UNNAVIGATED = isomorphicWorkspace(null)
const UNLINKED = isomorphicWorkspace("export const NAV = [{ href: '/docs/libraries/iso' }]\n")
const FLAGLESS = isomorphicWorkspace(
  "export const NAV = [{ href: '/docs/libraries/iso', children: [{ slug: 'wire', href: '/docs/libraries/iso/wire' }] }]\n"
)
const FLAGGED = isomorphicWorkspace(
  "export const NAV = [{ href: '/docs/libraries/iso', children: [{ slug: 'wire', href: '/docs/libraries/iso/wire', isomorphic: true }] }]\n"
)

/** A listing of the isomorphic library alone. */
const ISOMORPHIC_LISTING = "export const LIBRARIES = [{ name: 'Iso', slug: 'iso', category: 'core', readmePath: 'libs/iso/README.md' }]\n"

/**
 * An error reported on the isomorphic library's entry of its listing.
 *
 * @param message - What the rule must report
 * @returns The error, at the entry's object
 */
function onListing(message: string): ExpectedError {
  return { message, line: 1, column: ISOMORPHIC_LISTING.indexOf('{') + 1 }
}

/**
 * An error reported on one line of the listing.
 *
 * @param line - The 1-based line of the entry
 * @param message - What the rule must report
 * @returns The error, spanning the entry's object
 */
function onEntry(line: number, message: string): ExpectedError {
  const text = LISTING.split(/\r?\n/)[line - 1] as string
  return { message, line, column: text.indexOf('{') + 1, endLine: line, endColumn: text.lastIndexOf('}') + 2 }
}

testRule(rule, {
  valid: [
    {
      name: 'isomorphic mirrors in a site without navigation',
      path: join(UNNAVIGATED.path, CONTENT),
      root: UNNAVIGATED.path,
      text: ISOMORPHIC_LISTING,
    },
    {
      name: 'isomorphic mirrors whose shared page the navigation links and marks',
      path: join(FLAGGED.path, CONTENT),
      root: FLAGGED.path,
      text: ISOMORPHIC_LISTING,
    },
    {
      name: 'a listing without readme paths',
      path: join(workspaces.full, CONTENT),
      root: workspaces.full,
      text: "export const LIBRARIES = [{ name: 'A', slug: 'a', category: 'core' }]",
    },
  ],
  invalid: [
    {
      name: 'a secondary entry missing its navigation link',
      path: join(workspaces.full, CONTENT),
      root: workspaces.full,
      text: LISTING,
      errors: [
        onEntry(
          2,
          "Library 'Alpha' secondary entrypoint './sub' is missing navigation entry 'href: '/docs/libraries/alpha/sub'' in navigation.ts"
        ),
        onEntry(
          2,
          "Library 'Alpha' secondary entrypoint './missing' is missing required page.tsx at apps/docs-site/src/app/docs/libraries/alpha/missing/page.tsx"
        ),
        onEntry(
          2,
          "Library 'Alpha' secondary entrypoint './missing' is missing navigation entry 'href: '/docs/libraries/alpha/missing'' in navigation.ts"
        ),
      ],
    },
    {
      name: 'a secondary entry missing its page in a workspace without navigation',
      path: join(workspaces.bare, CONTENT),
      root: workspaces.full,
      text: LISTING,
      errors: [],
    },
    {
      name: 'isomorphic mirrors whose shared page has no navigation link, though the package page has one',
      path: join(UNLINKED.path, CONTENT),
      root: UNLINKED.path,
      text: ISOMORPHIC_LISTING,
      errors: ['./browser/wire', './node/wire'].map((key) =>
        onListing(
          `Library 'Iso' secondary entrypoint '${key}' is missing navigation entry 'href: '/docs/libraries/iso/wire'' in navigation.ts, the shared page of its isomorphic mirrors`
        )
      ),
    },
    {
      name: 'isomorphic mirrors whose shared page the navigation links without marking it',
      path: join(FLAGLESS.path, CONTENT),
      root: FLAGLESS.path,
      text: ISOMORPHIC_LISTING,
      errors: ['./browser/wire', './node/wire'].map((key) =>
        onListing(
          `Library 'Iso' secondary entrypoint '${key}' has its shared page linked by 'href: '/docs/libraries/iso/wire'' in navigation.ts without 'isomorphic: true', which gives the entry its isomorphic icon`
        )
      ),
    },
  ],
})

describe('the disposable workspaces', () => {
  it('are removed at the end', () => {
    rmSync(workspaces.full, { recursive: true, force: true })
    rmSync(workspaces.bare, { recursive: true, force: true })
    for (const workspace of [UNNAVIGATED, UNLINKED, FLAGLESS, FLAGGED]) workspace.remove()
    expect(existsSync(workspaces.full) || existsSync(workspaces.bare)).toBe(false)
  })
})
