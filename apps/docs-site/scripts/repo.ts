import type { LineRange } from '@hyperfrontend/forge/address'
import { readFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { addressesOf } from '@hyperfrontend/forge/hosts'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { MAIN, repositoryOf, written } from '../src/lib/repository'

const WORKSPACE_ROOT = resolve(__dirname, '../../..')

/** npm repository descriptor, whose `url` carries the canonical coordinates. */
interface RepositoryField {
  /** Clone URL the repository is published under */
  url?: string
}

/** Shape of the workspace manifest fields these constants derive from. */
interface WorkspaceManifest {
  /** npm repository descriptor */
  repository?: RepositoryField
}

/**
 * Reads the canonical repository URL from the workspace manifest and normalises
 * it to a plain browsable `https://host/owner/name` form.
 *
 * The manifest spells the value as an npm clone URL
 * (`git+https://host/owner/name.git`), which no reader here wants.
 *
 * @returns Canonical repository URL without a `.git` suffix or trailing slash
 */
function readRepoUrl(): string {
  const manifestPath = join(WORKSPACE_ROOT, 'package.json')
  const manifest = parse(readFileSync(manifestPath, 'utf8')) as WorkspaceManifest
  const declared = manifest.repository?.url

  if (declared === undefined || declared === '') {
    throw createError(`Workspace manifest at ${manifestPath} declares no repository.url`)
  }

  return declared
    .replace(/^git\+/, '')
    .replace(/\.git$/, '')
    .replace(/\/$/, '')
}

/**
 * Canonical repository URL, without a trailing slash.
 *
 * Derived from the workspace manifest rather than written out here, so moving
 * the repository between accounts or organisations is a one-line change that
 * every generator and validator picks up.
 *
 * @example Composing an issues link
 * ```ts
 * const home = `${REPO_URL}`
 * ```
 */
export const REPO_URL = readRepoUrl()

/** Every address of the repository, written by its host's scheme. */
export const REPO_ADDRESSES = addressesOf(repositoryOf(REPO_URL))

/**
 * The page of a file on the main branch.
 *
 * @param path - Workspace-relative, forward slashes
 * @param lines - The lines to point at, if any
 * @returns The address
 *
 * @example Linking a source file at a line
 * ```ts
 * const source = repoFile('libs/logging/src/index.ts', { from: 1, to: null })
 * ```
 */
export function repoFile(path: string, lines?: LineRange): string {
  return written(REPO_ADDRESSES.file({ revision: MAIN, path, lines }), `the file ${path}`)
}

/**
 * The page that lists a directory on the main branch.
 *
 * @param path - Workspace-relative, forward slashes
 * @returns The address
 *
 * @example Linking a directory
 * ```ts
 * const dir = repoDirectory('apps/demos/clock')
 * ```
 */
export function repoDirectory(path: string): string {
  return written(REPO_ADDRESSES.directory({ revision: MAIN, path }), `the directory ${path}`)
}

// why: the address model escapes the braces TypeDoc reads, so the pattern is written for stand-ins that are then swapped for its placeholders
const PATH_STAND_IN = 'typedoc-source-path'
const LINE_STAND_IN = 7654321

/**
 * The pattern TypeDoc links a declaration's source with: `{path}` and `{line}` stand for its file
 * and its line on the main branch.
 *
 * @example Handing it to TypeDoc
 * ```ts
 * const args = ['--sourceLinkTemplate', SOURCE_LINK_TEMPLATE]
 * ```
 */
export const SOURCE_LINK_TEMPLATE = repoFile(PATH_STAND_IN, { from: LINE_STAND_IN, to: null })
  .split(PATH_STAND_IN)
  .join('{path}')
  .split(`${LINE_STAND_IN}`)
  .join('{line}')
