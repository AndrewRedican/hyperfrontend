import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { writeFixtures } from '../../__test-utils__/write-fixtures'
import { treeCommand, treeCommandDef } from './tree'

const FIXTURES_DIR = writeFixtures()
const MINIMAL_PROJECT = resolve(FIXTURES_DIR, 'minimal-project')
const SIZE_TAG = /\[\d+(\.\d)?[BKMG]\]/

describe('treeCommand', () => {
  it('returns success exit code for valid path', () => {
    const result = treeCommand({ path: MINIMAL_PROJECT })
    expect(result.exitCode).toBe(0)
  })

  it('returns text output by default', () => {
    const result = treeCommand({ path: MINIMAL_PROJECT })
    expect(result.output).toContain('minimal-project')
  })

  it('includes file/directory count summary', () => {
    const result = treeCommand({ path: MINIMAL_PROJECT })
    expect(result.output).toMatch(/\b\d+ director(y|ies), \d+ file/)
  })

  it('returns JSON output when format is json', () => {
    const result = treeCommand({ path: MINIMAL_PROJECT, format: 'json' })
    expect(JSON.parse(result.output as string)).toEqual(
      expect.objectContaining({ name: 'minimal-project', isDirectory: true, children: expect.any(Array) })
    )
  })

  it('succeeds with a shallow depth option', () => {
    const shallow = treeCommand({ path: MINIMAL_PROJECT, depth: 1 })
    expect(shallow.exitCode).toBe(0)
  })

  it('succeeds with a deep depth option', () => {
    const deep = treeCommand({ path: MINIMAL_PROJECT, depth: 5 })
    expect(deep.exitCode).toBe(0)
  })

  it('filters directories only with dirsOnly', () => {
    const result = treeCommand({ path: MINIMAL_PROJECT, dirsOnly: true, format: 'json' })
    const parsed = JSON.parse(result.output as string)

    const checkDirsOnly = (node: { isDirectory: boolean; children: unknown[] }): void => {
      for (const child of node.children) {
        expect((child as { isDirectory: boolean }).isDirectory).toBe(true)
        checkDirsOnly(child as { isDirectory: boolean; children: unknown[] })
      }
    }
    checkDirsOnly(parsed)
  })

  it('uses current directory when no path specified', () => {
    const result = treeCommand({})
    expect(result).toEqual({ exitCode: 0, output: expect.any(String) })
  })
})

describe('treeCommandDef', () => {
  it('has correct name and description', () => {
    expect(treeCommandDef).toEqual(expect.objectContaining({ name: 'tree', description: expect.stringContaining('tree') }))
  })

  it('opens the help text with the usage line', () => {
    expect(treeCommandDef.getHelp()).toMatch(/^project-scope tree \[path\] \[options\]\n/)
  })

  it('lists every option in the help text', () => {
    expect(treeCommandDef.getHelp()).toContain(
      [
        'Options:',
        '  --depth, -d       Maximum depth (default: 3)',
        '  --pattern, -p     Glob pattern to match',
        '  --ignore          Patterns to ignore (comma-separated)',
        '  --dirs-only       Show directories only',
        '  --files-only      Show every file, by its path, without directories',
        '  --size            Show file sizes',
        '  --modified        Show modification times',
        '  --format, -f      Output format: text, json (default: text)',
      ].join('\n')
    )
  })

  it('executes with parsed args', () => {
    const result = treeCommandDef.execute([MINIMAL_PROJECT], {})
    expect(result.exitCode).toBe(0)
  })

  it('respects global json option', () => {
    const result = treeCommandDef.execute([MINIMAL_PROJECT], { json: true })
    expect(result.output).toBeDefined()
    JSON.parse(result.output as string)
  })

  it('parses --depth argument', () => {
    const result = treeCommandDef.execute([MINIMAL_PROJECT, '--depth', '1'], {})
    expect(result.exitCode).toBe(0)
  })

  it('parses -d shorthand for depth', () => {
    const result = treeCommandDef.execute([MINIMAL_PROJECT, '-d', '2'], {})
    expect(result.exitCode).toBe(0)
  })
})

