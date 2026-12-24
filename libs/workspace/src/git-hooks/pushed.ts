/**
 * What a push carries, as Git hands it to the pre-push hook: one line per ref on standard input,
 * `<local ref> <local commit> <remote ref> <remote commit>`. A line that updates a branch, under
 * refs/heads, carries its local commit to the remote; when that commit is not the one checked out,
 * the working tree the steps judge is not what the push carries, and the push is refused. A line
 * that deletes a ref, or updates a tag, notes or any other ref that is no branch, never is.
 *
 * Before `hf push` runs its push steps, which commit on the branch checked out, it reads the same
 * from the arguments it hands `git push`: a refspec that sends a branch by any other name would
 * leave those commits behind, so no step runs.
 *
 * @module git-hooks/pushed
 */

import type { Git } from './staged'
import { positionalsOf } from '../change-requests/target'

/** What Git gives the hook on standard input. */
export interface PushInput extends AsyncIterable<unknown> {
  /** True on a terminal, where a rehearsal by hand has no lines to give. */
  readonly isTTY?: boolean
}

/** A branch a push updates. */
export interface PushedBranch {
  /** What was pushed, as Git names it locally, such as `refs/heads/feature` or a commit. */
  readonly local: string
  /** The branch it is pushed to, as the remote names it, such as `refs/heads/main`. */
  readonly ref: string
  /** The commit pushed, in full. */
  readonly commit: string
}

/** What a push carries, measured against the commit checked out. */
export interface PushedAway {
  /** The branches whose commit is not the one checked out; none when the steps can judge the push. */
  readonly away: readonly PushedBranch[]
  /** The commit checked out, or null on a branch with no commit yet. */
  readonly head: string | null
  /** The branch checked out, or null for a detached HEAD. */
  readonly branch: string | null
}

/** A local name that is all zeros: the ref is deleted, so no commit of it is pushed. */
const DELETED = /^0+$/

/** Where a remote keeps its branches. */
const BRANCHES = 'refs/heads/'

/** The word of `git push` that makes the next argument a tag: `git push origin tag v1.0.0`. */
const TAG_WORD = 'tag'

/** The mark of a forced refspec. */
const FORCED = /^\+/

/**
 * Reads the lines Git writes to the pre-push hook, to the end. A rehearsal by hand gives neither
 * Git's two arguments nor a pipe, so neither is waited for.
 *
 * @param input - Standard input of the hook
 * @param args - The arguments of the hook: Git passes the remote's name and location
 * @returns The bytes Git wrote, or null for a rehearsal on a terminal or without arguments
 *
 * @example The lines of a push of main
 * ```typescript
 * import { pushedLines } from '@hyperfrontend/workspace/git-hooks'
 *
 * await pushedLines(process.stdin, ['origin', 'git@example.com:acme/repo.git'])
 * // => <Buffer of 'refs/heads/main 1a2b... refs/heads/main 0f9e...\n'>
 * ```
 */
export async function pushedLines(input: PushInput, args: readonly string[]): Promise<Buffer | null> {
  if (input.isTTY === true || args.length === 0) return null
  const chunks: Buffer[] = []
  for await (const chunk of input) chunks.push(Buffer.from(chunk as Uint8Array | string))
  return Buffer.concat(chunks)
}

/**
 * Git, answering what it printed, or null where it failed.
 *
 * @param git - Runs git in the workspace
 * @param args - The arguments
 * @returns What git printed, trimmed, or null
 */
function answerOf(git: Git, args: readonly string[]): string | null {
  try {
    return git(args).trim()
  } catch {
    return null
  }
}

/**
 * The branches a push updates whose commit is not the one checked out. Only a line to refs/heads
 * counts; a force push is read as any other, by the commit it pushes.
 *
 * @param lines - What Git wrote to the hook
 * @param git - Runs git in the workspace
 * @returns The branches pushed away from the working tree, and what is checked out
 *
 * @example Pushing main from a feature branch
 * ```typescript
 * import { gitIn, pushedAway } from '@hyperfrontend/workspace/git-hooks'
 *
 * pushedAway('refs/heads/main 1a2b... refs/heads/main 0f9e...\n', gitIn(process.cwd()))
 * // => { away: [{ local: 'refs/heads/main', ref: 'refs/heads/main', commit: '1a2b...' }], head: '9f8e...', branch: 'feature' }
 * ```
 */
export function pushedAway(lines: string, git: Git): PushedAway {
  const head = answerOf(git, ['rev-parse', '--verify', '--quiet', 'HEAD'])
  const away: PushedBranch[] = []
  for (const line of lines.split(/\r?\n/)) {
    const [local = '', commit = '', ref = ''] = line.split(' ')
    if (ref.startsWith(BRANCHES) && !DELETED.test(commit) && commit !== head) away.push({ local, ref, commit })
  }
  return { away, head, branch: answerOf(git, ['symbolic-ref', '--short', '--quiet', 'HEAD']) }
}

