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
 * Prepares the data directory at boot: it must exist and be a directory; its subdirectories are made, `tmp/` is emptied and the children's
 * global configuration is written empty.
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
  const layout = dataLayout(root)
  for (const directory of [layout.repositories, layout.gitHome, layout.hooks, layout.tmp, layout.trash]) {
    mkdirSync(directory, { recursive: true, mode: 0o700 })
  }
  for (const entry of readdirSync(layout.tmp)) rmSync(join(layout.tmp, entry), { recursive: true, force: true })
  writeFileSync(layout.gitConfig, '', { mode: 0o600 })
  return layout
}

/**
 * Reads the directory's mark.
 *
 * @param layout - The data directory's layout.
 * @returns The mark, or `null` when the directory has none.
 */
export function readInstanceMark(layout: DataLayout): InstanceMark | null {
  let text: string
  try {
    text = readFileSync(layout.mark, 'utf8')
  } catch {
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
