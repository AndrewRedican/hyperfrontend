import type { ChangeRecord } from './change-record'
import type { TreeStore } from './store'
import type { Tree, FileChange, WriteOptions, CreateTreeOptions, ModeType } from './types'
import { posix, resolve } from 'node:path'
import { from as arrayFrom } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { isSafePath } from '../core/fs/guard'
import { createScopedLogger } from '../core/logger'
import { normalizePath, joinPath, relativePath, isAbsolute, removeTrailingSlash, resolvePath, getDirname } from '../core/path'
import { holdsBufferedWrite, insideDeletedDirectory } from './change-record'
import { diskStore } from './store'
import { Mode } from './types'

const fsTreeLogger = /*#__PURE__*/ createScopedLogger('project-scope:vfs:tree')

/**
 * Create a file system-backed tree implementation.
 *
 * Every change is buffered in memory until `commitChanges` applies it or `rollbackChanges`
 * discards it. A commit applies the changes one by one and stops at the first failure.
 *
 * @param root - Path to the workspace root directory, resolved against the working directory when relative
 * @param options - Configuration for verbose logging
 * @returns A Tree instance
 *
 * @example Creating and using a file system tree
 * ```typescript
 * import { createFsTree, commitChanges } from '@hyperfrontend/project-scope'
 *
 * const tree = createFsTree('/workspace')
 * tree.write('src/new-file.ts', 'export const value = 42')
 * tree.delete('old-file.ts')
 * commitChanges(tree) // apply both changes to disk
 * ```
 */
export function createFsTree(root: string, options?: CreateTreeOptions): Tree {
  // why: every path the tree checks is absolute, so a relative root is resolved against the working directory first; compared as given, it would make every path read as escaping it.
  return createStoreTree(resolve(root), diskStore, options)
}

/**
 * Create a tree that buffers its changes over a store holding the files it has not changed.
 *
 * @param root - Absolute path of the tree's root
 * @param store - Where unchanged files are read from
 * @param options - Configuration for verbose logging and symlink handling
 * @returns A Tree whose reads fall through to the store
 *
 * @example Building a tree over a store
 * ```typescript
 * const tree = createStoreTree('/workspace', diskStore)
 * tree.read('package.json', 'utf-8')
 * ```
 */
