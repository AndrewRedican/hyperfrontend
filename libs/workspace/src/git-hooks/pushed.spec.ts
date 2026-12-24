import type { Git } from './staged'
import { Readable } from 'node:stream'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { pushedAway, pushedByName, pushedLines, refusedPush, refusedSteps } from './pushed'
import { gitIn } from './staged'

/** A local name of a deleted ref. */
const ZEROS = '0'.repeat(40)

/** The arguments Git gives the pre-push hook. */
const ARGS = ['origin', 'git@example.com:acme/repo.git']

describe('the lines Git writes to the pre-push hook', () => {
  it('reads every byte Git wrote', async () => {
    const lines = ['refs/heads/main a refs/heads/main b\n', 'refs/heads/next c refs/heads/next d\n']
    expect((await pushedLines(Readable.from(lines), ARGS))?.toString('utf8')).toBe(lines.join(''))
  })

  it('reads nothing on a terminal', async () => {
    const terminal = Readable.from(['refs/heads/main a refs/heads/main b\n']) as Readable & { isTTY?: boolean }
    terminal.isTTY = true
    expect(await pushedLines(terminal, ARGS)).toBeNull()
  })

  it('reads nothing for a rehearsal without the arguments Git passes', async () => {
    expect(await pushedLines(Readable.from(['refs/heads/main a refs/heads/main b\n']), [])).toBeNull()
  })

  it('reads an empty input as no lines', async () => {
    expect((await pushedLines(Readable.from([]), ARGS))?.length).toBe(0)
  })
})

/** A repository of a spec, and its two commits. */
interface Repository {
  /** Runs git in it. */
  readonly git: Git
  /** The commit of main, checked out. */
  readonly main: string
  /** The commit of feature, one ahead of main. */
  readonly feature: string
}

/**
 * Makes a directory a repository with main checked out and a feature branch one commit ahead.
 *
 * @param path - The directory
 * @returns Runs git in it, and the two commits
 */
function repositoryIn(path: string): Repository {
  const git = gitIn(path)
  const commit = (...args: string[]): string =>
    git(['-c', 'user.name=Spec', '-c', 'user.email=spec@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', ...args])
  git(['init', '-q', '-b', 'main'])
  git(['add', '-A'])
  commit('-m', 'main')
  const main = git(['rev-parse', 'HEAD']).trim()
  git(['checkout', '-q', '-b', 'feature'])
  commit('--allow-empty', '-m', 'feature')
  const feature = git(['rev-parse', 'HEAD']).trim()
  git(['checkout', '-q', 'main'])
  return { git, main, feature }
}