/**
 * The branch one refspec of `git push` sends, unless it is the branch checked out. A refspec is
 * `<src>`, `<src>:<dst>` or either with a leading `+`. Its source is read as Git reads it; the
 * branch checked out, or HEAD, is what the push steps commit on, so it is never named. A source
 * that is a branch sends to refs/heads under the destination's name or its own; any other source
 * sends to refs/heads only to a destination written in full. A deletion, a tag, a source Git
 * cannot read and anything sent outside refs/heads name nothing: `git push` and the pre-push hook
 * judge those.
 *
 * @param refspec - One refspec, as written
 * @param branch - The branch checked out, or null for a detached HEAD
 * @param git - Runs git in the workspace
 * @returns The branch sent, or null
 */
function sentByName(refspec: string, branch: string | null, git: Git): PushedBranch | null {
  const [source = '', ...rest] = refspec.replace(FORCED, '').split(':')
  if (source === '') return null
  const local = answerOf(git, ['rev-parse', '--symbolic-full-name', source]) ?? ''
  if (local === 'HEAD' || (branch !== null && local === `${BRANCHES}${branch}`)) return null
  const ref = remoteRefOf(local, rest.join(':'))
  if (!ref.startsWith(BRANCHES)) return null
  const commit = answerOf(git, ['rev-parse', '--verify', '--quiet', `${source}^{commit}`])
  return commit === null ? null : { local: local === '' ? source : local, ref, commit }
}

/**
 * The ref a refspec updates on the remote, as far as it can be told without asking the remote.
 *
 * @param local - The source's full name, empty for a commit named otherwise
 * @param destination - What follows the colon, empty for a refspec without one
 * @returns The remote ref, or empty where the remote would decide
 */
function remoteRefOf(local: string, destination: string): string {
  if (destination === '') return local
  if (destination.startsWith('refs/')) return destination
  return local.startsWith(BRANCHES) ? `${BRANCHES}${destination}` : ''
}

/**
 * The branches `git push` would send by a name other than the branch checked out, read from its
 * arguments before it runs. The push steps of `hf push` commit on the branch checked out, so a
 * push of main from a feature branch would carry main without them, and bump the version on the
 * feature branch instead. A push that names no refspec, or that pushes by an option (`--all`,
 * `--branches`, `--mirror`, `--tags`, `--delete` and the rest), is not read here: the pre-push
 * hook judges what Git then sends. A branch pushed by its name is named even when it points at the
 * commit checked out, since a push step's commit moves HEAD and leaves it behind.
 *
 * @param args - The arguments `hf push` hands `git push`
 * @param git - Runs git in the workspace
 * @returns The branches sent by another name, and what is checked out
 *
 * @example Pushing main from a feature branch, and pushing the feature branch to main
 * ```typescript
 * import { gitIn } from '@hyperfrontend/workspace/git-hooks'
 *
 * const git = gitIn(process.cwd())
 * pushedByName(['origin', 'main'], git)
 * // => { away: [{ local: 'refs/heads/main', ref: 'refs/heads/main', commit: '1a2b...' }], head: '9f8e...', branch: 'feature' }
 * pushedByName(['origin', 'HEAD:main'], git) // => { away: [], head: '9f8e...', branch: 'feature' }
 * ```
 */
export function pushedByName(args: readonly string[], git: Git): PushedAway {
  const refspecs = (positionalsOf(args) ?? []).slice(1)
  const branch = answerOf(git, ['symbolic-ref', '--short', '--quiet', 'HEAD'])
  const away: PushedBranch[] = []
  for (let index = 0; index < refspecs.length; index += 1) {
    const refspec = refspecs[index] as string
    if (refspec === TAG_WORD) {
      index += 1
      continue
    }
    const sent = sentByName(refspec, branch, git)
    if (sent !== null) away.push(sent)
  }
  return { away, head: answerOf(git, ['rev-parse', '--verify', '--quiet', 'HEAD']), branch }
}

/**
 * A commit as the refusal names it: the first twelve characters of its name.
 *
 * @param commit - The commit's full name
 * @returns The short name
 */
function shortOf(commit: string): string {
  return commit.slice(0, 12)
}

/**
 * What the working tree holds, as the refusal says it.
 *
 * @param pushed - What the push carries and what is checked out
 * @returns The branch and its commit, a detached commit, or a branch with no commit yet
 */
function holding(pushed: PushedAway): string {
  // why: a HEAD with no commit is always a branch's, since nothing could be detached at it
  if (pushed.head === null) return `${pushed.branch as string}, which has no commit yet`
  return pushed.branch === null ? `${shortOf(pushed.head)}, a detached HEAD` : `${pushed.branch} at ${shortOf(pushed.head)}`
}