export function createStoreTree(root: string, store: TreeStore, options?: CreateTreeOptions): Tree {
  const _root = removeTrailingSlash(normalizePath(root))
  const _changes: Map<string, ChangeRecord> = createMap()
  const _isVerbose = options?.verbose ?? false
  const _followSymlinks = options?.followSymlinks ?? true
  const _changesLog: string[] = []

  fsTreeLogger.debug('Creating VFS tree', { root: _root, verbose: _isVerbose, followSymlinks: _followSymlinks })

  /**
   * Normalize path to be relative from root.
   *
   * @param filePath - Path to normalize
   * @returns Normalized relative path
   * @throws {Error} if the path carries a NUL byte or traverses outside the tree root
   */
  function normalizeFilePath(filePath: string): string {
    // why: a NUL byte truncates the path inside the syscall, so a buffered write would target a file nobody validated; rejecting it here fails the call instead of the commit.
    if (!isSafePath(filePath)) {
      throw createError(`Unsafe path (NUL byte): ${filePath}`)
    }

    const normalized = isAbsolute(filePath) ? relativePath(_root, filePath) : normalizePath(filePath)

    const absoluteResolved = resolvePath(_root, normalized)
    if (!isInsideRoot(absoluteResolved)) {
      throw createError(`Path escapes tree root: ${filePath}`)
    }

    return normalized
  }

  /**
   * Get the absolute path the store is asked about.
   *
   * @param filePath - Relative path from root
   * @returns Absolute path under the root
   */
  function absolutePath(filePath: string): string {
    return joinPath(_root, normalizeFilePath(filePath))
  }

  /**
   * Log change if verbose mode enabled.
   *
   * @param type - Type of change (CREATE, UPDATE, DELETE)
   * @param path - Path of changed file
   */
  function logChange(type: string, path: string): void {
    if (_isVerbose) {
      _changesLog.push(`${type}: ${path}`)
    }
  }

  /**
   * Check if a normalized path is a symbolic link.
   *
   * @param normalPath - Already normalized path
   * @returns True if path is a symlink
   */
  function isSymlinkNormalizedPath(normalPath: string): boolean {
    return store.isSymlink(absolutePath(normalPath))
  }

  /**
   * Check whether an absolute path lies inside the tree root.
   *
   * @param absPath - Normalized absolute path
   * @returns True if the path is the root or beneath it
   */
  function isInsideRoot(absPath: string): boolean {
    return absPath === _root || absPath.startsWith(_root + posix.sep)
  }

  /**
   * Validate that every symbolic link a path passes through resolves inside the tree root.
   *
   * The path is walked one segment at a time from the root, so a link anywhere along it counts:
   * the path itself, a directory above it, or a link that another link leads to.
   *
   * @param normalPath - Already normalized path
   * @throws {Error} If a link on the path resolves outside the tree root, if followSymlinks is disabled and the path passes through a link, or if the links loop
   */
  function validateSymlink(normalPath: string): void {
    const pending = normalPath.split(posix.sep).filter((segment) => segment !== '' && segment !== '.')
    let resolved = _root
    let hops = 0

    while (pending.length > 0) {
      const candidate = joinPath(resolved, pending.shift() as string)

      if (!store.isSymlink(candidate)) {
        resolved = candidate
        continue
      }

      const linkPath = relativePath(_root, candidate)

      if (!_followSymlinks) {
        throw createError(`Cannot access symlink when followSymlinks is disabled: ${linkPath}`)
      }

      // why: the same limit the operating system applies before it reports ELOOP; past it the links form a cycle.
      if (++hops > 40) {
        throw createError(`Too many symlinks on path: ${normalPath}`)
      }

      let target: string
      try {
        target = store.readlink(candidate)
      } catch {
        throw createError(`Failed to validate symlink: ${linkPath}`)
      }

      const targetAbsolute = isAbsolute(target) ? normalizePath(target) : resolvePath(getDirname(candidate), target)

      if (!isInsideRoot(targetAbsolute)) {
        throw createError(`Symlink target escapes tree root: ${linkPath} -> ${target}`)
      }

      // why: the target may itself pass through links, so its segments are walked again from the root ahead of what remains.
      const targetPath = relativePath(_root, targetAbsolute)
      pending.unshift(...targetPath.split(posix.sep).filter((segment) => segment !== '' && segment !== '.'))
      resolved = _root
    }
  }

  /**
   * Check if path exists in the store (not considering buffered changes).
   *
   * @param normalPath - Normalized path to check
   * @returns True if the store holds it
   */
  function existsInStore(normalPath: string): boolean {
    return store.exists(absolutePath(normalPath))
  }

  /**
   * Read from the store (not considering buffered changes).
   *
   * @param normalPath - Normalized path to read
   * @returns File content or null
   */
  function readFromStore(normalPath: string): Buffer | null {
    validateSymlink(normalPath)
    return store.read(absolutePath(normalPath))
  }

  /**
   * Check whether a path is gone from the tree's view of the store: deleted itself, or inside a deleted directory.
   *
   * @param normalPath - Normalized path to check
   * @returns True if the store's copy of the path no longer counts
   */
  function isRemoved(normalPath: string): boolean {
    return _changes.get(normalPath)?.type === 'DELETE' || insideDeletedDirectory(_changes, normalPath)
  }

  const tree: Tree = {
    get root(): string {
      return _root
    },

    // lint-disable-next-line typescript/no-explicit-any
    read(filePath: string, encoding?: BufferEncoding): any {
      const normalPath = normalizeFilePath(filePath)

      const change = _changes.get(normalPath)

      if (change) {
        if (change.type === 'DELETE') {
          return null
        }

        if (change.content !== null) {
          return encoding ? change.content.toString(encoding) : change.content
        }
      }

      if (insideDeletedDirectory(_changes, normalPath)) {
        return null
      }

      const content = readFromStore(normalPath)
      if (content === null) {
        return null
      }
      return encoding ? content.toString(encoding) : content
    },

    write(filePath: string, content: Buffer | string, options?: WriteOptions): void {
      const normalPath = normalizeFilePath(filePath)
      // why: a commit writes through every link on the path, so a link anywhere along it must resolve inside the root before the change is buffered.
      validateSymlink(normalPath)
      const buffer = typeof content === 'string' ? Buffer.from(content, 'utf-8') : content
      fsTreeLogger.debug('write', { path: normalPath, size: buffer.length, mode: options?.mode ?? 'Overwrite' })

      const mode: ModeType = options?.mode ?? Mode.Overwrite

      if (mode === Mode.ExclusiveCreate && this.exists(normalPath)) {
        throw createError(`File already exists: ${normalPath}`)
      }

      if (mode === Mode.SkipIfExists && this.exists(normalPath)) {
        return
      }

      const existingChange = _changes.get(normalPath)
      // why: a file inside a deleted directory is gone once the commit removes the directory, so writing it again creates it.
      const diskExists = existsInStore(normalPath) && !insideDeletedDirectory(_changes, normalPath)

      let changeType: 'CREATE' | 'UPDATE'
      let originalContent: Buffer | null = null

      if (existingChange?.type === 'CREATE' || (!diskExists && !existingChange)) {
        changeType = 'CREATE'
      } else {
        changeType = 'UPDATE'
        originalContent = existingChange?.originalContent ?? readFromStore(normalPath)
      }

      _changes.set(normalPath, {
        type: changeType,
        content: buffer,
        originalContent,
        permissions: options?.permissions,
      })

      logChange(changeType, normalPath)
    },

    exists(filePath: string): boolean {
      const normalPath = normalizeFilePath(filePath)

      const change = _changes.get(normalPath)

      if (change && change.type !== 'DELETE') {
        return true
      }

      if (holdsBufferedWrite(_changes, normalPath)) {
        return true
      }

      return !isRemoved(normalPath) && existsInStore(normalPath)
    },

    delete(filePath: string): void {
      const normalPath = normalizeFilePath(filePath)
      fsTreeLogger.debug('delete', { path: normalPath })

      // why: the commit removes a directory with everything in it, so a write buffered beneath it would only bring a file back afterwards; a delete beneath it stays, carrying the content a diff shows as removed.
      for (const [changedPath, change] of arrayFrom(_changes)) {
        if (change.type !== 'DELETE' && changedPath.startsWith(normalPath + posix.sep)) {
          _changes.delete(changedPath)
        }
      }

      const existingChange = _changes.get(normalPath)
      if (existingChange?.type === 'CREATE') {
        _changes.delete(normalPath)
        return
      }

      if (!existsInStore(normalPath) || insideDeletedDirectory(_changes, normalPath)) {
        return
      }

      _changes.set(normalPath, {
        type: 'DELETE',
        content: null,
        originalContent: readFromStore(normalPath),
      })

      logChange('DELETE', normalPath)
    },

    rename(from: string, to: string): void {
      const content = this.read(from)

      if (content === null) {
        throw createError(`Source file not found: ${from}`)
      }

      this.write(to, content)
      this.delete(from)
    },

    isFile(filePath: string): boolean {
      const normalPath = normalizeFilePath(filePath)

      const change = _changes.get(normalPath)

      if (change) {
        return change.type !== 'DELETE'
      }

      return !insideDeletedDirectory(_changes, normalPath) && store.isFile(absolutePath(normalPath))
    },

    isDirectory(filePath: string): boolean {
      const normalPath = normalizeFilePath(filePath)
      validateSymlink(normalPath)

      if (holdsBufferedWrite(_changes, normalPath)) {
        return true
      }

      return !isRemoved(normalPath) && store.isDirectory(absolutePath(normalPath))
    },

    isSymlink(filePath: string): boolean {
      const normalPath = normalizeFilePath(filePath)
      return isSymlinkNormalizedPath(normalPath)
    },

    children(dirPath: string): string[] {
      const normalPath = normalizeFilePath(dirPath)
      validateSymlink(normalPath)

      const childSet = createSet<string>()

      const absPath = absolutePath(normalPath)
      if (!isRemoved(normalPath) && store.isDirectory(absPath)) {
        for (const name of store.list(absPath)) {
          childSet.add(name)
        }
      }

      const prefix = normalPath === '.' || normalPath === '' ? '' : normalPath + posix.sep

      // why: a child some change touches is listed by whether it exists now, which weighs every change around it in one place instead of in the order the changes were made.
      for (const changedPath of _changes.keys()) {
        if (!changedPath.startsWith(prefix)) {
          continue
        }

        const childName = changedPath.slice(prefix.length).split(posix.sep)[0]

        if (tree.exists(prefix + childName)) {
          childSet.add(childName)
        } else {
          childSet.delete(childName)
        }
      }

      return arrayFrom(childSet).sort()
    },

    listChanges(): FileChange[] {
      const changes: FileChange[] = []

      for (const [path, record] of _changes) {
        changes.push({
          path,
          type: record.type,
          content: record.content ?? undefined,
          originalContent: record.originalContent ?? undefined,
          mode: record.permissions,
        })
      }

      return changes.sort((a, b) => a.path.localeCompare(b.path))
    },

    changePermissions(filePath: string, mode: number): void {
      const normalPath = normalizeFilePath(filePath)

      if (!this.exists(normalPath)) {
        throw createError(`File not found: ${normalPath}`)
      }

      const existingChange = _changes.get(normalPath)

      if (existingChange) {
        existingChange.permissions = mode
      } else {
        const content = readFromStore(normalPath)
        _changes.set(normalPath, {
          type: 'UPDATE',
          content,
          originalContent: content,
          permissions: mode,
        })
      }

      logChange('CHMOD', normalPath)
    },

    changeFile(filePath: string, transform: (content: Buffer) => Buffer): void {
      const content = this.read(filePath)

      if (content === null) {
        throw createError(`File not found: ${filePath}`)
      }

      const newContent = transform(content)
      this.write(filePath, newContent)
    },

    clearChanges(): void {
      _changes.clear()
      _changesLog.length = 0
    },
  }

  return tree
}