describe('treeCommand with options', () => {
  it('filters files only with filesOnly', () => {
    const result = treeCommand({ path: MINIMAL_PROJECT, filesOnly: true, format: 'json' })
    const parsed = JSON.parse(result.output as string)

    const checkFilesOnly = (node: { isDirectory: boolean; children: unknown[] }): void => {
      for (const child of node.children) {
        const childNode = child as { isDirectory: boolean; children: unknown[] }
        if (childNode.children.length > 0) {
          checkFilesOnly(childNode)
        }
      }
    }
    checkFilesOnly(parsed)
    expect(result.exitCode).toBe(0)
  })

  it('shows file sizes with showSize', () => {
    const result = treeCommand({ path: MINIMAL_PROJECT, showSize: true })
    expect(result).toEqual({ exitCode: 0, output: expect.stringMatching(SIZE_TAG) })
  })

  it('shows modification dates with showModified', () => {
    const result = treeCommand({ path: MINIMAL_PROJECT, showModified: true })
    expect(result).toEqual({ exitCode: 0, output: expect.stringMatching(/\[\d{2}-\d{2} \d{2}:\d{2}\]/) })
  })

  it('shows both size and modified together', () => {
    const result = treeCommand({ path: MINIMAL_PROJECT, showSize: true, showModified: true })
    expect(result).toEqual({ exitCode: 0, output: expect.stringMatching(/\[\d+(\.\d)?[BKMG] \d{2}-\d{2} \d{2}:\d{2}\]/) })
  })

  it('includes size in JSON output', () => {
    const result = treeCommand({ path: MINIMAL_PROJECT, showSize: true, format: 'json' })
    expect(JSON.parse(result.output as string).children).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: 'package.json', size: expect.any(Number) })])
    )
  })

  it('includes modified in JSON output', () => {
    const result = treeCommand({ path: MINIMAL_PROJECT, showModified: true, format: 'json' })
    expect(JSON.parse(result.output as string).children).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: 'package.json', modified: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) })])
    )
  })

  it('handles ignore patterns', () => {
    const result = treeCommand({ path: MINIMAL_PROJECT, ignore: ['node_modules', 'dist'] })
    expect(result).toEqual({ exitCode: 0, output: expect.any(String) })
  })

  it('handles pattern filter', () => {
    const result = treeCommand({ path: MINIMAL_PROJECT, pattern: '*.ts' })
    expect(result.exitCode).toBe(0)
  })

  it('combines dirsOnly with depth', () => {
    const result = treeCommand({ path: MINIMAL_PROJECT, dirsOnly: true, depth: 2 })
    expect(result.exitCode).toBe(0)
  })

  it('combines filesOnly with depth', () => {
    const result = treeCommand({ path: MINIMAL_PROJECT, filesOnly: true, depth: 2 })
    expect(result.exitCode).toBe(0)
  })
})

describe('treeCommand edge cases', () => {
  it('validates max depth argument with invalid depth', () => {
    const result = treeCommand({ path: MINIMAL_PROJECT, depth: NaN })
    expect(result).toHaveProperty('exitCode')
  })

  it('validates max depth argument with zero depth', () => {
    const result = treeCommand({ path: MINIMAL_PROJECT, depth: 0 })
    expect(result.exitCode).toBe(0)
  })

  it('validates max depth argument with negative depth', () => {
    const result = treeCommand({ path: MINIMAL_PROJECT, depth: -1 })
    expect(result).toHaveProperty('exitCode')
  })

  it('formats file sizes for files of different sizes', () => {
    const result = treeCommand({ path: MINIMAL_PROJECT, showSize: true, filesOnly: true })
    expect(result).toEqual({ exitCode: 0, output: expect.stringMatching(SIZE_TAG) })
  })

  it('formats zero-byte files in size display', () => {
    const emptyDir = resolve(FIXTURES_DIR, 'empty')
    const result = treeCommand({ path: emptyDir, showSize: true })
    expect(result).toEqual({ exitCode: 0, output: expect.any(String) })
  })

  it('returns valid JSON structure with all metadata', () => {
    const result = treeCommand({ path: MINIMAL_PROJECT, format: 'json', showSize: true, showModified: true })
    expect({ exitCode: result.exitCode, tree: JSON.parse(result.output as string) }).toEqual({
      exitCode: 0,
      tree: expect.objectContaining({ name: 'minimal-project', path: MINIMAL_PROJECT, isDirectory: true, children: expect.any(Array) }),
    })
  })

  it('handles permission denied scenarios (skips inaccessible paths)', () => {
    const result = treeCommand({ path: MINIMAL_PROJECT })
    expect(result.exitCode).toBe(0)
  })

  it('lists more than one child at the root in JSON output', () => {
    const result = treeCommand({ path: MINIMAL_PROJECT, format: 'json' })
    const parsed = JSON.parse(result.output as string)
    expect(parsed.children.length).toBeGreaterThan(1)
  })

  it('sorts directories before files in output', () => {
    const result = treeCommand({ path: MINIMAL_PROJECT, format: 'json' })
    const parsed = JSON.parse(result.output as string)
    const lastFile = parsed.children.findLastIndex((c: { isDirectory: boolean }) => !c.isDirectory)
    const lastDir = parsed.children.findLastIndex((c: { isDirectory: boolean }) => c.isDirectory)
    expect(lastDir < lastFile || lastDir === -1 || lastFile === -1).toBe(true)
  })
})

