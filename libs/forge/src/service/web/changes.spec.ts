import type { BufferedCall, GitResult, GitRunner } from '../git/run'
import type { ChangeGit, Changeset, ChangesetList, TouchedFile } from './changes'
import type { PageRepository } from './git'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { before } from 'node:test'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { ceil } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { gitClient } from '../__test-utils__/git-client'
import { SYSTEM_CLOCK } from '../clock'
import { prepareDataDirectory } from '../data-dir'
import { defaultKillTree } from '../git/end'
import { createGitRunner } from '../git/run'
import { changeGit, heatOf, touchesOf } from './changes'
import { LOG_BYTES, TREE_BYTES } from './git'

const ID = 'a'.repeat(40)
const PARENT = 'b'.repeat(40)
const THIRD = 'c'.repeat(40)
const FOURTH = 'd'.repeat(40)

// note: What starts a changeset in the output of the log, and what ends each of its fields.
const MARK = '\u0001'
const END = '\0'

// note: What every read of changesets passes Git, around what shapes the diff a read with the files takes them from.
const LOG = ['log', '--first-parent', '--no-color']
const FILES = ['--diff-merges=first-parent', '--no-renames', '--no-ext-diff', '--no-textconv', '--numstat']
const FORMAT = ['-z', '--format=%x01%x00%H%x00%an%x00%at%x00%s%x00%P%x00']

/**
 * Builds the calls that read what changed over a stand-in runner that answers what it is told, and keeps the calls it was given.
 *
 * @param answers - What the runner resolves with, call by call; a call past the last is answered with no output.
 * @returns The calls, and the runner's calls as they were made.
 */
function standIn(...answers: readonly Partial<GitResult>[]): { git: ChangeGit; calls: BufferedCall[] } {
  const calls: BufferedCall[] = []
  const run = (call: BufferedCall): Promise<GitResult> => {
    calls.push(call)
    return promiseResolve({ code: 0, stdout: Buffer.alloc(0), truncated: false, stderr: '', ...answers[calls.length - 1] })
  }
  return { git: changeGit({ run } as Pick<GitRunner, 'run'>, { id: 'r1', directory: join('data', 'r1.git'), hex: 40 }), calls }
}

/**
 * Writes a changeset as the log writes one.
 *
 * @param id - The commit's id.
 * @param subject - Its first line.
 * @param files - Each file's line of counts and path; none for a log read without the files.
 * @returns The bytes of the changeset.
 */
function logged(id: string, subject: string, files: readonly string[]): string {
  const head = `${[MARK, id, 'Ada Okafor', '1796774400', subject, PARENT].join(END)}${END}${END}`
  return files.length === 0 ? head : `${head}\n${files.join(END)}${END}`
}

// note: A read of four changesets that reached its bound inside the path of the third one's second file.
const CUT: Partial<GitResult> = {
  stdout: Buffer.from(
    `${logged(ID, 'newest', ['1\t0\ta.txt'])}${logged(PARENT, 'second', ['4\t2\tb.txt'])}${logged(THIRD, 'third', ['1\t0\tc.txt'])}2\t0\td.t`
  ),
  truncated: true,
  code: null,
}

// note: What Git answers when the third and the fourth are read again without their files.
const BARE: Partial<GitResult> = { stdout: Buffer.from(`${logged(THIRD, 'third', [])}${logged(FOURTH, 'oldest', [])}`) }

/**
 * Builds a changeset of some files.
 *
 * @param files - Each file as its path, the lines added and the lines removed.
 * @returns A change by Ada Okafor that touched exactly those files.
 */
function changeset(...files: readonly (readonly [string, number | null, number | null])[]): Changeset {
  return {
    id: ID,
    parents: [PARENT],
    author: 'Ada Okafor',
    time: 1796774400,
    subject: 'change',
    files: files.map(([path, added, removed]): TouchedFile => ({ path, added, removed })),
  }
}

