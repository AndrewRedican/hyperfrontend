/**
 * Disposable libraries for the rule that holds a project file to the media its README names: a
 * publishable library whose README names two scenes besides its banner, one whose manifest
 * names no package, one without a README, and a library that is not publishable.
 *
 * @module rules/workspace/__test-utils__/readme-media-workspace
 */

import { join } from 'node:path'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createTempDir } from '@hyperfrontend/testing/fs'

/** The project file of a publishable library. */
const PUBLISHABLE = stringify({ name: 'lib-sample', projectType: 'library', targets: { build: {}, publish: {} } })

/** A README whose regions name two scenes, one of them twice. */
const README = `# @hyperfrontend/sample

<!-- hf:media start id="runtimes" scene="runtimes-sample" asset="runtimes" alt="Where it runs" -->

Runs everywhere.

<!-- hf:media end -->

<!-- hf:media start id="tour" scene="sample-tour" asset="hero" alt="A tour" -->

A tour.

<!-- hf:media end -->

<!-- hf:media start id="again" scene="runtimes-sample" asset="runtimes" alt="Where it runs, again" -->

Still everywhere.

<!-- hf:media end -->
`

/** The files of the workspace, by workspace-relative path. */
const FILES: Readonly<Record<string, string>> = {
  'hf.json': '{}',
  'named/project.json': PUBLISHABLE,
  'named/package.json': stringify({ name: '@hyperfrontend/sample' }),
  'named/README.md': README,
  'nameless/project.json': PUBLISHABLE,
  'nameless/package.json': '{}',
  'nameless/README.md': README,
  'unread/project.json': PUBLISHABLE,
  'unread/package.json': stringify({ name: '@hyperfrontend/unread' }),
  'internal/project.json': stringify({ name: 'internal-lib', projectType: 'library', targets: { build: {} } }),
  'internal/package.json': stringify({ name: '@hyperfrontend/internal' }),
  'internal/README.md': README,
}

/** The libraries of the workspace. */
export interface ReadmeMediaWorkspace {
  /** The workspace root. */
  readonly root: string
  /** The project file of the publishable library whose README names scenes. */
  readonly named: string
  /** The project file of the publishable library whose manifest names no package. */
  readonly nameless: string
  /** The project file of the publishable library without a README. */
  readonly unread: string
  /** The project file of the library that is not publishable. */
  readonly internal: string
  /** Deletes the workspace. */
  readonly remove: () => void
}

/**
 * Creates the workspace in a temporary directory.
 *
 * @returns The project files and the way to delete them
 */
export function createReadmeMediaWorkspace(): ReadmeMediaWorkspace {
  const directory = createTempDir({ prefix: 'lint-readme-media-', tree: FILES })
  const file = (library: string): string => join(directory.path, library, 'project.json')
  return {
    root: directory.path,
    named: file('named'),
    nameless: file('nameless'),
    unread: file('unread'),
    internal: file('internal'),
    remove: () => directory.remove(),
  }
}