describe('what a push carries', () => {
  const dir = useTempDir({ tree: { 'version.txt': 'main\n' } })
  const repository = (): Repository => repositoryIn(dir.path)

  it('pushes nothing away when the push carries the commit checked out', () => {
    const { git, main } = repository()
    expect(pushedAway(`refs/heads/main ${main} refs/heads/main ${ZEROS}\n`, git)).toEqual({ away: [], head: main, branch: 'main' })
  })

  it('pushes nothing away for HEAD pushed to a branch of another name', () => {
    const { git, main } = repository()
    expect(pushedAway(`HEAD ${main} refs/heads/release ${ZEROS}\n`, git).away).toEqual([])
  })

  it('names a branch whose commit is not the one checked out, with what was pushed to it', () => {
    const { git, feature } = repository()
    expect(pushedAway(`refs/heads/feature ${feature} refs/heads/feature ${ZEROS}\n`, git).away).toEqual([
      { local: 'refs/heads/feature', ref: 'refs/heads/feature', commit: feature },
    ])
  })

  it('counts a force push by the commit it pushes', () => {
    const { git, main, feature } = repository()
    expect(pushedAway(`refs/heads/feature ${feature} refs/heads/main ${main}\n`, git).away).toEqual([
      { local: 'refs/heads/feature', ref: 'refs/heads/main', commit: feature },
    ])
  })

  it('names every branch pushed away, and none pushed with the commit checked out', () => {
    const { git, main, feature } = repository()
    const lines = [
      `refs/heads/main ${main} refs/heads/main ${ZEROS}`,
      `refs/heads/feature ${feature} refs/heads/feature ${ZEROS}`,
      `refs/heads/feature ${feature} refs/heads/copy ${ZEROS}`,
    ]
    expect(pushedAway(`${lines.join('\n')}\n`, git).away.map((branch) => branch.ref)).toEqual(['refs/heads/feature', 'refs/heads/copy'])
  })

  it.each([
    ['a deleted branch', `(delete) ${ZEROS} refs/heads/old ${'1'.repeat(40)}`],
    ['a tag', `refs/tags/v1 ${'2'.repeat(40)} refs/tags/v1 ${ZEROS}`],
    ['notes', `refs/notes/commits ${'3'.repeat(40)} refs/notes/commits ${ZEROS}`],
    ["Gerrit's project configuration", `refs/meta/config ${'4'.repeat(40)} refs/meta/config ${ZEROS}`],
    ['a commit for review on Gerrit', `refs/heads/feature ${'5'.repeat(40)} refs/for/main ${ZEROS}`],
    ['a ref of a namespace of its own', `refs/heads/feature ${'6'.repeat(40)} refs/sandbox/feature ${ZEROS}`],
    ['a blank line', ''],
  ])('pushes nothing away for %s', (_, line) => {
    const { git } = repository()
    expect(pushedAway(`${line}\n`, git).away).toEqual([])
  })

  it('counts every branch as pushed away from a branch that has no commit yet', () => {
    const { git, main } = repository()
    git(['checkout', '-q', '--orphan', 'empty'])
    expect(pushedAway(`refs/heads/main ${main} refs/heads/main ${ZEROS}\n`, git)).toEqual({
      away: [{ local: 'refs/heads/main', ref: 'refs/heads/main', commit: main }],
      head: null,
      branch: 'empty',
    })
  })

  it('reads no branch on a detached HEAD', () => {
    const { git, main, feature } = repository()
    git(['checkout', '-q', '--detach', main])
    expect(pushedAway(`refs/heads/feature ${feature} refs/heads/feature ${ZEROS}\n`, git).branch).toBeNull()
  })
})

describe('what hf push sends by name', () => {
  const dir = useTempDir({ tree: { 'version.txt': 'main\n' } })
  const repository = (): Repository => repositoryIn(dir.path)

  it('names a branch pushed by its name while another is checked out', () => {
    const { git, main, feature } = repository()
    expect(pushedByName(['origin', 'feature'], git)).toEqual({
      away: [{ local: 'refs/heads/feature', ref: 'refs/heads/feature', commit: feature }],
      head: main,
      branch: 'main',
    })
  })

  it('names a branch pushed by its name even at the commit checked out, since a push step moves HEAD', () => {
    const { git, main } = repository()
    git(['branch', 'twin'])
    expect(pushedByName(['origin', 'twin'], git).away).toEqual([{ local: 'refs/heads/twin', ref: 'refs/heads/twin', commit: main }])
  })

  it('names the branch a forced refspec sends to under another name', () => {
    const { git, feature } = repository()
    expect(pushedByName(['-u', '-o', 'ci.skip', 'origin', '+feature:release'], git).away).toEqual([
      { local: 'refs/heads/feature', ref: 'refs/heads/release', commit: feature },
    ])
  })

  it('names a commit sent to a branch written in full', () => {
    const { git, feature } = repository()
    expect(pushedByName(['origin', `${feature}:refs/heads/main`], git).away).toEqual([
      { local: feature, ref: 'refs/heads/main', commit: feature },
    ])
  })

  it.each([
    ['the branch checked out', ['origin', 'main']],
    ['HEAD to another name', ['origin', 'HEAD:release']],
    ['the branch checked out to another name', ['origin', 'main:release']],
    ['a deletion', ['origin', ':feature']],
    ['a name after the word tag', ['origin', 'tag', 'feature']],
    ['a branch sent outside refs/heads', ['origin', 'feature:refs/sandbox/feature']],
    ['a commit sent to a short name, which the remote resolves', ['origin', 'HEAD~0:main']],
    ['a source Git cannot read', ['origin', 'nothing']],
    ['no refspec', ['origin']],
    ['a push by an option', ['--all', 'origin']],
  ])('names nothing for %s', (_, args) => {
    const { git } = repository()
    expect(pushedByName(args, git).away).toEqual([])
  })

  it('names nothing for a tag', () => {
    const { git } = repository()
    git(['tag', 'v1', 'feature'])
    expect(pushedByName(['origin', 'v1'], git).away).toEqual([])
  })

  it('names nothing for HEAD on a detached HEAD, and any branch pushed by name', () => {
    const { git, main } = repository()
    git(['checkout', '-q', '--detach', main])
    expect([pushedByName(['origin', 'HEAD'], git).away, pushedByName(['origin', 'main'], git).away]).toEqual([
      [],
      [{ local: 'refs/heads/main', ref: 'refs/heads/main', commit: main }],
    ])
  })
})

