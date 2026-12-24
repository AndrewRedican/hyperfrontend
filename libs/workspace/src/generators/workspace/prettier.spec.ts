import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { createMemoryTree } from '@hyperfrontend/project-scope/vfs'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { prettierConfigured, untrackedWorkspace } from './prettier'

describe('prettierConfigured', () => {
  const dir = useTempDir({ tree: { 'repo/.git/HEAD': 'ref: refs/heads/main\n' } })

  /**
   * A tree rooted at a workspace in a directory of the repository.
   *
   * @param files - What the tree holds
   * @returns The tree
   */
  function nested(files: Record<string, string> = {}): ReturnType<typeof createMemoryTree> {
    return createMemoryTree(files, { root: join(dir.path, 'repo', 'tools', 'workspace') })
  }

  it.each([
    ['a .prettierrc', { '.prettierrc': '{}\n' }],
    ['a configuration file of another name', { 'prettier.config.cjs': 'module.exports = {}\n' }],
    ['a field of its package.json', { 'package.json': '{ "prettier": "@acme/prettier-config" }' }],
    ['a field of its package.yaml', { 'package.yaml': 'name: acme\nprettier:\n  semi: false\n' }],
  ])('finds %s at the root of the workspace', (_, files) => {
    expect(prettierConfigured(nested(files))).toBe(true)
  })

  it.each([
    ['a package.json without the field', { 'package.json': '{ "name": "acme" }' }],
    ['a package.json that does not parse', { 'package.json': '{ "name": ' }],
    ['a package.yaml whose field is nested', { 'package.yaml': 'name: acme\nconfig:\n  prettier: none\n' }],
  ])('finds nothing in %s', (_, files) => {
    expect(prettierConfigured(nested(files))).toBe(false)
  })

  it.each([
    ['the root of the repository', 'repo/.prettierrc.json'],
    ['a directory between it and that root', 'repo/tools/prettier.config.mjs'],
  ])('finds a configuration in %s, where the workspace is not the root of its repository', (_, file) => {
    dir.write(file, '{}\n')
    expect(prettierConfigured(nested())).toBe(true)
  })

  it('finds one in a manifest above the workspace', () => {
    dir.write('repo/package.json', '{ "prettier": { "semi": false } }')
    expect(prettierConfigured(nested())).toBe(true)
  })

  it('looks no higher than the root of the repository', () => {
    dir.write('.prettierrc', '{}\n')
    expect(prettierConfigured(nested())).toBe(false)
  })

  it('finds nothing above a workspace that is in no repository and has no configuration above it', () => {
    expect(prettierConfigured(createMemoryTree({}, { root: join(dir.path, 'loose', 'workspace') }))).toBe(false)
  })

  it('looks at nothing above a workspace that is the root of its repository', () => {
    dir.write('.prettierrc', '{}\n')
    expect(prettierConfigured(createMemoryTree({}, { root: join(dir.path, 'repo') }))).toBe(false)
  })
})

describe('untrackedWorkspace', () => {
  const dir = useTempDir({ tree: { 'package.json': '{ "name": "acme" }\n', 'src/index.ts': "export const a = 'a'\n" } })

  /**
   * Runs git in the directory, as a fixed identity.
   *
   * @param args - The git arguments
   */
  function git(...args: string[]): void {
    execFileSync('git', ['-c', 'user.name=Spec', '-c', 'user.email=spec@example.com', '-c', 'commit.gpgsign=false', ...args], {
      cwd: dir.path,
      stdio: 'ignore',
    })
  }

  it('holds a workspace in a repository with no commit yet', () => {
    git('init', '-q')
    git('add', '-A')
    expect(untrackedWorkspace(dir.path)).toBe(true)
  })

  it('holds a workspace whose repository tracks its root manifest alone', () => {
    git('init', '-q')
    git('add', 'package.json')
    git('commit', '-q', '-m', 'start')
    expect(untrackedWorkspace(dir.path)).toBe(true)
  })

  it('does not hold a workspace whose code was committed before it was set up', () => {
    git('init', '-q')
    git('add', '-A')
    git('commit', '-q', '-m', 'existing code')
    expect(untrackedWorkspace(dir.path)).toBe(false)
  })
})
