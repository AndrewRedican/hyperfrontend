import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { afterEach, beforeEach } from 'node:test'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { recoverStaged, setAsideStaged } from './set-aside'

const MANIFEST = 'ws/libs/a/package.json'

describe('setAsideStaged in a real repository', () => {
  const dir = useTempDir({ prefix: 'hf-versioning-aside-' })

  /**
   * Runs Git in the repository and answers what it printed, trimmed.
   *
   * @param args - The arguments after `git`
   * @param input - What Git reads on its standard input
   * @returns The standard output, trimmed
   */
  const git = (args: readonly string[], input?: string): string =>
    execFileSync('git', args, { cwd: dir.resolve('repo'), encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe'] }).trim()

  /**
   * Every index entry with its mode, object and flags, as Git's bytes.
   *
   * @returns The output of `ls-files -s -v -z`
   */
  const entries = (): Buffer => execFileSync('git', ['ls-files', '-s', '-v', '-z'], { cwd: dir.resolve('repo') })

  /**
   * Calls a function and answers what it threw.
   *
   * @param action - What to call
   * @returns The error thrown, or undefined
   */
  const thrown = (action: () => unknown): Error | undefined => {
    try {
      action()
    } catch (error) {
      return error as Error
    }
    return undefined
  }

  /**
   * What the index and the working tree hold against HEAD, as a person reads them.
   *
   * @returns The staged and unstaged differences
   */
  const staging = (): { staged: string; unstaged: string } => ({ staged: git(['diff', '--cached']), unstaged: git(['diff']) })

  // how: a repository whose workspace sits one directory below its root; the person has staged part of notes.md, a deletion, a rename and a new file
  beforeEach(() => {
    jest.stubEnv('GIT_CONFIG_NOSYSTEM', '1')
    jest.stubEnv('GIT_CONFIG_GLOBAL', dir.write('global.gitconfig', ''))
    for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) jest.stubEnv(name, undefined)
    dir.write(`repo/${MANIFEST}`, '{ "version": "1.0.0" }\n')
    dir.write('repo/notes.md', 'one\ntwo\n')
    dir.write('repo/gone.md', 'gone\n')
    dir.write('repo/old.md', 'moved\n')
    git(['init', '-q', '-b', 'main'])
    for (const [key, value] of [
      ['user.name', 'Spec'],
      ['user.email', 'spec@example.com'],
      ['commit.gpgsign', 'false'],
    ]) {
      git(['config', key as string, value as string])
    }
    git(['add', '-A'])
    git(['commit', '-q', '-m', 'chore: start'])
    dir.write('repo/notes.md', 'one staged\ntwo\n')
    git(['add', 'notes.md'])
    dir.write('repo/notes.md', 'one staged\ntwo unstaged\n')
    git(['rm', '-q', 'gone.md'])
    git(['mv', 'old.md', 'new.md'])
    dir.write('repo/fresh.md', 'fresh\n')
    git(['add', 'fresh.md'])
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  /**
   * Writes the release's manifest, as a flow would.
   */
  const writeRelease = (): void => {
    dir.write(`repo/${MANIFEST}`, '{ "version": "1.1.0" }\n')
  }

  it('sets aside everything staged outside the kept paths', () => {
    setAsideStaged({ cwd: dir.resolve('repo'), keep: [MANIFEST] })

    expect(git(['diff', '--cached', '--name-only'])).toBe('')
  })

  it('leaves the working tree as it was', () => {
    setAsideStaged({ cwd: dir.resolve('repo'), keep: [MANIFEST] })

    expect({
      notes: readFileSync(dir.resolve('repo/notes.md'), 'utf8'),
      present: ['fresh.md', 'new.md', 'gone.md', 'old.md'].filter((name) => existsSync(dir.resolve(`repo/${name}`))),
    }).toEqual({ notes: 'one staged\ntwo unstaged\n', present: ['fresh.md', 'new.md'] })
  })

  it('leaves a kept path staged', () => {
    writeRelease()
    git(['add', MANIFEST])

    setAsideStaged({ cwd: dir.resolve('repo'), keep: [MANIFEST] })

    expect(git(['diff', '--cached', '--name-only'])).toBe(MANIFEST)
  })

  it('puts back a partial staging, a deletion, a rename and a new file exactly', () => {
    const before = staging()
    setAsideStaged({ cwd: dir.resolve('repo'), keep: [MANIFEST] }).restore()

    expect(staging()).toEqual(before)
  })

  it('puts back what it set aside after the kept files were committed', () => {
    const before = git(['diff', '--cached'])
    const aside = setAsideStaged({ cwd: dir.resolve('repo'), keep: [MANIFEST] })
    writeRelease()
    git(['add', MANIFEST])
    git(['commit', '-q', '-m', 'chore(lib-a): release version 1.1.0'])
    aside.restore()

    expect(git(['diff', '--cached'])).toBe(before)
  })

  it('names the paths put back', () => {
    const outcome = setAsideStaged({ cwd: dir.resolve('repo'), keep: [MANIFEST] }).restore()

    expect(outcome).toEqual({ restored: ['fresh.md', 'gone.md', 'new.md', 'notes.md', 'old.md'], superseded: [] })
  })

  it('leaves a path set aside and then committed as the commit holds it', () => {
    const aside = setAsideStaged({ cwd: dir.resolve('repo'), keep: [] })
    writeRelease()
    git(['add', MANIFEST, 'notes.md'])
    git(['commit', '-q', '-m', 'chore(lib-a): release version 1.1.0'])

    expect(aside.restore().superseded).toEqual(['notes.md'])
  })

  it('does not stage again a path committed after it was set aside', () => {
    const aside = setAsideStaged({ cwd: dir.resolve('repo'), keep: [] })
    git(['add', 'notes.md'])
    git(['commit', '-q', '-m', 'chore: notes'])
    aside.restore()

    expect(git(['diff', '--cached', '--name-only', '--', 'notes.md'])).toBe('')
  })

  it('sets aside everything staged when it keeps nothing', () => {
    writeRelease()
    git(['add', MANIFEST])

    expect(setAsideStaged({ cwd: dir.resolve('repo'), keep: [] }).snapshot?.paths).toContain(MANIFEST)
  })

  it('touches nothing when nothing staged lies outside the kept paths', () => {
    const aside = setAsideStaged({ cwd: dir.resolve('repo'), keep: ['notes.md', 'gone.md', 'old.md', 'new.md', 'fresh.md'] })

    expect({ snapshot: aside.snapshot, outcome: aside.restore() }).toEqual({ snapshot: null, outcome: { restored: [], superseded: [] } })
  })

  it('sets aside a file staged above a workspace below the repository root', () => {
    setAsideStaged({ cwd: dir.resolve('repo/ws'), keep: ['libs/a/package.json'] })

    expect(git(['diff', '--cached', '--name-only'])).toBe('')
  })

  it('keeps a path named from a workspace below the repository root', () => {
    writeRelease()
    git(['add', MANIFEST])

    setAsideStaged({ cwd: dir.resolve('repo/ws'), keep: ['libs/a/package.json'] })

    expect(git(['diff', '--cached', '--name-only'])).toBe(MANIFEST)
  })

  it('records both trees in a file under the Git directory until the changes are back', () => {
    const head = git(['rev-parse', 'HEAD^{tree}'])
    const snapshot = setAsideStaged({ cwd: dir.resolve('repo'), keep: [MANIFEST] }).snapshot

    expect(readFileSync(dir.resolve('repo/.git/versioning-set-aside'), 'utf8')).toBe(`tree ${snapshot?.tree}\nhead ${head}\n`)
  })

  it('deletes the file once the changes are back', () => {
    setAsideStaged({ cwd: dir.resolve('repo'), keep: [MANIFEST] }).restore()

    expect(existsSync(dir.resolve('repo/.git/versioning-set-aside'))).toBe(false)
  })

  it('writes no file when nothing is set aside', () => {
    setAsideStaged({ cwd: dir.resolve('repo'), keep: ['notes.md', 'gone.md', 'old.md', 'new.md', 'fresh.md'] })

    expect(existsSync(dir.resolve('repo/.git/versioning-set-aside'))).toBe(false)
  })

  it('puts back names a shell would read otherwise after a lost run and a commit', () => {
    dir.write("repo/it's.md", 'quote\n')
    dir.write('repo/a(b).md', 'parens\n')
    git(['add', '--', "it's.md", 'a(b).md'])
    const before = staging()
    setAsideStaged({ cwd: dir.resolve('repo'), keep: [MANIFEST] })
    writeRelease()
    git(['add', MANIFEST])
    git(['commit', '-q', '-m', 'chore(lib-a): release version 1.1.0'])
    recoverStaged({ cwd: dir.resolve('repo') })

    expect(staging()).toEqual(before)
  })

  it('never reverts what a release committed after a lost run that kept nothing', () => {
    writeRelease()
    git(['add', MANIFEST])
    setAsideStaged({ cwd: dir.resolve('repo'), keep: [] })
    dir.write(`repo/${MANIFEST}`, '{ "version": "1.2.0" }\n')
    git(['add', MANIFEST])
    git(['commit', '-q', '-m', 'chore(lib-a): release version 1.2.0'])
    recoverStaged({ cwd: dir.resolve('repo') })

    expect(git(['diff', '--cached', '--name-only', '--', MANIFEST])).toBe('')
  })

  it('names what it left after a lost run as superseded', () => {
    writeRelease()
    git(['add', MANIFEST])
    setAsideStaged({ cwd: dir.resolve('repo'), keep: [] })
    dir.write(`repo/${MANIFEST}`, '{ "version": "1.2.0" }\n')
    git(['add', MANIFEST])
    git(['commit', '-q', '-m', 'chore(lib-a): release version 1.2.0'])

    expect(recoverStaged({ cwd: dir.resolve('repo') })?.superseded).toEqual([MANIFEST])
  })

  it('deletes the file once it recovered', () => {
    setAsideStaged({ cwd: dir.resolve('repo'), keep: [MANIFEST] })
    recoverStaged({ cwd: dir.resolve('repo') })

    expect(existsSync(dir.resolve('repo/.git/versioning-set-aside'))).toBe(false)
  })

  it('answers null when no run left anything set aside', () => {
    expect(recoverStaged({ cwd: dir.resolve('repo') })).toBeNull()
  })

  it('puts back what a lost run left before it sets aside again', () => {
    const before = staging()
    setAsideStaged({ cwd: dir.resolve('repo'), keep: [MANIFEST] })
    setAsideStaged({ cwd: dir.resolve('repo'), keep: [MANIFEST] }).restore()

    expect(staging()).toEqual(before)
  })

  it('reports what a lost run left and it put back', () => {
    setAsideStaged({ cwd: dir.resolve('repo'), keep: [MANIFEST] })

    expect(setAsideStaged({ cwd: dir.resolve('repo'), keep: [MANIFEST] }).recovered?.restored).toEqual([
      'fresh.md',
      'gone.md',
      'new.md',
      'notes.md',
      'old.md',
    ])
  })

  it('refuses a file that is not a snapshot, leaving it in place', () => {
    dir.write('repo/.git/versioning-set-aside', 'tree; rm -rf /\n')

    expect(thrown(() => recoverStaged({ cwd: dir.resolve('repo') }))?.message).toContain('is not a snapshot of staged changes')
  })

  it('puts back a directory that became a file and a file that became a directory', () => {
    git(['commit', '-q', '-m', 'chore: settle'])
    dir.write('repo/dir/inner.md', 'inner\n')
    dir.write('repo/file', 'file\n')
    git(['add', '-A'])
    git(['commit', '-q', '-m', 'chore: shapes'])
    git(['rm', '-q', '-r', '--cached', 'dir', 'file'])
    execFileSync('rm', ['-r', dir.resolve('repo/dir'), dir.resolve('repo/file')])
    dir.write('repo/dir', 'now a file\n')
    dir.write('repo/file/inner.md', 'now a directory\n')
    git(['add', '-A', 'dir', 'file'])
    const before = entries()
    setAsideStaged({ cwd: dir.resolve('repo'), keep: [MANIFEST] }).restore()

    expect(entries().equals(before)).toBe(true)
  })

  it('sets aside a directory that became a file', () => {
    git(['commit', '-q', '-m', 'chore: settle'])
    dir.write('repo/dir/inner.md', 'inner\n')
    git(['add', '-A'])
    git(['commit', '-q', '-m', 'chore: shapes'])
    git(['rm', '-q', '-r', '--cached', 'dir'])
    execFileSync('rm', ['-r', dir.resolve('repo/dir')])
    dir.write('repo/dir', 'now a file\n')
    git(['add', 'dir'])
    setAsideStaged({ cwd: dir.resolve('repo'), keep: [MANIFEST] })

    expect(git(['diff', '--cached', '--name-only'])).toBe('')
  })

  it('puts back a name that is not UTF-8 byte for byte', () => {
    writeFileSync(Buffer.concat([Buffer.from(dir.resolve('repo/caf')), Buffer.from([0xe9]), Buffer.from('.md')]), 'latin1\n')
    git(['add', '-A'])
    const before = entries()
    setAsideStaged({ cwd: dir.resolve('repo'), keep: [MANIFEST] }).restore()

    expect(entries().equals(before)).toBe(true)
  })

  it('sets aside more staged paths than a megabyte of output lists', () => {
    const blob = git(['hash-object', '-w', '--stdin'], 'many\n')
    const many = Array.from({ length: 15000 }, (_, at) => `100644 ${blob}\tmany/a-path-long-enough-to-fill-a-megabyte-of-raw-diff-${at}.md`)
    git(['update-index', '--index-info'], `${many.join('\n')}\n`)

    expect(setAsideStaged({ cwd: dir.resolve('repo'), keep: [MANIFEST] }).snapshot?.paths.length).toBe(15005)
  })

  it('refuses to set aside a path marked skip-worktree, leaving the index as it was', () => {
    git(['update-index', '--skip-worktree', 'notes.md'])
    const before = entries()

    expect({
      refusal: thrown(() => setAsideStaged({ cwd: dir.resolve('repo'), keep: [MANIFEST] }))?.message,
      unchanged: entries().equals(before),
    }).toEqual({ refusal: expect.stringContaining('Cannot set aside notes.md'), unchanged: true })
  })

  it('refuses to set aside a path marked assume-unchanged', () => {
    git(['update-index', '--assume-unchanged', 'notes.md'])

    expect(thrown(() => setAsideStaged({ cwd: dir.resolve('repo'), keep: [MANIFEST] }))?.message).toContain('Cannot set aside notes.md')
  })

  it('sets aside around a marked path it keeps', () => {
    git(['update-index', '--skip-worktree', 'notes.md'])

    expect(setAsideStaged({ cwd: dir.resolve('repo'), keep: ['notes.md'] }).snapshot?.paths).toEqual([
      'fresh.md',
      'gone.md',
      'new.md',
      'old.md',
    ])
  })

  it('puts back what it set aside when Git still shows something staged afterwards', () => {
    const before = staging()
    // how: a hook that stages fresh.md again each time the index is written, once
    dir.write('repo/.git/hooks/post-index-change', '#!/bin/sh\n[ -n "$RESTAGED" ] && exit 0\nRESTAGED=1 git add fresh.md\n')
    execFileSync('chmod', ['+x', dir.resolve('repo/.git/hooks/post-index-change')])
    thrown(() => setAsideStaged({ cwd: dir.resolve('repo'), keep: [MANIFEST] }))
    dir.write('repo/.git/hooks/post-index-change', '#!/bin/sh\n')

    expect(staging()).toEqual(before)
  })

  it('refuses when Git still shows something staged afterwards', () => {
    dir.write('repo/.git/hooks/post-index-change', '#!/bin/sh\n[ -n "$RESTAGED" ] && exit 0\nRESTAGED=1 git add fresh.md\n')
    execFileSync('chmod', ['+x', dir.resolve('repo/.git/hooks/post-index-change')])

    expect(thrown(() => setAsideStaged({ cwd: dir.resolve('repo'), keep: [MANIFEST] }))?.message).toBe(
      'Could not set aside fresh.md: Git still shows them staged; what was set aside is staged again'
    )
  })

  it('deletes the file when Git still shows something staged afterwards', () => {
    dir.write('repo/.git/hooks/post-index-change', '#!/bin/sh\n[ -n "$RESTAGED" ] && exit 0\nRESTAGED=1 git add fresh.md\n')
    execFileSync('chmod', ['+x', dir.resolve('repo/.git/hooks/post-index-change')])
    thrown(() => setAsideStaged({ cwd: dir.resolve('repo'), keep: [MANIFEST] }))

    expect(existsSync(dir.resolve('repo/.git/versioning-set-aside'))).toBe(false)
  })

  it('reads the kept paths as names when Git is told to read pathspecs literally', () => {
    jest.stubEnv('GIT_LITERAL_PATHSPECS', '1')
    setAsideStaged({ cwd: dir.resolve('repo'), keep: [MANIFEST] })

    expect(git(['diff', '--cached', '--name-only'])).toBe('')
  })

  it('answers the first outcome when restored twice', () => {
    const aside = setAsideStaged({ cwd: dir.resolve('repo'), keep: [MANIFEST] })
    const first = aside.restore()
    git(['reset', '-q'])

    expect(aside.restore()).toBe(first)
  })

  it('leaves an entry added with intent in place', () => {
    dir.write('repo/intent.md', 'intent\n')
    git(['add', '-N', 'intent.md'])

    setAsideStaged({ cwd: dir.resolve('repo'), keep: [] })

    expect(git(['diff', '--name-only', '--', 'intent.md'])).toBe('intent.md')
  })

  it('refuses to set aside during a merge, leaving the index as it was', () => {
    const before = git(['diff', '--cached'])
    dir.write('repo/.git/MERGE_HEAD', `${git(['rev-parse', 'HEAD'])}\n`)

    let refusal: unknown
    try {
      setAsideStaged({ cwd: dir.resolve('repo'), keep: [MANIFEST] })
    } catch (error) {
      refusal = error
    }

    expect({ refused: refusal instanceof Error, staged: git(['diff', '--cached']) }).toEqual({ refused: true, staged: before })
  })

  it('refuses to set aside while another Git process holds the index, leaving it as it was', () => {
    const before = git(['diff', '--cached'])
    dir.write('repo/.git/index.lock', '')

    let refusal: unknown
    try {
      setAsideStaged({ cwd: dir.resolve('repo'), keep: [MANIFEST] })
    } catch (error) {
      refusal = error
    }

    expect({ refused: refusal instanceof Error, staged: git(['diff', '--cached']) }).toEqual({ refused: true, staged: before })
  })

  it('refuses to set aside during a cherry-pick', () => {
    dir.write('repo/.git/CHERRY_PICK_HEAD', `${git(['rev-parse', 'HEAD'])}\n`)

    expect(thrown(() => setAsideStaged({ cwd: dir.resolve('repo'), keep: [MANIFEST] }))?.message).toContain(
      'during cherry-pick-in-progress'
    )
  })

  it('names the file that keeps the changes when it cannot restore', () => {
    const aside = setAsideStaged({ cwd: dir.resolve('repo'), keep: [MANIFEST] })
    dir.write('repo/.git/index.lock', '')

    expect(() => aside.restore()).toThrow('versioning-set-aside keeps them; the next set-aside, or recoverStaged, puts them back')
  })

  it('keeps the file when it cannot restore', () => {
    const aside = setAsideStaged({ cwd: dir.resolve('repo'), keep: [MANIFEST] })
    dir.write('repo/.git/index.lock', '')
    thrown(() => aside.restore())

    expect(existsSync(dir.resolve('repo/.git/versioning-set-aside'))).toBe(true)
  })

  it('deletes the file when Git refuses to write the index, leaving it as it was', () => {
    const real = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim()
    // how: a git ahead on the PATH that refuses update-index alone, after the snapshot is written
    dir.write('bin/git', `#!/bin/sh\n[ "$1" = update-index ] && { echo 'fatal: refused' >&2; exit 128; }\nexec ${real} "$@"\n`)
    execFileSync('chmod', ['+x', dir.resolve('bin/git')])
    const before = entries()
    jest.stubEnv('PATH', `${dir.resolve('bin')}:${process.env['PATH']}`)
    thrown(() => setAsideStaged({ cwd: dir.resolve('repo'), keep: [MANIFEST] }))

    expect({ file: existsSync(dir.resolve('repo/.git/versioning-set-aside')), unchanged: entries().equals(before) }).toEqual({
      file: false,
      unchanged: true,
    })
  })

  it('refuses a kept path holding a character outside the accepted set', () => {
    expect(() => setAsideStaged({ cwd: dir.resolve('repo'), keep: ['package$name.json'] })).toThrow('Invalid character in path')
  })

  it('puts back the whole index on a branch with no commit yet', () => {
    git(['update-ref', '-d', 'HEAD'])
    const before = entries()
    setAsideStaged({ cwd: dir.resolve('repo'), keep: [MANIFEST] }).restore()

    expect(entries().equals(before)).toBe(true)
  })

  it('sets aside everything but the kept path on a branch with no commit yet', () => {
    git(['update-ref', '-d', 'HEAD'])
    setAsideStaged({ cwd: dir.resolve('repo'), keep: [MANIFEST] })

    expect(git(['ls-files'])).toBe(MANIFEST)
  })
})