describe('changeGit on a repository', () => {
  const temp = useTempDir({ scope: 'all' })
  const ids: Record<string, string> = {}
  let git: ChangeGit
  let runner: GitRunner
  let repository: PageRepository
  let bytes = 0

  /**
   * Reads the branch with the read that holds the files cut at a number of bytes, as a branch of many large changesets is cut at the
   * bound of a page.
   *
   * @param cap - The most bytes of that read.
   * @returns The changesets of the branch.
   */
  const cutAt = (cap: number): Promise<ChangesetList> =>
    changeGit({ run: (call) => runner.run(call.args.includes('--numstat') ? { ...call, capBytes: cap } : call) }, repository).changesets(
      ids['rename'] as string,
      0,
      10
    )

  before(async () => {
    const work = temp.mkdir('work')
    const client = gitClient(temp.mkdir('client'))
    const local = (...args: string[]): string => client.local(args, work).stdout.trim()
    local('init', '--quiet', '--initial-branch=main')
    temp.mkdir(join('work', 'src'))
    temp.mkdir(join('work', 'src', 'lib'))
    writeFileSync(join(work, 'README.md'), 'Widgets\n')
    writeFileSync(join(work, 'src', 'lib', 'render.ts'), 'a\nb\nc\n')
    local('add', '.')
    client.local(['commit', '--quiet', '-m', 'first\n\nThe body of the first message.'], work, { GIT_AUTHOR_DATE: '1796774400 +0000' })
    ids['first'] = local('rev-parse', 'HEAD')
    local('checkout', '--quiet', '-b', 'feature')
    client.commit(work, { [join('src', 'lib', 'render.ts')]: 'a\nB\nc\nd\n' }, 'feat: render more')
    temp.mkdir(join('work', 'docs'))
    client.commit(
      work,
      { [join('docs', 'first steps.md')]: 'Guide\n', 'logo.png': Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2]) },
      'docs: guide'
    )
    ids['feature'] = local('rev-parse', 'HEAD')
    local('checkout', '--quiet', 'main')
    local('merge', '--quiet', '--no-ff', 'feature', '-m', 'Merge feature')
    ids['merge'] = local('rev-parse', 'HEAD')
    local('commit', '--quiet', '--allow-empty', '-m', 'nothing')
    ids['nothing'] = local('rev-parse', 'HEAD')
    local('mv', 'README.md', 'READ.md')
    local('update-index', '--add', '--cacheinfo', `160000,${ids['first']},vendor`)
    local('commit', '--quiet', '-m', 'rename')
    ids['rename'] = local('rev-parse', 'HEAD')
    ids['tree'] = local('rev-parse', 'HEAD^{tree}')
    runner = createGitRunner({
      command: ['git'],
      layout: prepareDataDirectory(temp.mkdir('data')),
      inherited: process.env,
      outbound: { proxy: null, caFile: null },
      platform: process.platform,
      killTree: defaultKillTree(process.env['SystemRoot']),
      clock: SYSTEM_CLOCK,
      report: jest.fn(),
    })
    repository = { id: 'r1', directory: join(work, '.git'), hex: 40 }
    git = changeGit(runner, repository)
    // how: the size of the whole read is taken from Git itself, so the cuts below fall inside it whatever this Git writes
    const measure = async (call: BufferedCall): Promise<GitResult> => {
      const result = await runner.run(call)
      bytes = result.stdout.length
      return result
    }
    await changeGit({ run: measure }, repository).changesets(ids['rename'] as string, 0, 10)
  })

  it('reads the steps of a branch along its first parents, newest first', async () => {
    expect((await git.changesets(ids['rename'] as string, 0, 10)).sets.map((set) => set.subject)).toEqual([
      'rename',
      'nothing',
      'Merge feature',
      'first',
    ])
  })

  it('reads a merge as one changeset with everything it brought, a binary file without counts', async () => {
    expect((await git.changesets(ids['merge'] as string, 0, 1)).sets).toEqual([
      {
        id: ids['merge'],
        parents: [ids['first'], ids['feature']],
        author: 'Spec',
        time: expect.any(Number),
        subject: 'Merge feature',
        files: [
          { path: 'docs/first steps.md', added: 1, removed: 0 },
          { path: 'logo.png', added: null, removed: null },
          { path: 'src/lib/render.ts', added: 2, removed: 1 },
        ],
      },
    ])
  })

  it('reads the first commit as one without a parent that added its files, with the time it was authored and the first line of its message', async () => {
    expect((await git.changesets(ids['first'] as string, 0, 1)).sets).toEqual([
      {
        id: ids['first'],
        parents: [],
        author: 'Spec',
        time: 1796774400,
        subject: 'first',
        files: [
          { path: 'README.md', added: 1, removed: 0 },
          { path: 'src/lib/render.ts', added: 3, removed: 0 },
        ],
      },
    ])
  })

  it('reads a rename as a removal and an addition', async () => {
    expect((await git.changesets(ids['rename'] as string, 0, 1)).sets[0]?.files).toEqual([
      { path: 'READ.md', added: 1, removed: 0 },
      { path: 'README.md', added: 0, removed: 1 },
      { path: 'vendor', added: 1, removed: 0 },
    ])
  })

  it('reads a commit that changed nothing as a changeset without files', async () => {
    expect((await git.changesets(ids['nothing'] as string, 0, 1)).sets).toEqual([
      { id: ids['nothing'], parents: [ids['merge']], author: 'Spec', time: expect.any(Number), subject: 'nothing', files: [] },
    ])
  })

  it('skips the changesets it is told to and reads no more than it is asked for', async () => {
    expect((await git.changesets(ids['rename'] as string, 1, 2)).sets.map((set) => set.id)).toEqual([ids['nothing'], ids['merge']])
  })

  it('reads every changeset of a read within its bound with its files', async () => {
    expect((await git.changesets(ids['rename'] as string, 0, 10)).sets.map((set) => [set.subject, set.files?.length])).toEqual([
      ['rename', 3],
      ['nothing', 0],
      ['Merge feature', 3],
      ['first', 2],
    ])
  })

  it('keeps the files of the changesets a cut read held whole, and leaves out those of the one it was cut in', async () => {
    expect(
      (await cutAt(bytes - 1)).sets.map((set) => [set.subject, set.files === null ? 'not read' : `${set.files.length} files`])
    ).toEqual([
      ['rename', '3 files'],
      ['nothing', '0 files'],
      ['Merge feature', '3 files'],
      ['first', 'not read'],
    ])
  })

  it('reads every changeset as an uncut read does but for its files, when the read is cut inside the newest one', async () => {
    expect((await cutAt(1)).sets).toEqual(
      (await git.changesets(ids['rename'] as string, 0, 10)).sets.map((set) => ({ ...set, files: null }))
    )
  })

  it('reads the same changesets, each once and in order, wherever its read is cut', async () => {
    const wrong: number[] = []
    for (const cap of from({ length: ceil(bytes / 19) }, (_, at) => 1 + at * 19)) {
      const read = (await cutAt(cap)).sets.map((set) => set.id).join(' ')
      if (read !== [ids['rename'], ids['nothing'], ids['merge'], ids['first']].join(' ')) wrong.push(cap)
    }
    expect(wrong).toEqual([])
  })

  it('reads a merge without its patch when it reads without the files, so the changeset after the merge is not run into', async () => {
    const read: string[] = []
    const run = async (call: BufferedCall): Promise<GitResult> => {
      const result = await runner.run(call.args.includes('--numstat') ? { ...call, capBytes: 1 } : call)
      read.push(result.stdout.toString('utf8'))
      return result
    }
    await changeGit({ run }, repository).changesets(ids['merge'] as string, 0, 10)
    expect(read[1]?.split(END).filter((field) => field.includes('diff --git'))).toEqual([])
  })

  it('lists every file below a tree by its whole path, a submodule without a size', async () => {
    expect(await git.files(ids['tree'] as string)).toEqual({
      entries: [
        { mode: '100644', type: 'blob', id: expect.any(String), size: 8, name: 'READ.md' },
        { mode: '100644', type: 'blob', id: expect.any(String), size: 6, name: 'docs/first steps.md' },
        { mode: '100644', type: 'blob', id: expect.any(String), size: 7, name: 'logo.png' },
        { mode: '100644', type: 'blob', id: expect.any(String), size: 8, name: 'src/lib/render.ts' },
        { mode: '160000', type: 'commit', id: ids['first'], size: null, name: 'vendor' },
      ],
      truncated: false,
    })
  })
})

