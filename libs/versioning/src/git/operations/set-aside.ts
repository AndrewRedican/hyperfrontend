import type { GitCommitOptions } from './commit'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { DEFAULT_COMMIT_OPTIONS, escapeFilePath } from './commit'
import { getOperationState } from './operation-state'

/**
 * Staged changes set aside, as the snapshot that brings them back records them.
 */
export interface StagedSnapshot {
  /** The tree Git wrote from the whole index, everything staged included */
  readonly tree: string
  /** The tree HEAD held when the changes were set aside */
  readonly head: string
  /** The file under the Git directory that records both trees until the changes are back */
  readonly file: string
  /** The paths set aside, relative to the repository root, decoded for display */
  readonly paths: readonly string[]
}

/**
 * Options for setting aside what is staged outside a list of paths.
 */
export interface SetAsideStagedOptions extends GitCommitOptions {
  /**
   * Paths left staged, relative to the working directory and written with `/`, matched by Git;
   * a directory covers everything under it. Everything else staged in the repository is set
   * aside, above the working directory too. An empty list keeps nothing.
   */
  readonly keep: readonly string[]
}

/**
 * What putting staged changes back did.
 */
export interface RestoreOutcome {
  /** The paths staged again as they were, decoded for display */
  readonly restored: readonly string[]
  /** The paths left as staged now, because something was staged or committed there since: the release or a hook */
  readonly superseded: readonly string[]
}

/**
 * Staged changes set aside, and the way to put them back.
 */
export interface StagedSetAside {
  /** The snapshot, or null when nothing staged lay outside the kept paths and the index was not touched */
  readonly snapshot: StagedSnapshot | null

  /** What an earlier run had left set aside and this call put back first, or null when nothing was left */
  readonly recovered: RestoreOutcome | null

  /**
   * Puts back what was set aside, then deletes the snapshot's file. A path whose index entry no
   * longer matches what HEAD held when it was set aside is left as it is. A second call does
   * nothing and answers the first outcome.
   *
   * @returns The paths put back and the paths left as they are
   * @throws {Error} When Git refuses; the snapshot's file stays for {@link recoverStaged}
   */
  restore(): RestoreOutcome
}

/** One side of a raw diff entry: a mode and an object id, the mode all zeros where the path is absent. */
interface Side {
  /** The octal mode, `000000` where the path is absent */
  readonly mode: string
  /** The object id, all zeros where the path is absent */
  readonly id: string
}

/** One entry of a raw diff: a path, as Git's bytes, and its two sides. */
interface Change {
  /** The path relative to the repository root, as Git's bytes */
  readonly path: Buffer
  /** What the first tree holds */
  readonly from: Side
  /** What the second tree, or the index, holds */
  readonly to: Side
}

/** An index entry to write: a path and the side it takes. */
interface Entry {
  /** The path relative to the repository root, as Git's bytes */
  readonly path: Buffer
  /** What the entry becomes; an absent side removes it */
  readonly side: Side
}

/** The file under the Git directory that records a snapshot until its changes are back. */
const SNAPSHOT_NAME = 'versioning-set-aside'

const ABSENT = '000000'

// why: a commit of tens of thousands of staged paths lists them all; the default of 1 MiB would end the command
const MAX_BUFFER = 64 * 1024 * 1024

// why: these turn the pathspec magic this module writes into plain names, or fold its case
const PATHSPEC_VARIABLES = ['GIT_LITERAL_PATHSPECS', 'GIT_GLOB_PATHSPECS', 'GIT_NOGLOB_PATHSPECS', 'GIT_ICASE_PATHSPECS']

const NOTHING: RestoreOutcome = { restored: [], superseded: [] }

/**
 * Runs Git and answers its output as bytes.
 *
 * @param args - The arguments after `git`
 * @param options - Working directory and timeout
 * @param input - What Git reads on its standard input
 * @returns The standard output
 */
