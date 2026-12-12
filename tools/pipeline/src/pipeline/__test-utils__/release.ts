/**
 * The fixture workspace with three more publishable libraries, for the specs of what a run
 * publishes: `lib-gamma` depends on `lib-beta`, which depends on `lib-alpha` as a peer, so the
 * three publish in a line; `lib-delta` and `lib-epsilon` depend on nothing and nothing depends on
 * them.
 *
 * @module pipeline/__test-utils__/release
 */

import type { FileTree } from '@hyperfrontend/testing/fs'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { PIPELINE_WORKSPACE } from './workspace'

/**
 * The files of a publishable library.
 *
 * @param name - The library's short name
 * @param dependencies - The packages its manifest depends on
 * @returns The manifest, the project file and the entry
 */
function library(name: string, dependencies: Readonly<Record<string, string>> = {}): FileTree {
  const targets = { build: {}, test: {}, typecheck: {}, lint: {}, publish: {} }
  return {
    [`libs/${name}/package.json`]: `${stringify({ name: `@fixture/${name}`, version: '1.0.0', dependencies, exports: { '.': './src/index.js' } }, null, 2)}\n`,
    [`libs/${name}/project.json`]: `${stringify({ name: `lib-${name}`, projectType: 'library', targets }, null, 2)}\n`,
    [`libs/${name}/src/index.ts`]: `export const ${name} = 1\n`,
  }
}

/** The fixture tree with the three libraries. */
export const RELEASE_WORKSPACE: FileTree = freeze({
  ...PIPELINE_WORKSPACE,
  ...library('gamma', { '@fixture/beta': '2.0.0' }),
  ...library('delta'),
  ...library('epsilon'),
})