describe('changeGit', () => {
  it('reads changesets with flags of its own and the commit, and nothing else of a request', async () => {
    const { git, calls } = standIn({})
    await git.changesets(ID, 40, 20)
    expect(calls).toEqual([
      {
        args: ['--git-dir', join('data', 'r1.git'), ...LOG, ...FILES, ...FORMAT, '--skip=40', '--max-count=20', ID],
        repository: 'r1',
        timeoutMs: 10000,
        capBytes: LOG_BYTES,
        onCap: 'truncate',
      },
    ])
  })

  it('reads no changeset from a history that holds none past what was skipped', async () => {
    expect(await standIn({}).git.changesets(ID, 0, 20)).toEqual({ sets: [] })
  })

  it('reads every changeset of a read within its bound with its files', async () => {
    const stdout = Buffer.from(`${logged(ID, 'newest', ['1\t0\ta.txt', '-\t-\tlogo.png'])}${logged(PARENT, 'older', ['4\t2\tb.txt'])}`)
    expect(await standIn({ stdout }).git.changesets(ID, 0, 2)).toEqual({
      sets: [
        {
          id: ID,
          parents: [PARENT],
          author: 'Ada Okafor',
          time: 1796774400,
          subject: 'newest',
          files: [
            { path: 'a.txt', added: 1, removed: 0 },
            { path: 'logo.png', added: null, removed: null },
          ],
        },
        {
          id: PARENT,
          parents: [PARENT],
          author: 'Ada Okafor',
          time: 1796774400,
          subject: 'older',
          files: [{ path: 'b.txt', added: 4, removed: 2 }],
        },
      ],
    })
  })

  it('reads a path that holds tabs whole', async () => {
    const stdout = Buffer.from(logged(ID, 'tabs', ['3\t1\tnotes\twith\ttabs.txt']))
    expect((await standIn({ stdout }).git.changesets(ID, 0, 1)).sets[0]?.files).toEqual([
      { path: 'notes\twith\ttabs.txt', added: 3, removed: 1 },
    ])
  })

  it('reads a subject that is the mark of a changeset as a subject', async () => {
    const stdout = Buffer.from(`${logged(ID, MARK, ['1\t0\ta.txt'])}${logged(PARENT, 'older', [])}`)
    expect((await standIn({ stdout }).git.changesets(ID, 0, 2)).sets.map((set) => [set.subject, set.files?.length])).toEqual([
      [MARK, 1],
      ['older', 0],
    ])
  })

  it('reads once when the read was within its bound', async () => {
    const { git, calls } = standIn({ stdout: Buffer.from(logged(ID, 'whole', ['1\t0\ta.txt'])) })
    await git.changesets(ID, 0, 20)
    expect(calls).toHaveLength(1)
  })

  it('returns the changesets a cut read held whole with their files, then the rest without theirs, each once and in order', async () => {
    expect((await standIn(CUT, BARE).git.changesets(ID, 40, 20)).sets.map((set) => [set.id, set.files])).toEqual([
      [ID, [{ path: 'a.txt', added: 1, removed: 0 }]],
      [PARENT, [{ path: 'b.txt', added: 4, removed: 2 }]],
      [THIRD, null],
      [FOURTH, null],
    ])
  })

  it('reads a cut read again with nothing that asks for a diff, past exactly the changesets it held whole and for as many as are still asked for', async () => {
    const { git, calls } = standIn(CUT, BARE)
    await git.changesets(ID, 40, 20)
    expect(calls.map((call) => call.args.slice(2))).toEqual([
      [...LOG, ...FILES, ...FORMAT, '--skip=40', '--max-count=20', ID],
      [...LOG, ...FORMAT, '--skip=42', '--max-count=18', ID],
    ])
  })

  it('bounds the read without the files as it bounds the first', async () => {
    const { git, calls } = standIn(CUT, BARE)
    await git.changesets(ID, 40, 20)
    expect(calls[1]).toEqual({ args: expect.any(Array), repository: 'r1', timeoutMs: 10000, capBytes: LOG_BYTES, onCap: 'truncate' })
  })

  it('reads a changeset whose files were not read with everything else it is', async () => {
    expect((await standIn(CUT, BARE).git.changesets(ID, 40, 20)).sets[3]).toEqual({
      id: FOURTH,
      parents: [PARENT],
      author: 'Ada Okafor',
      time: 1796774400,
      subject: 'oldest',
      files: null,
    })
  })

  it('reads every changeset without its files when the read was cut inside the first one', async () => {
    const cut = { stdout: Buffer.from([MARK, ID, 'Ada Ok'].join(END)), truncated: true, code: null }
    const bare = { stdout: Buffer.from(`${logged(ID, 'newest', [])}${logged(PARENT, 'older', [])}`) }
    expect((await standIn(cut, bare).git.changesets(ID, 0, 2)).sets.map((set) => [set.id, set.files])).toEqual([
      [ID, null],
      [PARENT, null],
    ])
  })

  it('reads again from where it started when the read was cut inside the files of the first changeset', async () => {
    const { git, calls } = standIn(
      { stdout: Buffer.from(`${logged(ID, 'newest', ['1\t0\ta.txt'])}2\t0\tb.t`), truncated: true, code: null },
      BARE
    )
    await git.changesets(ID, 40, 20)
    expect(calls[1]?.args.slice(-3)).toEqual(['--skip=40', '--max-count=20', ID])
  })

  describe('a changeset whose header alone passes the bound', () => {
    // note: A read without the files cut inside the subject of its only changeset, and one cut inside the parents of its only changeset.
    const LONG_SUBJECT: Partial<GitResult> = {
      stdout: Buffer.from([MARK, THIRD, 'Ada Okafor', '1796774400', 'a long subj'].join(END)),
      truncated: true,
      code: null,
    }
    const MANY_PARENTS: Partial<GitResult> = {
      stdout: Buffer.from([MARK, THIRD, 'Ada Okafor', '1796774400', 'octopus', `${PARENT} ${FOURTH} ${ID.slice(0, 7)}`].join(END)),
      truncated: true,
      code: null,
    }

    it('keeps it as far as it was read, and reads on past it, so the page holds as many as it asked for', async () => {
      const after = { stdout: Buffer.from(logged(FOURTH, 'oldest', [])) }
      expect((await standIn(CUT, LONG_SUBJECT, after).git.changesets(ID, 40, 4)).sets.map((set) => [set.id, set.subject])).toEqual([
        [ID, 'newest'],
        [PARENT, 'second'],
        [THIRD, 'a long subj'],
        [FOURTH, 'oldest'],
      ])
    })

    it('reads on from the changeset after it', async () => {
      const { git, calls } = standIn(CUT, LONG_SUBJECT, { stdout: Buffer.from(logged(FOURTH, 'oldest', [])) })
      await git.changesets(ID, 40, 4)
      expect(calls[2]?.args.slice(-3)).toEqual(['--skip=43', '--max-count=1', ID])
    })

    it('reads one whose parents were cut as a merge, with everything a row says', async () => {
      expect((await standIn(CUT, MANY_PARENTS).git.changesets(ID, 40, 3)).sets[2]).toEqual({
        id: THIRD,
        parents: [PARENT, FOURTH, ID.slice(0, 7)],
        author: 'Ada Okafor',
        time: 1796774400,
        subject: 'octopus',
        files: null,
      })
    })

    it('stops where a cut read holds no changeset at all', async () => {
      const { git, calls } = standIn(CUT, { stdout: Buffer.alloc(0), truncated: true, code: null })
      await git.changesets(ID, 40, 20)
      expect(calls).toHaveLength(2)
    })

    it('reads a changeset cut right after its id with nothing else it is', async () => {
      const bare = { stdout: Buffer.from([MARK, THIRD].join(END)), truncated: true, code: null }
      expect((await standIn(CUT, bare).git.changesets(ID, 40, 3)).sets[2]).toEqual({
        id: THIRD,
        parents: [],
        author: '',
        time: 0,
        subject: '',
        files: null,
      })
    })
  })

  it('fails when Git fails', async () => {
    await expect(standIn({ code: 128 }).git.changesets(ID, 0, 20)).rejects.toThrow('a Git call of a page failed')
  })

  it('fails when Git fails at the read without the files', async () => {
    await expect(standIn(CUT, { code: 128 }).git.changesets(ID, 0, 20)).rejects.toThrow('a Git call of a page failed')
  })

  it('lists the files of a tree with flags of its own and the tree', async () => {
    const { git, calls } = standIn({})
    await git.files(ID)
    expect(calls).toEqual([
      {
        args: ['--git-dir', join('data', 'r1.git'), 'ls-tree', '-r', '-z', '-l', ID],
        repository: 'r1',
        timeoutMs: 10000,
        capBytes: TREE_BYTES,
        onCap: 'truncate',
      },
    ])
  })

  it('leaves out the entry a listing was cut in, and says the listing is cut', async () => {
    const stdout = Buffer.from(`100644 blob ${ID}       8\tREADME.md\u0000100644 blob ${PARENT}      12\tsrc/ind`)
    expect(await standIn({ stdout, truncated: true, code: null }).git.files(ID)).toEqual({
      entries: [{ mode: '100644', type: 'blob', id: ID, size: 8, name: 'README.md' }],
      truncated: true,
    })
  })

  it('fails to list the files of a tree the repository lacks', async () => {
    await expect(standIn({ code: 128 }).git.files(ID)).rejects.toThrow('a Git call of a page failed')
  })
})