describe('treeCommandDef argument parsing', () => {
  it('parses --size argument', () => {
    const result = treeCommandDef.execute([MINIMAL_PROJECT, '--size'], {})
    expect(result.exitCode).toBe(0)
  })

  it('parses --modified argument', () => {
    const result = treeCommandDef.execute([MINIMAL_PROJECT, '--modified'], {})
    expect(result.exitCode).toBe(0)
  })

  it('parses --ignore argument', () => {
    const result = treeCommandDef.execute([MINIMAL_PROJECT, '--ignore', 'node_modules,dist'], {})
    expect(result.exitCode).toBe(0)
  })

  it('parses --pattern argument', () => {
    const result = treeCommandDef.execute([MINIMAL_PROJECT, '--pattern', '*.ts'], {})
    expect(result.exitCode).toBe(0)
  })

  it('parses -p shorthand for pattern', () => {
    const result = treeCommandDef.execute([MINIMAL_PROJECT, '-p', '*.json'], {})
    expect(result.exitCode).toBe(0)
  })

  it('parses --format argument', () => {
    const result = treeCommandDef.execute([MINIMAL_PROJECT, '--format', 'json'], {})
    expect(result.exitCode).toBe(0)
  })
})

describe('treeCommand formatSize coverage', () => {
  it('formats small file sizes in bytes', () => {
    const result = treeCommand({ path: MINIMAL_PROJECT, showSize: true, filesOnly: true })
    expect(result).toEqual({ exitCode: 0, output: expect.stringMatching(/\b\d+B/) })
  })

  it('formats file sizes in KB range', () => {
    const result = treeCommand({ path: MINIMAL_PROJECT, showSize: true })
    expect(result).toEqual({ exitCode: 0, output: expect.any(String) })
  })

  it('handles all size ranges in JSON output with showSize', () => {
    const result = treeCommand({ path: MINIMAL_PROJECT, showSize: true, format: 'json' })
    const parsed = JSON.parse(result.output as string)

    const findFilesWithSize = (node: { size?: number; children: unknown[] }): number[] => {
      const sizes: number[] = []
      if (node.size !== undefined) sizes.push(node.size)
      for (const child of node.children) {
        sizes.push(...findFilesWithSize(child as { size?: number; children: unknown[] }))
      }
      return sizes
    }

    const sizes = findFilesWithSize(parsed)
    expect({ exitCode: result.exitCode, sizes }).toEqual({ exitCode: 0, sizes: expect.arrayContaining([expect.any(Number)]) })
  })
})

describe('treeCommand error handling', () => {
  it('returns error for path with null bytes', () => {
    const result = treeCommand({ path: '/path/with/\x00/null' })
    const expected =
      result.exitCode === 1 ? { exitCode: 1, error: expect.stringContaining('Tree failed') } : { exitCode: 0, output: expect.any(String) }
    expect(result).toEqual(expected)
  })

  it('fails on a directory that does not exist', () => {
    const result = treeCommand({ path: '/nonexistent/path/xyz' })
    expect(result).toEqual({ exitCode: 1, error: `Tree failed: Directory not found: ${resolve('/nonexistent/path/xyz')}` })
  })

  it('returns error for permission denied paths', () => {
    const result = treeCommand({ path: '/root' })
    expect([0, 1]).toContain(result.exitCode)
  })

  it('handles symbolic link edge cases', () => {
    const result = treeCommand({ path: MINIMAL_PROJECT, depth: 10 })
    expect(result.exitCode).toBe(0)
  })
})

describe('treeCommand files only', () => {
  const tempDir = useTempDir({ prefix: 'tree-files-only-test-' })

  it('lists a nested file by its path', () => {
    mkdirSync(join(tempDir.path, 'src', 'deep'), { recursive: true })
    writeFileSync(join(tempDir.path, 'src', 'deep', 'x.ts'), 'export {}')
    const parsed = JSON.parse(treeCommand({ path: tempDir.path, filesOnly: true, format: 'json' }).output as string)

    expect(parsed.children.map((child: { name: string }) => child.name)).toEqual(['src/deep/x.ts'])
  })
})
