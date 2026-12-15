/* lint-disable workspace/lib-require-jsdoc-example */
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createError, createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { freeze, hasOwn, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** Where everything of an instance lives under its data directory. */
export interface DataLayout {
  /** The data directory itself. */
  readonly root: string
  /** One bare repository per id. */
  readonly repositories: string
  /** The children's home: an empty global configuration and an empty hooks directory. */
  readonly gitHome: string
  /** The children's global configuration, an empty file. */
  readonly gitConfig: string
  /** The hooks directory every child is pointed at, which holds nothing. */
  readonly hooks: string
  /** Repositories being created, bundles being uploaded, restore staging; emptied at boot. */
  readonly tmp: string
  /** Deleted repositories, until their days are up. */
  readonly trash: string
  /** The file that binds the directory to its tenant and its stores. */
  readonly mark: string
  /** The file a restore writes before anything else and removes after everything else: while it is there, the directory is not a whole instance. */
  readonly incomplete: string
}

/** What `instance.json` holds: the tenant and the instance id the directory belongs to. */
export interface InstanceMark {
  /** The tenant of the instance's data. */
  readonly tenant: string
  /** The instance's id, which the stores hold too: 32 lower-case hexadecimal characters. */
  readonly instance: string
}

const INSTANCE_ID = /^[0-9a-f]{32}$/

/**
 * Lays out an instance's data directory.
 *
 * @param root - The data directory.
 * @returns Every path under it.
 */
export function dataLayout(root: string): DataLayout {
  const gitHome = join(root, 'git-home')
  return freeze({
    root,
    repositories: join(root, 'repositories'),
    gitHome,
    gitConfig: join(gitHome, 'gitconfig'),
    hooks: join(gitHome, 'hooks'),
    tmp: join(root, 'tmp'),
    trash: join(root, 'trash'),
    mark: join(root, 'instance.json'),
    incomplete: join(root, 'restore-incomplete'),
  })
}

/**
 * Answers the directory of a repository.
 *
 * @param layout - The data directory's layout.
 * @param id - The repository's immutable id, 32 hexadecimal characters.
 * @returns The path of its bare repository, `<data>/repositories/<id>.git`.
 */
export function repositoryDirectory(layout: DataLayout, id: string): string {
  return join(layout.repositories, `${id}.git`)
}

/**
 * Marks a directory as one a restore is writing into. It is the first file a restore writes.
 *
 * @param layout - The target's layout, whose root exists.
 */
export function markRestoring(layout: DataLayout): void {
  writeFileSync(layout.incomplete, 'A restore began to write into this directory and has not finished.\n', { flag: 'wx', mode: 0o600 })
}

/**
 * Removes the mark of a running restore. It is the last thing a restore does, when the directory is whole, or is empty again but for it.
 *
 * @param layout - The target's layout.
 */
export function unmarkRestoring(layout: DataLayout): void {
  rmSync(layout.incomplete, { force: true })
}

/**
 * Tells whether a restore began in a directory and did not finish: it still runs, or its process ended first. One whose process ended
 * between its last write and the removal of the mark reads as unfinished too, since nothing tells the two apart.
 *
 * @param layout - The data directory's layout.
 * @returns `true` while the directory has the mark of a running restore.
 */
export function isRestoring(layout: DataLayout): boolean {
  return statSync(layout.incomplete, { throwIfNoEntry: false }) !== undefined
}

/**
 * Makes what a data directory holds: its subdirectories, an empty `tmp/`, and the children's global configuration, written empty.
 *
 * @param root - The data directory, which exists.
 * @returns The paths of the directory and of everything under it.
 */
export function layDataDirectory(root: string): DataLayout {
  const layout = dataLayout(root)
  for (const directory of [layout.repositories, layout.gitHome, layout.hooks, layout.tmp, layout.trash]) {
    mkdirSync(directory, { recursive: true, mode: 0o700 })
  }
  for (const entry of readdirSync(layout.tmp)) rmSync(join(layout.tmp, entry), { recursive: true, force: true })
  writeFileSync(layout.gitConfig, '', { mode: 0o600 })
  return layout
}

/**
 * Prepares the data directory at boot: it must exist, be a directory and hold no unfinished restore; then what it holds is made.
 *
 * @param root - The data directory, as `FORGE_DATA_DIR` names it.
 * @returns The paths of the directory and of everything under it.
 */
export function prepareDataDirectory(root: string): DataLayout {
  const isDirectory = (() => {
    try {
      return statSync(root).isDirectory()
    } catch {
      return false
    }
  })()
  if (!isDirectory) throw createTypeError('FORGE_DATA_DIR must name an existing directory.')
  if (isRestoring(dataLayout(root))) {
    throw createError(
      'FORGE_DATA_DIR holds a restore that has not finished: if none is running, restore the set again, into an empty directory'
    )
  }
  return layDataDirectory(root)
}

/**
 * Reads the directory's mark. Only an absent file is no mark: one that cannot be read fails the read, since a directory taken for an
 * unmarked one is bound to whatever stores it is started with.
 *
 * @param layout - The data directory's layout.
 * @returns The mark, or `null` when the directory has none.
 */
export function readInstanceMark(layout: DataLayout): InstanceMark | null {
  let text: string
  try {
    text = readFileSync(layout.mark, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    return null
  }
  const value = (() => {
    try {
      return parse(text) as unknown
    } catch {
      return null
    }
  })()
  const known = ['schema', 'tenant', 'instance']
  if (
    typeof value !== 'object' ||
    value === null ||
    keys(value).length !== known.length ||
    !known.every((name) => hasOwn(value, name)) ||
    (value as Record<string, unknown>)['schema'] !== 1 ||
    typeof (value as Record<string, unknown>)['tenant'] !== 'string' ||
    !INSTANCE_ID.test(String((value as Record<string, unknown>)['instance']))
  ) {
    throw createError(`${layout.mark} is not the mark of a Forge instance.`)
  }
  const { tenant, instance } = value as unknown as InstanceMark
  return freeze({ tenant, instance })
}

/**
 * Writes the directory's mark.
 *
 * @param layout - The data directory's layout.
 * @param mark - The tenant and the instance id.
 */
export function writeInstanceMark(layout: DataLayout, mark: InstanceMark): void {
  writeFileSync(layout.mark, `${stringify({ schema: 1, tenant: mark.tenant, instance: mark.instance })}\n`, { mode: 0o600 })
}