describe('touchesOf', () => {
  const sets = [
    changeset(['src/lib/render.ts', 10, 2], ['logo.png', null, null], ['README.md', 1, 0]),
    changeset(['src/lib/render.ts', 40, 40], ['src/index.ts', 3, 0], ['docs/guide.md', 5, 1]),
  ]

  it('reads every file by its path and every directory on the way to one by its path and a slash, each at the newest changeset that touched it', () => {
    expect([...touchesOf(sets)]).toEqual([
      ['src/lib/render.ts', { set: 0, lines: 12 }],
      ['src/', { set: 0, lines: null }],
      ['src/lib/', { set: 0, lines: null }],
      ['logo.png', { set: 0, lines: null }],
      ['README.md', { set: 0, lines: 1 }],
      ['src/index.ts', { set: 1, lines: 3 }],
      ['docs/guide.md', { set: 1, lines: 6 }],
      ['docs/', { set: 1, lines: null }],
    ])
  })

  it('reads the latest changeset alone for the marks on a listing', () => {
    expect(touchesOf(sets.slice(0, 1)).get('src/')).toEqual({ set: 0, lines: null })
  })

  it('reads no touch from a changeset whose files were not read, and still counts it among the changesets', () => {
    expect([...touchesOf([changeset(['README.md', 1, 0]), { ...changeset(), files: null }, changeset(['src/index.ts', 3, 0])])]).toEqual([
      ['README.md', { set: 0, lines: 1 }],
      ['src/index.ts', { set: 2, lines: 3 }],
      ['src/', { set: 2, lines: null }],
    ])
  })

  it('reads nothing from no changesets', () => {
    expect(touchesOf([]).size).toBe(0)
  })
})

