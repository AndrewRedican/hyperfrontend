import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { commitChanges } from './commit'
import { createFsTree } from './fs-tree'
import { createMemoryTree } from './memory-tree'

const FILES = { 'src/a.ts': 'a', 'src/b/c.ts': 'c', 'keep.ts': 'k' }

/**
 * Builds a memory tree over FILES with its `src` directory deleted.
 *
 * @returns The tree, with one buffered delete
 */
function treeWithSrcDeleted() {
  const tree = createMemoryTree(FILES)
  tree.delete('src')
  return tree
}

describe('vfs/FsTree - a deleted directory', () => {
  describe('reads after the delete', () => {
    it('reports a file inside it as absent', () => {
      expect(treeWithSrcDeleted().exists('src/b/c.ts')).toBe(false)
    })

    it('reads a file inside it as null', () => {
      expect(treeWithSrcDeleted().read('src/a.ts')).toBeNull()
    })

    it('reports a file inside it as no file', () => {
      expect(treeWithSrcDeleted().isFile('src/a.ts')).toBe(false)
    })

    it('reports the directory itself as no directory', () => {
      expect(treeWithSrcDeleted().isDirectory('src')).toBe(false)
    })

    it('lists no children for it', () => {
      expect(treeWithSrcDeleted().children('src')).toEqual([])
    })

    it('drops it from its parent listing', () => {
      expect(treeWithSrcDeleted().children('.')).toEqual(['keep.ts'])
    })

    it('refuses to rename a file from inside it', () => {
      expect(() => treeWithSrcDeleted().rename('src/a.ts', 'a.ts')).toThrow('Source file not found: src/a.ts')
    })

    it('buffers nothing more for a delete inside it', () => {
      const tree = treeWithSrcDeleted()
      tree.delete('src/a.ts')
      expect(tree.listChanges().map((change) => `${change.type} ${change.path}`)).toEqual(['DELETE src'])
    })
  })

  describe('changes buffered beneath it before the delete', () => {
    it('drops an update and a create, leaving one delete', () => {
      const tree = createMemoryTree(FILES)
      tree.write('src/a.ts', 'edited')
      tree.write('src/new.ts', 'new')
      tree.delete('src')
      expect(tree.listChanges().map((change) => `${change.type} ${change.path}`)).toEqual(['DELETE src'])
    })

    it('keeps the deletes of its files, which carry their content for a diff', () => {
      const tree = createMemoryTree(FILES)
      tree.delete('src/a.ts')
      tree.delete('src/b/c.ts')
      tree.delete('src')
      expect(tree.listChanges().map((change) => `${change.type} ${change.path} ${change.originalContent}`)).toEqual([
        'DELETE src undefined',
        'DELETE src/a.ts a',
        'DELETE src/b/c.ts c',
      ])
    })

    it('leaves nothing for a directory that only created files held', () => {
      const tree = createMemoryTree()
      tree.write('generated/index.ts', 'export {}')
      tree.delete('generated')
      expect(tree.listChanges()).toEqual([])
    })
  })

  describe('a write inside it after the delete', () => {
    /**
     * Builds the deleted-src tree and writes one file back into the directory.
     *
     * @returns The tree, with a delete and a create buffered
     */
    function treeWithFileWrittenBack() {
      const tree = treeWithSrcDeleted()
      tree.write('src/a.ts', 'again')
      return tree
    }

    it('buffers a create after the delete', () => {
      expect(
        treeWithFileWrittenBack()
          .listChanges()
          .map((change) => `${change.type} ${change.path}`)
      ).toEqual(['DELETE src', 'CREATE src/a.ts'])
    })

    it('reads the written file back', () => {
      expect(treeWithFileWrittenBack().read('src/a.ts', 'utf-8')).toBe('again')
    })

    it('reports the directory as present again', () => {
      expect(treeWithFileWrittenBack().isDirectory('src')).toBe(true)
    })

    it('lists only the written file inside it', () => {
      expect(treeWithFileWrittenBack().children('src')).toEqual(['a.ts'])
    })

    it('keeps the rest of the directory absent', () => {
      expect(treeWithFileWrittenBack().exists('src/b/c.ts')).toBe(false)
    })
  })

  describe('on disk', () => {
    const tempDir = useTempDir({ prefix: 'fstree-deleted-dir-test-' })

    it('commits the directory away with the file written back alone inside it', () => {
      mkdirSync(join(tempDir.path, 'src', 'b'), { recursive: true })
      writeFileSync(join(tempDir.path, 'src', 'a.ts'), 'a')
      writeFileSync(join(tempDir.path, 'src', 'b', 'c.ts'), 'c')
      const tree = createFsTree(tempDir.path)
      tree.write('src/b/c.ts', 'edited')
      tree.delete('src')
      tree.write('src/a.ts', 'again')

      commitChanges(tree)

      expect({
        a: readFileSync(join(tempDir.path, 'src', 'a.ts'), 'utf-8'),
        c: existsSync(join(tempDir.path, 'src', 'b', 'c.ts')),
      }).toEqual({ a: 'again', c: false })
    })
  })
})