describe('what hf push says when it refuses a push', () => {
  it('names the branch and commit sent, every push step not run, and how to push from a checkout', () => {
    expect(
      refusedSteps(['version'], {
        away: [{ local: 'refs/heads/main', ref: 'refs/heads/main', commit: '1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b' }],
        head: '9f8e7d6c5b4a39281706f5e4d3c2b1a098765432',
        branch: 'feature',
      })
    ).toBe(
      [
        'hf push refused the push: it sends main at 1a2b3c4d5e6f, but the working tree holds feature at 9f8e7d6c5b4a, and the push steps commit on the branch checked out.',
        'Not run: version.',
        'To push main, push it from a checkout of it: git checkout main && hf push',
      ].join('\n')
    )
  })
})

describe('what the hook says when it refuses a push', () => {
  /** The commits pushed, and the one checked out. */
  const [PUSHED, OTHER, HEAD] = [
    '1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b',
    '0f1e2d3c4b5a69788796a5b4c3d2e1f0a9b8c7d6',
    '9f8e7d6c5b4a39281706f5e4d3c2b1a098765432',
  ]

  it('names the branch and commit carried, every step not run, how to push from a checkout, and how to push without the steps', () => {
    expect(
      refusedPush(['audit', 'version-check'], {
        away: [{ local: 'refs/heads/main', ref: 'refs/heads/main', commit: PUSHED }],
        head: HEAD,
        branch: 'feature',
      })
    ).toBe(
      [
        'pre-push refused the push: it carries main at 1a2b3c4d5e6f, but the working tree holds feature at 9f8e7d6c5b4a, and the steps judge the working tree.',
        'Not run: audit, version-check.',
        'To push main, push it from a checkout of it: git checkout main && git push',
        "To push without the steps, leave them out with HF_HOOKS_SKIP or hooks.local.config.ts, or skip the hook with git push --no-verify; CI's version check judges the push either way.",
      ].join('\n')
    )
  })

  it('names every branch carried, and the checkout of each, once', () => {
    const said = refusedPush(['checks'], {
      away: [
        { local: 'refs/heads/main', ref: 'refs/heads/main', commit: PUSHED },
        { local: 'refs/heads/main', ref: 'refs/heads/copy', commit: PUSHED },
        { local: 'refs/heads/release', ref: 'refs/heads/release', commit: OTHER },
      ],
      head: HEAD,
      branch: 'feature',
    }).split(/\r?\n/)
    expect([said[0], said[2]]).toEqual([
      'pre-push refused the push: it carries main at 1a2b3c4d5e6f, copy at 1a2b3c4d5e6f, release at 0f1e2d3c4b5a, but the working tree holds feature at 9f8e7d6c5b4a, and the steps judge the working tree.',
      'To push each branch, push it from a checkout of its own: git checkout main && git push, then git checkout release && git push',
    ])
  })

  it('names the branch pushed to, for a commit pushed by name', () => {
    expect(
      refusedPush(['checks'], { away: [{ local: PUSHED, ref: 'refs/heads/hotfix', commit: PUSHED }], head: HEAD, branch: 'feature' })
    ).toContain('git checkout hotfix && git push')
  })

  it.each([
    ['a detached HEAD', { head: HEAD, branch: null }, 'the working tree holds 9f8e7d6c5b4a, a detached HEAD,'],
    ['a branch with no commit yet', { head: null, branch: 'empty' }, 'the working tree holds empty, which has no commit yet,'],
  ])('says what the working tree holds on %s', (_, checkedOut, said) => {
    expect(
      refusedPush(['checks'], { away: [{ local: 'refs/heads/main', ref: 'refs/heads/main', commit: PUSHED }], ...checkedOut })
    ).toContain(said)
  })

  it('offers no step to skip on its own', () => {
    expect(
      refusedPush(['lfs', 'checks'], {
        away: [{ local: 'refs/heads/main', ref: 'refs/heads/main', commit: PUSHED }],
        head: HEAD,
        branch: 'feature',
      })
    ).not.toMatch(/HF_HOOKS_SKIP=/)
  })
})
