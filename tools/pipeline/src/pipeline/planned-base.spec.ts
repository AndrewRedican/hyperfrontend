import { execFileSync } from 'node:child_process'
import { absent, present } from '@hyperfrontend/forge'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { firstParents, plannedBase, resolvePlannedBase } from './planned-base'

describe('plannedBase', () => {
  it('answers the newest planned ancestor', async () => {
    const found = await plannedBase({ listFirstParents: () => ['c', 'b', 'a'], isPlanned: async (sha) => sha !== 'c', depth: 50 })
    expect(found).toBe('b')
  })

  it('answers null when no ancestor was planned', async () => {
    expect(await plannedBase({ listFirstParents: () => ['b', 'a'], isPlanned: async () => false, depth: 50 })).toBeNull()
  })

  it('asks the history for no more ancestors than the bound', async () => {
    const asked: number[] = []
    await plannedBase({ listFirstParents: (depth) => (asked.push(depth), []), isPlanned: async () => true, depth: 7 })
    expect(asked).toEqual([7])
  })

  it('asks about no more ancestors than the bound when the history answers more', async () => {
    const seen: string[] = []
    const isPlanned = async (sha: string): Promise<boolean> => (seen.push(sha), false)
    await plannedBase({ listFirstParents: () => ['c', 'b', 'a'], isPlanned, depth: 2 })
    expect(seen).toEqual(['c', 'b'])
  })
})

/**
 * Makes an empty commit in a repository.
 *
 * @param root - The repository root
 * @param message - What the commit says
 * @returns The new head's sha
 */
function commit(root: string, message: string): string {
  const git = (args: readonly string[]): string =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: root, encoding: 'utf8' }).trim()
  git(['commit', '-q', '--allow-empty', '-m', message])
  return git(['rev-parse', 'HEAD'])
}

describe('firstParents', () => {
  const directory = useTempDir({ prefix: 'planned-base-' })

  it('lists the ancestors of the head, newest first, the head left out', () => {
    execFileSync('git', ['init', '-q'], { cwd: directory.path })
    const first = commit(directory.path, 'one')
    const second = commit(directory.path, 'two')
    commit(directory.path, 'three')
    expect(firstParents(directory.path, 50)).toEqual([second, first])
  })

  it('lists nothing when the head has no parent', () => {
    execFileSync('git', ['init', '-q'], { cwd: directory.path })
    commit(directory.path, 'one')
    expect(firstParents(directory.path, 50)).toEqual([])
  })
})

describe('resolvePlannedBase', () => {
  const directory = useTempDir({ prefix: 'planned-base-' })

  /**
   * A repository of two commits.
   *
   * @returns The parent of the head
   */
  function history(): string {
    execFileSync('git', ['init', '-q'], { cwd: directory.path })
    const parent = commit(directory.path, 'one')
    commit(directory.path, 'two')
    return parent
  }

  it('plans everything when the planned commits cannot be asked about, saying why', async () => {
    const lines: string[] = []
    const base = await resolvePlannedBase({
      root: directory.path,
      planned: absent('no token'),
      report: (line) => lines.push(line),
      notice: (line) => lines.push(line),
    })
    expect({ base, lines }).toEqual({ base: null, lines: ['no token to find the planned base with: planning everything'] })
  })

  it('takes the planned parent of the head', async () => {
    const parent = history()
    const base = await resolvePlannedBase({
      root: directory.path,
      planned: present(async () => true),
      report: () => undefined,
      notice: () => undefined,
    })
    expect(base).toBe(parent)
  })

  it('reports the base it took', async () => {
    const parent = history()
    const lines: string[] = []
    await resolvePlannedBase({
      root: directory.path,
      planned: present(async () => true),
      report: (line) => lines.push(line),
      notice: () => undefined,
    })
    expect(lines).toEqual([`planning from ${parent}, the newest first parent a run planned`])
  })

  it('plans everything when no parent was planned', async () => {
    history()
    const lines: string[] = []
    const base = await resolvePlannedBase({
      root: directory.path,
      planned: present(async () => false),
      report: (line) => lines.push(line),
      notice: () => undefined,
    })
    expect({ base, lines }).toEqual({ base: null, lines: ['none of the 50 first parents before HEAD was planned: planning everything'] })
  })

  it('plans everything when the lookup fails, as a notice', async () => {
    history()
    const lines: string[] = []
    await resolvePlannedBase({
      root: directory.path,
      planned: present(async () => Promise.reject(new Error('GET x answered 500'))),
      report: () => undefined,
      notice: (line) => lines.push(line),
    })
    expect(lines).toEqual(['the planned base is unknown (GET x answered 500): planning everything'])
  })

  it('plans everything when the request fails with something other than an error', async () => {
    history()
    const lines: string[] = []
    await resolvePlannedBase({
      root: directory.path,
      planned: present(() => Promise.reject('offline')),
      report: () => undefined,
      notice: (line) => lines.push(line),
    })
    expect(lines).toEqual(['the planned base is unknown (offline): planning everything'])
  })
})
