/**
 * Where the workspace holds code to what a consumer's bundler can drop: the block that turns on
 * `require-pure-annotation` for the sources a publishable library ships. A bundler other than
 * rollup keeps an unannotated call that builds a module-level value, so one import from a
 * published entry would carry what it never uses. Applications, tools and internal libraries are
 * bundled by nobody else and are not checked. A lint process runs from its project's root, the
 * directory the configuration's globs are relative to, so the project is the working directory.
 *
 * @module config/published-sources
 */

import type { ConfigBlock } from '@hyperfrontend/linter'
import { isPublishableLibrary } from '@hyperfrontend/workspace/lint'

/**
 * The blocks for one project.
 *
 * @param project - The project's root, absolute
 * @returns The block that turns the rule on for a publishable library's sources, and nothing for any other project
 */
export function publishedSources(project: string): ConfigBlock[] {
  if (!isPublishableLibrary(project)) return []
  return [
    {
      files: ['src/**/*.{ts,tsx}'],
      // why: a spec, and a module only specs import, is never in the published build
      ignores: ['**/*.spec.{ts,tsx}', '**/__test-utils__/**', '**/test.setup.ts', '**/mocks.ts', '**/test-fixtures.ts', '**/*.assert.ts'],
      rules: { 'require-pure-annotation': 'error' },
    },
  ]
}