/**
 * The branch to check out to push a branch from: the local branch pushed, or, for a commit pushed
 * by name, the branch it is pushed to.
 *
 * @param pushed - A branch the push updates
 * @returns The branch's short name
 */
function checkoutOf(pushed: PushedBranch): string {
  return (pushed.local.startsWith(BRANCHES) ? pushed.local : pushed.ref).slice(BRANCHES.length)
}

/**
 * What the hook says when it refuses a push that carries a commit the working tree does not
 * hold: each branch and commit carried, every step not run, how to push from a checkout of the
 * branch, and how to push without the steps. It offers no step to skip on its own, so a step
 * that uploads what the push needs, as `git lfs pre-push` does, is never left out by a hint.
 *
 * @param steps - The names of the steps not run, in order, at least one
 * @param pushed - What the push carries and what is checked out, with at least one branch pushed away
 * @returns The text the hook ends on
 *
 * @example Pushing main from a feature branch, with three steps
 * ```typescript
 * import { refusedPush } from '@hyperfrontend/workspace/git-hooks'
 *
 * refusedPush(['audit', 'version-check', 'checks'], {
 *   away: [{ local: 'refs/heads/main', ref: 'refs/heads/main', commit: '1a2b...' }],
 *   head: '9f8e...',
 *   branch: 'feature',
 * })
 * // => 'pre-push refused the push: it carries main at 1a2b..., but the working tree holds feature at 9f8e..., and the steps judge the working tree.\n'
 * //  + 'Not run: audit, version-check, checks.\n'
 * //  + 'To push main, push it from a checkout of it: git checkout main && git push\n'
 * //  + 'To push without the steps, leave them out with HF_HOOKS_SKIP or hooks.local.config.ts, or skip the hook with git push --no-verify; CI's version check judges the push either way.'
 * ```
 */
export function refusedPush(steps: readonly string[], pushed: PushedAway): string {
  return [
    `pre-push refused the push: it carries ${carriedOf(pushed)}, but the working tree holds ${holding(pushed)}, and the steps judge the working tree.`,
    `Not run: ${steps.join(', ')}.`,
    checkoutsOf(pushed, 'git push'),
    "To push without the steps, leave them out with HF_HOOKS_SKIP or hooks.local.config.ts, or skip the hook with git push --no-verify; CI's version check judges the push either way.",
  ].join('\n')
}

/**
 * What `hf push` says when it refuses a push that sends a branch by a name other than the branch
 * checked out: each branch and commit, every push step not run, and how to push from a checkout of
 * the branch. Nothing has run and nothing is pushed.
 *
 * @param steps - The names of the push steps not run, in order, at least one
 * @param pushed - What the arguments send and what is checked out, with at least one branch sent by another name
 * @returns The text the command ends on
 *
 * @example Pushing main from a feature branch, with a version step
 * ```typescript
 * refusedSteps(['version'], {
 *   away: [{ local: 'refs/heads/main', ref: 'refs/heads/main', commit: '1a2b...' }],
 *   head: '9f8e...',
 *   branch: 'feature',
 * })
 * // => 'hf push refused the push: it sends main at 1a2b..., but the working tree holds feature at 9f8e..., and the push steps commit on the branch checked out.\n'
 * //  + 'Not run: version.\n'
 * //  + 'To push main, push it from a checkout of it: git checkout main && hf push'
 * ```
 */
export function refusedSteps(steps: readonly string[], pushed: PushedAway): string {
  return [
    `hf push refused the push: it sends ${carriedOf(pushed)}, but the working tree holds ${holding(pushed)}, and the push steps commit on the branch checked out.`,
    `Not run: ${steps.join(', ')}.`,
    checkoutsOf(pushed, 'hf push'),
  ].join('\n')
}

/**
 * The branches a refused push carries, as a refusal names them.
 *
 * @param pushed - What the push carries, with at least one branch pushed away
 * @returns Each branch at its commit, joined by commas
 */
function carriedOf(pushed: PushedAway): string {
  return pushed.away.map((branch) => `${branch.ref.slice(BRANCHES.length)} at ${shortOf(branch.commit)}`).join(', ')
}

/**
 * How to push each branch a refused push carries: from a checkout of it.
 *
 * @param pushed - What the push carries, with at least one branch pushed away
 * @param push - The command that pushes from the checkout
 * @returns The line of the refusal
 */
function checkoutsOf(pushed: PushedAway, push: string): string {
  const branches = pushed.away.map(checkoutOf).filter((name, index, all) => all.indexOf(name) === index)
  const checkouts = branches.map((name) => `git checkout ${name} && ${push}`).join(', then ')
  const way =
    branches.length === 1 ? `${branches[0] as string}, push it from a checkout of it` : 'each branch, push it from a checkout of its own'
  return `To push ${way}: ${checkouts}`
}