describe('heatOf', () => {
  const touches = touchesOf([
    changeset(
      ['slight.ts', 5, 3],
      ['more.ts', 8, 1],
      ['much.ts', 60, 4],
      ['rewritten.ts', 33, 32],
      ['mode.sh', 0, 0],
      ['logo.png', null, null],
      ['src/lib/render.ts', 100, 0]
    ),
    changeset(['older.ts', 500, 0], ['docs/guide.md', 1, 0]),
  ])

  it.each([
    ['a file of which up to 8 lines changed', 'slight.ts', 1],
    ['a file of which 9 lines changed', 'more.ts', 2],
    ['a file of which up to 64 lines changed', 'much.ts', 2],
    ['a file of which 65 lines changed', 'rewritten.ts', 3],
    ['a file of which no line changed, as when its mode did', 'mode.sh', 1],
    ['a binary file, which has no lines to count', 'logo.png', 2],
    ['a file below directories', 'src/lib/render.ts', 3],
    ['a file an older changeset touched', 'older.ts', 'none'],
    ['a file no changeset read touched', 'README.md', 'none'],
    ['a file named as a directory that holds what changed', 'src', 'none'],
  ] as const)('marks %s', (_name, path, heat) => {
    expect(heatOf(touches, path, false)).toBe(heat)
  })

  it.each([
    ['a directory that holds what the latest changeset changed', 'src', 'in'],
    ['a directory further down on the way to it', 'src/lib', 'in'],
    ['a directory only an older changeset changed something in', 'docs', 'none'],
    ['a directory no changeset read touched', 'test', 'none'],
    ['a directory named as a file that changed', 'slight.ts', 'none'],
  ] as const)('marks %s', (_name, path, heat) => {
    expect(heatOf(touches, path, true)).toBe(heat)
  })
})
