import type { BufferedCall, GitResult, GitRunner } from '../git/run'
import type { PageGit } from './git'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { before } from 'node:test'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { gitClient } from '../__test-utils__/git-client'
import { SYSTEM_CLOCK } from '../clock'
import { prepareDataDirectory } from '../data-dir'
import { defaultKillTree } from '../git/end'
import { createGitRunner } from '../git/run'
import { DIFF_BYTES, isBinary, LOG_BYTES, PAGE_CALL_MS, pageGit, REFS_BYTES, SNIFF_BYTES, TREE_BYTES } from './git'

const ID = 'a'.repeat(40)
const ABSENT = '0'.repeat(39) + '1'

/**
 * Builds the calls of a page over a stand-in runner that answers what it is told, and keeps the call it was given.
 *
 * @param answer - What the runner resolves with, or what it rejects with: an error or a text.
 * @returns The calls, and the runner's calls as they were made.
 */
function standIn(answer: Partial<GitResult> | Error | string): { git: PageGit; calls: BufferedCall[] } {
  const calls: BufferedCall[] = []
  const run = (call: BufferedCall): Promise<GitResult> => {
    calls.push(call)
    return answer instanceof Error || typeof answer === 'string'
      ? Promise.reject(answer)
      : Promise.resolve({ code: 0, stdout: Buffer.alloc(0), truncated: false, stderr: '', ...answer })
  }
  return { git: pageGit({ run } as Pick<GitRunner, 'run'>, { id: 'r1', directory: join('data', 'r1.git'), hex: 40 }), calls }
}

