/**
 * Every secondary entry a listed library's manifest exports has its page and its navigation link
 * on the documentation site.
 *
 * @module rules/workspace/docs-site-secondary-entries
 */

import type { Node } from '@hyperfrontend/linter'
import { existsSync } from 'node:fs'
import { join, posix } from 'node:path'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { defineRule } from '@hyperfrontend/linter'
import { readPackageFile } from '@hyperfrontend/workspace/lint'
import { navigationLink, pagesDirectory, readSiteFile, siteListingListeners } from './shared/docs-site.ts'
import { isomorphicGroups } from './shared/isomorphic.ts'

export default defineRule<undefined, Node>({
  id: 'workspace/docs-site-secondary-entries',
  language: 'code',
  fixable: false,
  create(context) {
    return siteListingListeners(context, ({ root, entries }) => {
      const navigation = readSiteFile(root, 'apps/docs-site/src/lib/navigation.ts')
      for (const entry of entries) {
        if (entry.readmePath === null) continue
        const libraryRoot = join(root, posix.dirname(entry.readmePath))
        const exports = readPackageFile(libraryRoot)?.exports
        if (exports === null || typeof exports !== 'object') continue
        // why: the site documents a platform's entry point of a mirrored entry on the shared page, which the navigation links instead
        const sharedOf = createMap(
          isomorphicGroups(libraryRoot).flatMap(({ entries: mirrored }) =>
            mirrored.flatMap(({ shared, mirrors }) => mirrors.map(({ subpath }) => [subpath, shared] as const))
          )
        )
        for (const key of keys(exports as Record<string, unknown>)) {
          if (key === '.' || key === './package.json' || !key.startsWith('./') || key.includes('*')) continue
          const subpath = key.slice(2)
          const label = `Library '${entry.name}' secondary entrypoint './${subpath}'`
          const report = (message: string): void =>
            context.report({ start: entry.node.start, end: entry.node.end, message: `${label} ${message}` })
          const page = posix.join(pagesDirectory(entry), subpath, 'page.tsx')
          if (!existsSync(join(root, page))) report(`is missing required page.tsx at ${page}`)
          const shared = sharedOf.get(key)
          const link = navigationLink(entry, shared === undefined ? subpath : shared === '.' ? '' : shared.slice(2))
          if (navigation === null) continue
          if (!navigation.includes(link)) {
            report(
              `is missing navigation entry '${link}' in navigation.ts${shared === undefined ? '' : ', the shared page of its isomorphic mirrors'}`
            )
          } else if (shared !== undefined && shared !== '.' && !navigation.includes(`${link}, isomorphic: true`)) {
            report(
              `has its shared page linked by '${link}' in navigation.ts without 'isomorphic: true', which gives the entry its isomorphic icon`
            )
          }
        }
      }
    })
  },
})
