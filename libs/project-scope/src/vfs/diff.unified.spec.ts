import type { FileChange } from './types'
import { describe, expect, it } from '@hyperfrontend/testing'
import { formatUnifiedDiff, generateDiff } from './diff'

/**
 * Formats the unified diff of one change.
 *
 * @param change - The change to diff
 * @returns The unified diff text
 */
function unified(change: FileChange): string {
  return formatUnifiedDiff(generateDiff(change))
}

/**
 * Builds an update between two texts.
 *
 * @param before - The original text
 * @param after - The new text
 * @returns The change
 */
function update(before: string, after: string): FileChange {
  return { path: 'file.txt', type: 'UPDATE', originalContent: Buffer.from(before), content: Buffer.from(after) }
}

const FORTY = Array.from({ length: 40 }, (_, i) => `line ${i + 1}`)

/**
 * The forty lines with two inserted near the top, one changed in the middle and one removed near the end.
 *
 * @returns The edited text
 */
function editedForty(): string {
  const lines = [...FORTY]
  lines.splice(2, 0, 'inserted A', 'inserted B')
  lines[20] = 'changed 19'
  lines.splice(35, 1)
  return lines.join('\n') + '\n'
}

describe('vfs/diff - unified output', () => {
  describe('line endings', () => {
    it('ends the last line at its newline instead of adding an empty one', () => {
      expect(unified(update('a\nb\n', 'a\nB\n'))).toBe('--- a/file.txt\n+++ b/file.txt\n@@ -1,2 +1,2 @@\n a\n-b\n+B')
    })

    it('marks a last line that has no newline', () => {
      expect(unified(update('a\nb', 'a\nB'))).toBe(
        '--- a/file.txt\n+++ b/file.txt\n@@ -1,2 +1,2 @@\n a\n-b\n\\ No newline at end of file\n+B\n\\ No newline at end of file'
      )
    })

    it('shows a last line losing its newline as a change', () => {
      expect(unified(update('x\ny\n', 'x\ny'))).toBe(
        '--- a/file.txt\n+++ b/file.txt\n@@ -1,2 +1,2 @@\n x\n-y\n+y\n\\ No newline at end of file'
      )
    })

    it('keeps the carriage return of a CRLF line', () => {
      expect(unified(update('one\r\ntwo\r\n', 'one\r\nTWO\r\n'))).toBe(
        '--- a/file.txt\n+++ b/file.txt\n@@ -1,2 +1,2 @@\n one\r\n-two\r\n+TWO\r'
      )
    })
  })

  describe('hunks', () => {
    it('prints changes further apart than the context as separate hunks, numbered on each side', () => {
      const hunks = unified(update(FORTY.join('\n') + '\n', editedForty()))
        .split(/\r?\n/)
        .filter((line) => line.startsWith('@@'))
      expect(hunks).toEqual(['@@ -1,5 +1,7 @@', '@@ -16,7 +18,7 @@', '@@ -31,7 +33,6 @@'])
    })

    it('numbers an empty original from line 0', () => {
      expect(unified(update('', 'now has text\n'))).toBe('--- a/file.txt\n+++ b/file.txt\n@@ -0,0 +1,1 @@\n+now has text')
    })
  })

  describe('created and deleted files', () => {
    it('names /dev/null as the original of a created file', () => {
      expect(unified({ path: 'new.txt', type: 'CREATE', content: Buffer.from('fresh\n') })).toBe(
        '--- /dev/null\n+++ b/new.txt\n@@ -0,0 +1,1 @@\n+fresh'
      )
    })

    it('names /dev/null as the result of a deleted file', () => {
      expect(unified({ path: 'gone.txt', type: 'DELETE', originalContent: Buffer.from('keep\n') })).toBe(
        '--- a/gone.txt\n+++ /dev/null\n@@ -1,1 +0,0 @@\n-keep'
      )
    })

    it('names both sides by path for a diff built without a change type', () => {
      expect(formatUnifiedDiff({ path: 'x.txt', lines: [{ type: 'add', line: 1, content: 'x' }], additions: 1, deletions: 0 })).toBe(
        '--- a/x.txt\n+++ b/x.txt\n@@ -0,0 +1,1 @@\n+x'
      )
    })
  })
})