describe('pageGit on a repository', () => {
  const temp = useTempDir({ scope: 'all' })
  const ids: Record<string, string> = {}
  let git: PageGit

  before(() => {
    const work = temp.mkdir('work')
    const client = gitClient(temp.mkdir('client'))
    const local = (...args: string[]): string => client.local(args, work).stdout.trim()
    local('init', '--quiet', '--initial-branch=main')
    client.commit(work, { 'README.md': 'Widgets\n' }, 'first\n\nThe body of the first message.')
    ids['first'] = local('rev-parse', 'HEAD')
    ids['readme'] = local('rev-parse', 'HEAD:README.md')
    temp.mkdir(join('work', 'docs'))
    writeFileSync(join(work, 'docs', 'first steps.md'), 'Steps\n')
    local('add', '.')
    local('update-index', '--add', '--cacheinfo', `120000,${ids['readme']},link`)
    local('update-index', '--add', '--cacheinfo', `160000,${ids['first']},vendor`)
    local('commit', '--quiet', '-m', 'second')
    ids['second'] = local('rev-parse', 'HEAD')
    ids['tree'] = local('rev-parse', 'HEAD^{tree}')
    local('tag', '-a', 'v1', '-m', 'one')
    ids['tag'] = local('rev-parse', 'refs/tags/v1')
    local('tag', 'data', ids['readme'] as string)
    local('tag', '-a', 'snapshot', '-m', 'a tree', ids['tree'] as string)
    ids['unrelated'] = local('commit-tree', `${ids['first']}^{tree}`, '-m', 'unrelated')
    local('update-ref', 'refs/heads/feature/pages', ids['first'] as string)
    writeFileSync(join(work, 'big.txt'), 'a line of a large file\n'.repeat(50000))
    local('add', 'big.txt')
    local('commit', '--quiet', '-m', 'third')
    ids['third'] = local('rev-parse', 'HEAD')
    // how: a name with letters above ASCII goes into the index alone and into a commit no branch holds, so what the tests above read stays as it is on every platform
    local('update-index', '--add', '--cacheinfo', `100644,${ids['readme']},résumé.md`)
    ids['named'] = local('commit-tree', local('write-tree'), '-p', ids['third'] as string, '-m', 'named')
    const runner = createGitRunner({
      command: ['git'],
      layout: prepareDataDirectory(temp.mkdir('data')),
      inherited: process.env,
      outbound: { proxy: null, caFile: null },
      platform: process.platform,
      killTree: defaultKillTree(process.env['SystemRoot']),
      clock: SYSTEM_CLOCK,
      report: jest.fn(),
    })
    git = pageGit(runner, { id: 'r1', directory: join(work, '.git'), hex: 40 })
  })

  it('reads a branch with its tip and its date', async () => {
    expect((await git.refs()).heads.get('main')).toEqual({
      name: 'main',
      id: ids['third'],
      type: 'commit',
      commit: true,
      created: expect.any(Number),
    })
  })

  it('reads a branch whose name holds a slash', async () => {
    expect((await git.refs()).heads.get('feature/pages')?.id).toBe(ids['first'])
  })

  it('reads an annotated tag as the tag object it names', async () => {
    expect((await git.refs()).tags.get('v1')).toEqual({
      name: 'v1',
      id: ids['tag'],
      type: 'tag',
      commit: true,
      created: expect.any(Number),
    })
  })

  it('reads a tag of an object without a date', async () => {
    expect((await git.refs()).tags.get('data')).toEqual({ name: 'data', id: ids['readme'], type: 'blob', commit: false, created: 0 })
  })

  it('reads an annotated tag of a tree as naming no commit', async () => {
    expect((await git.refs()).tags.get('snapshot')?.commit).toBe(false)
  })

  it('answers the type of an object', async () => {
    expect(await git.typeOf(ids['tag'] as string)).toBe('tag')
  })

  it('answers no type for an object the repository lacks', async () => {
    expect(await git.typeOf(ABSENT)).toBeNull()
  })

  it('peels a tag to its commit', async () => {
    expect(await git.commitOf(ids['tag'] as string)).toBe(ids['second'])
  })

  it('peels a blob to no commit', async () => {
    expect(await git.commitOf(ids['readme'] as string)).toBeNull()
  })

  it("answers a commit's root tree", async () => {
    expect(await git.treeOf(ids['second'] as string)).toBe(ids['tree'])
  })

  it('fails for the tree of a commit the repository lacks', async () => {
    await expect(git.treeOf(ABSENT)).rejects.toThrow('a Git call of a page failed')
  })

  it('lists a tree: a file with its size, a directory, a symbolic link and a submodule', async () => {
    expect((await git.tree(ids['tree'] as string)).entries).toEqual([
      { mode: '100644', type: 'blob', id: ids['readme'], size: 8, name: 'README.md' },
      { mode: '040000', type: 'tree', id: expect.any(String), size: null, name: 'docs' },
      { mode: '120000', type: 'blob', id: ids['readme'], size: 8, name: 'link' },
      { mode: '160000', type: 'commit', id: ids['first'], size: null, name: 'vendor' },
    ])
  })

  it('reads a name with a space whole', async () => {
    const docs = (await git.tree(ids['tree'] as string)).entries[1]?.id as string
    expect((await git.tree(docs)).entries.map((entry) => entry.name)).toEqual(['first steps.md'])
  })

  it('reads a blob whole', async () => {
    expect(await git.blob(ids['readme'] as string, 100)).toEqual({ bytes: Buffer.from('Widgets\n'), truncated: false })
  })

  it('cuts a blob at its cap', async () => {
    expect(await git.blob(ids['readme'] as string, 3)).toEqual({ bytes: Buffer.from('Wid'), truncated: true })
  })

  it('fails for a blob the repository lacks', async () => {
    await expect(git.blob(ABSENT, 100)).rejects.toThrow('a Git call of a page failed')
  })

  it('reads a commit without its emails', async () => {
    expect(await git.commit(ids['second'] as string)).toEqual({
      tree: ids['tree'],
      parents: [ids['first']],
      author: { name: 'Spec', time: expect.any(Number) },
      committer: { name: 'Spec', time: expect.any(Number) },
      message: 'second\n',
    })
  })

  it('reads the whole message of a commit without a parent', async () => {
    expect(await git.commit(ids['first'] as string)).toEqual(
      expect.objectContaining({ parents: [], message: 'first\n\nThe body of the first message.\n' })
    )
  })

  it('reads no commit for an id the repository lacks', async () => {
    expect(await git.commit(ABSENT)).toBeNull()
  })

  it('lists the commits of a revision, newest first', async () => {
    expect((await git.log(ids['third'] as string, null, 0, 10)).commits).toEqual([
      { id: ids['third'], author: 'Spec', time: expect.any(Number), subject: 'third' },
      { id: ids['second'], author: 'Spec', time: expect.any(Number), subject: 'second' },
      { id: ids['first'], author: 'Spec', time: expect.any(Number), subject: 'first' },
    ])
  })

  it('skips and counts commits', async () => {
    expect((await git.log(ids['third'] as string, null, 1, 1)).commits.map((commit) => commit.subject)).toEqual(['second'])
  })

  it('lists the commits one revision has and another has not', async () => {
    const list = await git.log(ids['third'] as string, ids['first'] as string, 0, 10)
    expect(list.commits.map((commit) => commit.subject)).toEqual(['third', 'second'])
  })

  it('fails for the commits of a revision the repository lacks', async () => {
    await expect(git.log(ABSENT, null, 0, 10)).rejects.toThrow('a Git call of a page failed')
  })

  it('answers the common ancestor of two commits', async () => {
    expect(await git.mergeBase(ids['second'] as string, ids['third'] as string)).toBe(ids['second'])
  })

  it('answers no ancestor for histories that share no commit', async () => {
    expect(await git.mergeBase(ids['second'] as string, ids['unrelated'] as string)).toBeNull()
  })

  it('fails for the ancestor of a commit the repository lacks', async () => {
    await expect(git.mergeBase(ABSENT, ids['second'] as string)).rejects.toThrow('a Git call of a page failed')
  })

  it('diffs a commit against another', async () => {
    expect((await git.diff(ids['first'] as string, ids['second'] as string)).text).toContain('+Steps')
  })

  it('diffs a commit without a parent against nothing, without its id above the diff', async () => {
    expect((await git.diff(null, ids['first'] as string)).text.startsWith('diff --git a/README.md b/README.md')).toBe(true)
  })

  it('says a diff within its bound is whole', async () => {
    expect((await git.diff(ids['first'] as string, ids['second'] as string)).cut).toBe(false)
  })

  it('says a diff past its bound was cut', async () => {
    expect((await git.diff(ids['second'] as string, ids['third'] as string)).cut).toBe(true)
  })

  it('shows as much of a cut diff as its bound', async () => {
    expect(Buffer.byteLength((await git.diff(ids['second'] as string, ids['third'] as string)).text)).toBe(DIFF_BYTES)
  })

  it('names a changed file whose name holds letters above ASCII as the name is written', async () => {
    expect((await git.diff(ids['third'] as string, ids['named'] as string)).text).toContain('diff --git a/résumé.md b/résumé.md\n')
  })

  it('names such a file as it is written on every line of its diff that names it', async () => {
    expect((await git.diff(ids['third'] as string, ids['named'] as string)).text).toContain('--- /dev/null\n+++ b/résumé.md\n')
  })
})