function run(args: readonly string[], options: GitCommitOptions, input?: Buffer): Buffer {
  const env = { ...process.env }
  for (const name of PATHSPEC_VARIABLES) delete env[name]
  return execFileSync('git', args, {
    cwd: options.cwd,
    timeout: options.timeout,
    input,
    env,
    maxBuffer: MAX_BUFFER,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
}

/**
 * Splits NUL-separated output into its fields, as bytes.
 *
 * @param output - Git's output with `-z`
 * @returns The fields, the empty last one dropped
 */
function fields(output: Buffer): Buffer[] {
  const parts: Buffer[] = []
  let start = 0
  for (let at = output.indexOf(0); at !== -1; at = output.indexOf(0, start)) {
    parts.push(output.subarray(start, at))
    start = at + 1
  }
  return parts
}

/**
 * Reads raw diff output written with `-z`: a header of modes, ids and status, then the path.
 *
 * @param output - The output of `diff-index` or `diff-tree` with `--raw -z --no-renames`
 * @returns The entries, paths kept as Git's bytes
 */
function changes(output: Buffer): Change[] {
  const parts = fields(output)
  const entries: Change[] = []
  for (let at = 0; at + 1 < parts.length; at += 2) {
    const [fromMode, toMode, fromId, toId] = parts[at].toString('latin1').slice(1).split(' ')
    entries.push({ path: parts[at + 1], from: { mode: fromMode, id: fromId }, to: { mode: toMode, id: toId } })
  }
  return entries
}

/**
 * A path's bytes as a key: latin1 maps every byte to one character and back.
 *
 * @param path - Git's bytes
 * @returns A string standing for exactly those bytes, for a map
 */
function key(path: Buffer): string {
  return path.toString('latin1')
}

/**
 * A path's bytes for a person to read.
 *
 * @param change - The entry
 * @returns The path decoded as UTF-8
 */
function display(change: Change): string {
  return change.path.toString('utf8')
}

/**
 * The tree HEAD holds, or the empty tree on a branch with no commit yet.
 *
 * @param options - Working directory and timeout
 * @returns The tree's id
 */
function headTree(options: GitCommitOptions): string {
  try {
    return run(['rev-parse', '--verify', '-q', 'HEAD^{tree}'], options).toString().trim()
  } catch {
    return run(['hash-object', '-t', 'tree', '--stdin'], options, Buffer.alloc(0)).toString().trim()
  }
}

/**
 * How the index differs from a tree.
 *
 * @param tree - The tree compared with
 * @param pathspecs - What the comparison is limited to
 * @param options - Working directory and timeout
 * @returns The entries, the index on the `to` side
 */
function indexAgainst(tree: string, pathspecs: readonly string[], options: GitCommitOptions): Change[] {
  // how: plumbing reads no diff configuration, so neither diff.relative nor rename detection shapes the entries; an entry added with intent holds no content and stays where it is
  return changes(
    run(['diff-index', '--cached', '--raw', '-z', '--no-renames', '--ita-invisible-in-index', tree, '--', ...pathspecs], options)
  )
}

/**
 * Writes index entries: each path set to the given side, or removed where that side is absent.
 *
 * @param entries - The paths and the side each takes
 * @param options - Working directory and timeout
 */
function writeIndex(entries: readonly Entry[], options: GitCommitOptions): void {
  const lines = (entries: readonly Entry[]): Buffer[] =>
    entries.flatMap(({ path, side }) => [
      Buffer.from(`${side.mode === ABSENT ? '0' : side.mode} ${side.id}\t`, 'latin1'),
      path,
      Buffer.alloc(1),
    ])
  // how: removals come first and --replace drops what an addition conflicts with, so a directory that became a file, or the reverse, is written in one pass
  const removals = entries.filter(({ side }) => side.mode === ABSENT)
  const additions = entries.filter(({ side }) => side.mode !== ABSENT)
  run(['update-index', '--replace', '-z', '--index-info'], options, Buffer.concat([...lines(removals), ...lines(additions)]))
}

/**
 * Where the snapshot of this working tree is recorded.
 *
 * @param options - Working directory and timeout
 * @returns The absolute path of the file under the Git directory
 */
function snapshotFile(options: GitCommitOptions): string {
  return resolve(options.cwd ?? process.cwd(), run(['rev-parse', '--git-path', SNAPSHOT_NAME], options).toString().trim())
}

/**
 * Stages again what a snapshot set aside, where the index still holds what HEAD held then.
 *
 * @param tree - The snapshot of the whole index
 * @param head - The tree HEAD held when the snapshot was written
 * @param options - Working directory and timeout
 * @returns The paths put back and the paths left as they are
 */
function putBack(tree: string, head: string, options: GitCommitOptions): RestoreOutcome {
  const staged = changes(run(['diff-tree', '-r', '--raw', '-z', '--no-renames', head, tree], options))
  const now = createMap(indexAgainst(head, [], options).map((change) => [key(change.path), change.to] as const))
  const restored = staged.filter((change) => !now.has(key(change.path)))
  const superseded = staged.filter((change) => {
    const side = now.get(key(change.path))
    return side !== undefined && (side.mode !== change.to.mode || side.id !== change.to.id)
  })
  if (restored.length > 0)
    writeIndex(
      restored.map((change) => ({ path: change.path, side: change.to })),
      options
    )
  return { restored: restored.map(display), superseded: superseded.map(display) }
}

/**
 * Puts back what a run that was lost left set aside, by the snapshot its file records.
 *
 * The same rule as `restore` applies, against the HEAD the snapshot recorded: a path is staged
 * again only where the index still holds what HEAD held then, so content the release committed
 * since is never reverted. The file is deleted once everything is back.
 *
 * @param options - Working directory and timeout
 * @returns The paths put back and the paths left as they are, or null when no snapshot was left
 * @throws {Error} When the file is not a snapshot, or Git cannot read its trees, as after they
 *   were pruned; the file stays
 *
 * @example Recovering after a release run was killed
 * ```typescript
 * const outcome = recoverStaged({ cwd: workspaceRoot })
 * // => null when nothing was left, or { restored: ['notes.md'], superseded: ['libs/a/package.json'] }
 * ```
 */
export function recoverStaged(options: GitCommitOptions = {}): RestoreOutcome | null {
  const opts = { ...DEFAULT_COMMIT_OPTIONS, ...options }
  const file = snapshotFile(opts)
  if (!existsSync(file)) return null
  const [, tree, head] = /^tree ([0-9a-f]+)\nhead ([0-9a-f]+)\n$/.exec(readFileSync(file, 'utf8')) ?? []
  if (tree === undefined || head === undefined)
    throw createError(`${file} is not a snapshot of staged changes; delete it once what it held is staged again`)
  const outcome = putBack(tree, head, opts)
  rmSync(file)
  return outcome
}

/**
 * Sets aside everything staged outside the kept paths, and answers how to put it back.
 *
 * Built for a commit that must carry its own files alone while hooks still run on the real
 * index: set aside, stage, commit, then restore in a `finally`. Git matches the kept paths from
 * the working directory, so a workspace below the repository root and a Windows short name in
 * its path need no comparison of paths here. A kept path Git does not match is set aside with
 * the rest; a caller that stages and commits it anyway finds it superseded on restore, not
 * reverted.
 *
 * Before the index changes, Git writes the whole index as a tree, and a file under the Git
 * directory records it with the tree HEAD holds. Should the run be lost before `restore`, the
 * next call, or {@link recoverStaged}, puts the changes back by the same rule as `restore`, then
 * deletes the file. Each path set aside is written back to what HEAD holds; the working tree is
 * never touched. Paths are handled as Git's bytes, so a name in any encoding comes back. A
 * staged change, addition, deletion, rename, mode, symbolic link or submodule commit comes
 * back exactly, a directory that became a file or the reverse too, and the part of a file left
 * unstaged is untouched. An entry added with intent (`git add -N`) holds no content, is left in
 * place, and no commit takes it.
 *
 * Nothing staged outside the kept paths: the index is not touched and the snapshot is null.
 *
 * @param options - The paths kept, working directory and timeout
 * @returns The snapshot, what an earlier run left and was put back, and the way to put back what was set aside
 * @throws {Error} When a kept path holds a character the client refuses, as `stage` does
 * @throws {Error} When something would be set aside while a merge, rebase, cherry-pick, revert,
 *   a paused series of them, or a bisect is in progress: the next commit would conclude it
 *   without the changes set aside
 * @throws {Error} When a path to set aside is marked skip-worktree or assume-unchanged: writing
 *   its entry would drop the mark, and a sparse checkout would then delete the file
 * @throws {Error} When Git cannot write the index as a tree, as with unresolved conflicts, or
 *   cannot write the index, as while another process holds it; the index is as it was
 * @throws {Error} When Git still shows a change staged outside the kept paths afterwards; what was
 *   set aside is put back first
 *
 * @example A commit of the release's files alone, with hooks on the real index
 * ```typescript
 * const files = ['libs/a/package.json', 'libs/a/CHANGELOG.md']
 * const aside = setAsideStaged({ cwd: workspaceRoot, keep: files })
 * try {
 *   stage(files, { cwd: workspaceRoot, throwOnRefusal: true })
 *   commit('chore(lib-a): release version 1.1.0', { cwd: workspaceRoot })
 * } finally {
 *   aside.restore()
 * }
 * // => HEAD holds the two files; what else was staged is staged again
 * ```
 *
 * @example An empty list keeps nothing
 * ```typescript
 * const aside = setAsideStaged({ cwd: workspaceRoot, keep: [] })
 * // => everything staged is set aside until aside.restore()
 * ```
 */
export function setAsideStaged(options: SetAsideStagedOptions): StagedSetAside {
  const { keep, ...rest } = options
  const opts = { ...DEFAULT_COMMIT_OPTIONS, ...rest }
  const pathspecs = [':/', ...keep.map((path) => `:(exclude,literal)${escapeFilePath(path)}`)]

  const recovered = recoverStaged(opts)
  const head = headTree(opts)
  const outside = indexAgainst(head, pathspecs, opts)
  if (outside.length === 0) return { snapshot: null, recovered, restore: () => NOTHING }

  const state = getOperationState(opts)
  if (state.inProgress) {
    throw createError(`Cannot set aside staged changes during ${state.reason}: the next commit would conclude it without them`)
  }

  const names = createMap(outside.map((change) => [key(change.path), change] as const))
  // how: with -v, ls-files tags an entry marked skip-worktree with S and one marked assume-unchanged in lower case
  const marked = fields(run(['ls-files', '-z', '-v', '--full-name', '--', ':/'], opts)).filter((entry) => {
    const tag = entry.toString('latin1', 0, 1)
    return (tag === 'S' || tag !== tag.toUpperCase()) && names.has(key(entry.subarray(2)))
  })
  if (marked.length > 0) {
    throw createError(
      `Cannot set aside ${marked.map((entry) => entry.subarray(2).toString('utf8')).join(', ')}: marked skip-worktree or assume-unchanged, a mark writing the entry would drop`
    )
  }

  const tree = run(['write-tree'], opts).toString().trim()
  const file = snapshotFile(opts)
  writeFileSync(file, `tree ${tree}\nhead ${head}\n`)
  try {
    writeIndex(
      outside.map((change) => ({ path: change.path, side: change.from })),
      opts
    )
  } catch (error) {
    rmSync(file)
    throw error
  }

  const left = indexAgainst(head, pathspecs, opts)
  if (left.length > 0) {
    putBack(tree, head, opts)
    rmSync(file)
    throw createError(
      `Could not set aside ${left.map(display).join(', ')}: Git still shows them staged; what was set aside is staged again`
    )
  }

  let outcome: RestoreOutcome | null = null
  return {
    snapshot: { tree, head, file, paths: outside.map(display) },
    recovered,
    restore: () => {
      if (outcome) return outcome
      try {
        outcome = putBack(tree, head, opts)
      } catch (error) {
        throw createError(
          `Could not put back the staged changes set aside: ${(error as Error).message.trim()}. ${file} keeps them; the next set-aside, or recoverStaged, puts them back`
        )
      }
      rmSync(file)
      return outcome
    },
  }
}