describe('pageGit', () => {
  it('names the repository in every call and bounds it in time', async () => {
    const { git, calls } = standIn({ stdout: Buffer.from('commit\n') })
    await git.typeOf(ID)
    expect(calls).toEqual([
      {
        args: ['--git-dir', join('data', 'r1.git'), 'cat-file', '-t', ID],
        repository: 'r1',
        timeoutMs: PAGE_CALL_MS,
        capBytes: 256,
        onCap: 'reject',
      },
    ])
  })

  it.each([
    ['the refs', (git: PageGit) => git.refs(), REFS_BYTES, 'reject'],
    ['a tree', (git: PageGit) => git.tree(ID), TREE_BYTES, 'truncate'],
    ['a commit', (git: PageGit) => git.commit(ID), LOG_BYTES, 'truncate'],
    ['a list of commits', (git: PageGit) => git.log(ID, null, 0, 1), LOG_BYTES, 'truncate'],
    ['a diff, by one byte more than is shown', (git: PageGit) => git.diff(ID, ID), DIFF_BYTES + 1, 'truncate'],
  ])('caps %s', async (_name, call, capBytes, onCap) => {
    const { git, calls } = standIn({})
    await call(git)
    expect({ capBytes: calls[0]?.capBytes, onCap: calls[0]?.onCap }).toEqual({ capBytes, onCap })
  })

  it('gives Git nothing but fixed flags and ids for a list of commits', async () => {
    const { git, calls } = standIn({})
    await git.log(ID, ABSENT, 50, 51)
    expect(calls[0]?.args.slice(2)).toEqual([
      'log',
      '--format=%H%x00%an%x00%at%x00%s%x00',
      '--skip=50',
      '--max-count=51',
      ID,
      '--not',
      ABSENT,
    ])
  })

  it('gives Git nothing but fixed flags and ids for a diff, and has it write every path as it is', async () => {
    const { git, calls } = standIn({})
    await git.diff(ID, ABSENT)
    expect(calls[0]?.args.slice(2)).toEqual([
      '-c',
      'core.quotePath=false',
      'diff-tree',
      '-p',
      '-r',
      '--no-color',
      '--no-ext-diff',
      '--no-textconv',
      ID,
      ABSENT,
    ])
  })

  it('has Git diff a commit without a parent against nothing and leave its id out', async () => {
    const { git, calls } = standIn({})
    await git.diff(null, ID)
    expect(calls[0]?.args.slice(-4)).toEqual(['--no-textconv', '--root', '--no-commit-id', ID])
  })

  it('answers a repository that is being deleted as an unknown path', async () => {
    await expect(standIn(new Error('repository-closing')).git.tree(ID)).rejects.toThrow('not-found')
  })

  it('leaves any other failure of a call as it is', async () => {
    await expect(standIn(new Error('git-timed-out')).git.tree(ID)).rejects.toThrow('git-timed-out')
  })

  it('answers refs past their cap as too many to browse', async () => {
    await expect(standIn(new Error('git-output-too-large')).git.refs()).rejects.toThrow('too-many-refs')
  })

  it('leaves any other failure of the refs as it is', async () => {
    await expect(standIn(new Error('git-timed-out')).git.refs()).rejects.toThrow('git-timed-out')
  })

  it('leaves a rejection of the refs that is no error as it is', async () => {
    await expect(standIn('stopped').git.refs()).rejects.toBe('stopped')
  })

  it('drops the entry a cut listing ends in', async () => {
    const listing = `100644 blob ${ID}       3\ta\x00100644 blob ${ID}    `
    expect(await standIn({ code: null, truncated: true, stdout: Buffer.from(listing) }).git.tree(ID)).toEqual({
      entries: [{ mode: '100644', type: 'blob', id: ID, size: 3, name: 'a' }],
      truncated: true,
    })
  })

  it('drops the commit a cut list ends in', async () => {
    const list = `${ID}\x00Ada\x001796774400\x00first\x00\n${ID}\x00Ada\x00`
    expect(await standIn({ code: null, truncated: true, stdout: Buffer.from(list) }).git.log(ID, null, 0, 2)).toEqual({
      commits: [{ id: ID, author: 'Ada', time: 1796774400, subject: 'first' }],
      truncated: true,
    })
  })

  it('reads a commit cut inside its header as far as it goes', async () => {
    const object = `tree ${ID}\nparent ${ID}\nauthor Ada Lovelace <ada@example.com> 1796774400 +0000`
    expect(await standIn({ code: null, truncated: true, stdout: Buffer.from(object) }).git.commit(ID)).toEqual({
      tree: ID,
      parents: [ID],
      author: { name: 'Ada Lovelace', time: 1796774400 },
      committer: { name: '', time: null },
      message: '',
    })
  })

  it('reads a signature of another shape as a name without a time', async () => {
    const object = `author someone, some time\ncommitter Ada <a@example.com> 1 +0000\n\nmessage`
    expect(await standIn({ stdout: Buffer.from(object) }).git.commit(ID)).toEqual({
      tree: '',
      parents: [],
      author: { name: 'someone, some time', time: null },
      committer: { name: 'Ada', time: 1 },
      message: 'message',
    })
  })
})

describe('isBinary', () => {
  it('is true for a NUL byte among the first bytes', () => {
    expect(isBinary(Buffer.from([0x89, 0x50, 0x00]))).toBe(true)
  })

  it('is false for text', () => {
    expect(isBinary(Buffer.from('Widgets\n'))).toBe(false)
  })

  it('reads no further than its bound', () => {
    expect(isBinary(Buffer.concat([Buffer.alloc(SNIFF_BYTES, 0x61), Buffer.from([0])]))).toBe(false)
  })
})
