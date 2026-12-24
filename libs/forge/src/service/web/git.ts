import type { GitResult, GitRunner } from '../git/run'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { floor } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { httpError } from '@hyperfrontend/server'
import { isRepositoryClosing } from '../git/run'

/** A repository as a page's Git calls name it. */
export interface PageRepository {
  /** Its id, which every call is counted under. */
  readonly id: string
  /** Its directory. */
  readonly directory: string
  /** How many hexadecimal characters its object ids have: 40, or 64 for SHA-256. */
  readonly hex: number
}

/** One entry of a tree. */
export interface TreeEntry {
  /** Its mode as Git writes it: `100644`, `100755`, `120000` for a symbolic link, `160000` for a submodule, `040000` for a directory. */
  readonly mode: string
  /** `blob`, `tree`, or `commit` for a submodule. */
  readonly type: string
  /** Its object id. */
  readonly id: string
  /** A blob's size in bytes, `null` for anything else. */
  readonly size: number | null
  /** Its name, one path segment. */
  readonly name: string
}

/** A tree's entries, in Git's order. */
export interface TreeListing {
  /** The entries read. */
  readonly entries: readonly TreeEntry[]
  /** Whether the listing passed its cap, so entries are missing from the end. */
  readonly truncated: boolean
}

/** A branch's or a tag's tip. */
export interface RefTip {
  /** The name below `refs/heads/` or `refs/tags/`. */
  readonly name: string
  /** The object the ref names. */
  readonly id: string
  /** That object's type: `commit`, or `tag` for an annotated tag. */
  readonly type: string
  /** Whether the ref names a commit, itself or through annotated tags: a tag may name a tree or a file. */
  readonly commit: boolean
  /** When the commit was made or the tag created, in seconds; 0 when the object has no date. */
  readonly created: number
}

/** A repository's branches and tags, by name. */
export interface RepositoryRefs {
  /** The branches. */
  readonly heads: ReadonlyMap<string, RefTip>
  /** The tags. */
  readonly tags: ReadonlyMap<string, RefTip>
}

/** One commit of a list. */
export interface CommitSummary {
  /** Its id. */
  readonly id: string
  /** Its author's name. */
  readonly author: string
  /** When it was authored, in seconds. */
  readonly time: number
  /** Its message's first line. */
  readonly subject: string
}

/** A list of commits, newest first. */
export interface CommitList {
  /** The commits read. */
  readonly commits: readonly CommitSummary[]
  /** Whether the list passed its cap, so commits are missing from the end. */
  readonly truncated: boolean
}

/** Who made a commit and when; an email is never kept. */
export interface CommitSignature {
  /** The name. */
  readonly name: string
  /** The time in seconds, or `null` when the line holds none. */
  readonly time: number | null
}

/** One commit, as its object states it. */
export interface CommitDetail {
  /** Its tree. */
  readonly tree: string
  /** Its parents, the first first. */
  readonly parents: readonly string[]
  /** Its author. */
  readonly author: CommitSignature
  /** Its committer. */
  readonly committer: CommitSignature
  /** Its message, cut when the object passes 1 MiB. */
  readonly message: string
}

/** A blob's bytes, whole or cut at a cap. */
export interface BlobBytes {
  /** The bytes read. */
  readonly bytes: Buffer
  /** Whether the blob is longer than what was read. */
  readonly truncated: boolean
}

/** A diff as `diff-tree` writes it. */
export interface DiffText {
  /** The diff, at most 1,048,576 bytes of it. */
  readonly text: string
  /** Whether the diff is longer than what is shown. */
  readonly cut: boolean
}

/**
 * Every Git call a page makes about one repository. Each argument Git receives is a fixed flag or a hexadecimal object id: no name, path
 * or revision of a request ever reaches a command line.
 */
export interface PageGit {
  /** Reads the branches and the tags; more than the read's cap is 503 `too-many-refs`. */
  refs(): Promise<RepositoryRefs>
  /** Answers an object's type, or `null` when the repository holds no such object. */
  typeOf(id: string): Promise<string | null>
  /** Peels an object to the commit it names, or `null` when it names none. */
  commitOf(id: string): Promise<string | null>
  /** Answers a commit's root tree. */
  treeOf(commit: string): Promise<string>
  /** Lists a tree. */
  tree(id: string): Promise<TreeListing>
  /** Reads a blob, cut at a cap. */
  blob(id: string, capBytes: number): Promise<BlobBytes>
  /** Reads a commit, or `null` when the id names no commit. */
  commit(id: string): Promise<CommitDetail | null>
  /** Lists the commits reachable from one and, when given, not from another. */
  log(to: string, not: string | null, skip: number, count: number): Promise<CommitList>
  /** Answers the best common ancestor of two commits, or `null` for histories that share none. */
  mergeBase(one: string, other: string): Promise<string | null>
  /** Diffs a commit against another, or against nothing for a commit without a parent. */
  diff(from: string | null, to: string): Promise<DiffText>
}

/** How long one Git call of a page may run, in milliseconds. */
export const PAGE_CALL_MS = 10000

/** The most bytes of a tree's listing a page reads. */
export const TREE_BYTES = 4194304

/** The most bytes of refs a page reads; past it a repository is served by Git and not browsed. */
export const REFS_BYTES = 16777216

/** The most bytes of a commit list, and of one commit's object, a page reads. */
export const LOG_BYTES = 1048576

/** The most bytes of a diff a page shows. */
export const DIFF_BYTES = 1048576

/** How many of a file's first bytes decide whether it is text: one NUL byte among them makes it binary. */
export const SNIFF_BYTES = 8000

const SIGNATURE = /^(.*) <[^>]*> ([0-9]+) [+-][0-9]{4}$/

/**
 * Reads a commit's `author` or `committer` line without its email.
 *
 * @param line - The line after its keyword.
 * @returns The name and the time.
 */
function signatureOf(line: string): CommitSignature {
  const match = SIGNATURE.exec(line)
  return match === null ? freeze({ name: line, time: null }) : freeze({ name: match[1] as string, time: Number(match[2]) })
}

/**
 * Reads a commit object.
 *
 * @param text - The object as `cat-file commit` writes it.
 * @returns Its tree, parents, author, committer and message.
 */
function commitOf(text: string): CommitDetail {
  const end = text.indexOf('\n\n')
  const header = createMap<string, string[]>()
  for (const line of (end === -1 ? text : text.slice(0, end)).split(/\r?\n/)) {
    const space = line.indexOf(' ')
    const key = line.slice(0, space)
    header.set(key, [...(header.get(key) ?? []), line.slice(space + 1)])
  }
  return freeze({
    tree: (header.get('tree') ?? [''])[0] as string,
    parents: freeze(header.get('parent') ?? []),
    author: signatureOf((header.get('author') ?? [''])[0] as string),
    committer: signatureOf((header.get('committer') ?? [''])[0] as string),
    message: end === -1 ? '' : text.slice(end + 2),
  })
}

/**
 * Reads the listing `ls-tree -z -l` writes: per entry its mode, type, id and size, a tab, its name and a NUL.
 *
 * @param text - The listing, whole or cut.
 * @returns The entries that are whole.
 */
function entriesOf(text: string): readonly TreeEntry[] {
  // how: every entry ends with a NUL, so what follows the last NUL is nothing, or an entry the cap cut
  return text
    .split('\0')
    .slice(0, -1)
    .map((entry) => {
      const tab = entry.indexOf('\t')
      const [mode, type, id, size] = entry.slice(0, tab).split(/ +/) as [string, string, string, string]
      return freeze({ mode, type, id, size: size === '-' ? null : Number(size), name: entry.slice(tab + 1) })
    })
}

/**
 * Reads the refs `for-each-ref` writes, one a line: the object, its type, the type an annotated tag peels to, its date and the ref's name.
 *
 * @param text - The lines.
 * @returns The branches and the tags, by name.
 */
function refsOf(text: string): RepositoryRefs {
  const heads = createMap<string, RefTip>()
  const tags = createMap<string, RefTip>()
  for (const line of text.split(/\r?\n/)) {
    if (line === '') continue
    // how: the peeled type is empty for a ref that names no annotated tag, so the fields stay where they are
    const [id, type, peeled, created, ref] = line.split(' ') as [string, string, string, string, string]
    const branch = ref.startsWith('refs/heads/')
    const name = ref.slice(branch ? 'refs/heads/'.length : 'refs/tags/'.length)
    const commit = type === 'commit' || peeled === 'commit'
    ;(branch ? heads : tags).set(name, freeze({ name, id, type, commit, created: Number(created) }))
  }
  return freeze({ heads, tags })
}

/**
 * Reads the commits `log` writes with the pages' format: the id, the author's name, the time and the subject, each ended by a NUL.
 *
 * @param text - The output, whole or cut.
 * @returns The commits that are whole.
 */
function commitsOf(text: string): readonly CommitSummary[] {
  const fields = text.split('\0')
  // how: every commit ends with a NUL, so what follows the last whole group of four fields is a line feed, or a commit the cap cut
  return from({ length: floor((fields.length - 1) / 4) }, (_, commit) =>
    freeze({
      id: (fields[commit * 4] as string).trim(),
      author: fields[commit * 4 + 1] as string,
      time: Number(fields[commit * 4 + 2]),
      subject: fields[commit * 4 + 3] as string,
    })
  )
}

/**
 * Tells whether a file is binary by its first bytes, as Git does: a NUL byte among the first 8,000.
 *
 * @param bytes - The file's bytes, or at least its first 8,000.
 * @returns `true` for a binary file.
 *
 * @example A picture
 * ```typescript
 * isBinary(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00])) // => true
 * ```
 */
export function isBinary(bytes: Buffer): boolean {
  return bytes.subarray(0, SNIFF_BYTES).includes(0)
}

/**
 * Throws what a failed Git call of a page is answered with: a repository that is being deleted refuses every new child and is about to be
 * an unknown path, so it is answered as one; any other failure is thrown as it is.
 *
 * @param error - What a call of the Git runner threw or rejected with.
 * @throws {HttpError} 404 `not-found` for a repository that is closing.
 *
 * @example Around a child a page streams from
 * ```typescript
 * try {
 *   return openSession(deps, call, ends)
 * } catch (error) {
 *   return unknownWhenClosing(error)
 * }
 * ```
 */
export function unknownWhenClosing(error: unknown): never {
  if (isRepositoryClosing(error)) throw httpError(404, 'not-found')
  throw error
}

/** One Git call of a page: its arguments after the repository's, the cap of its output, and what passing the cap does. */
export type PageCall = (args: readonly string[], capBytes: number, onCap: 'reject' | 'truncate') => Promise<GitResult>

/**
 * Builds the one way a page calls Git about a repository: bounded to 10 s, capped in output, and a repository that is being deleted
 * answered as the unknown path it is about to be.
 *
 * @param git - The instance's Git runner.
 * @param repository - The repository the calls name.
 * @returns A function that runs one bounded Git command over the repository.
 *
 * @example A call whose output is cut at its cap
 * ```typescript
 * const call = pageCall(runtime.git, repository)
 * const result = await call(['ls-tree', '-z', '-l', tree], TREE_BYTES, 'truncate')
 * ```
 */
export function pageCall(git: Pick<GitRunner, 'run'>, repository: PageRepository): PageCall {
  return async (args, capBytes, onCap) => {
    try {
      return await git.run({
        args: ['--git-dir', repository.directory, ...args],
        repository: repository.id,
        timeoutMs: PAGE_CALL_MS,
        capBytes,
        onCap,
      })
    } catch (error) {
      return unknownWhenClosing(error)
    }
  }
}

/**
 * Reads what a Git call of a page wrote, when it succeeded or was cut at its cap.
 *
 * @param result - The call's result.
 * @returns Its standard output as text.
 * @throws {Error} When Git failed.
 *
 * @example A commit's tree, or the unknown path
 * ```typescript
 * const text = pageOutput(await call(['rev-parse', '--verify', '--quiet', `${commit}^{tree}`], 256, 'reject'))
 * ```
 */
export function pageOutput(result: GitResult): string {
  if (result.code !== 0 && !result.truncated) throw createError('a Git call of a page failed')
  return result.stdout.toString('utf8')
}

/**
 * Builds the Git calls of a page about one repository: each bounded to 10 s and capped in output, a repository that is being deleted
 * answered as the unknown path it is about to be, and any other failure of Git left to be the 500 it is.
 *
 * @param git - The instance's Git runner.
 * @param repository - The repository the calls name.
 * @returns The calls.
 *
 * @example Listing the root directory of a commit
 * ```typescript
 * const calls = pageGit(runtime.git, { id: record.id, directory, hex: 40 })
 * const { entries } = await calls.tree(await calls.treeOf(commit))
 * ```
 */
export function pageGit(git: Pick<GitRunner, 'run'>, repository: PageRepository): PageGit {
  const call = pageCall(git, repository)
  const done = pageOutput
  const line = async (args: readonly string[]): Promise<string | null> => {
    const result = await call(args, 256, 'reject')
    return result.code === 0 ? result.stdout.toString('utf8').trim() : null
  }
  return freeze({
    refs: async () => {
      const format = '--format=%(objectname) %(objecttype) %(*objecttype) %(creatordate:unix) %(refname)'
      try {
        return refsOf(done(await call(['for-each-ref', format, 'refs/heads', 'refs/tags'], REFS_BYTES, 'reject')))
      } catch (error) {
        if (error instanceof Error && error.message === 'git-output-too-large') throw httpError(503, 'too-many-refs')
        throw error
      }
    },
    typeOf: (id: string) => line(['cat-file', '-t', id]),
    commitOf: (id: string) => line(['rev-parse', '--verify', '--quiet', `${id}^{commit}`]),
    treeOf: async (commit: string) => done(await call(['rev-parse', '--verify', '--quiet', `${commit}^{tree}`], 256, 'reject')).trim(),
    tree: async (id: string) => {
      const result = await call(['ls-tree', '-z', '-l', id], TREE_BYTES, 'truncate')
      return freeze({ entries: entriesOf(done(result)), truncated: result.truncated })
    },
    blob: async (id: string, capBytes: number) => {
      const result = await call(['cat-file', 'blob', id], capBytes, 'truncate')
      done(result)
      return freeze({ bytes: result.stdout, truncated: result.truncated })
    },
    commit: async (id: string) => {
      const result = await call(['cat-file', 'commit', id], LOG_BYTES, 'truncate')
      return result.code !== 0 && !result.truncated ? null : commitOf(result.stdout.toString('utf8'))
    },
    log: async (to: string, not: string | null, skip: number, count: number) => {
      const result = await call(
        [
          'log',
          '--format=%H%x00%an%x00%at%x00%s%x00',
          `--skip=${skip}`,
          `--max-count=${count}`,
          to,
          ...(not === null ? [] : ['--not', not]),
        ],
        LOG_BYTES,
        'truncate'
      )
      return freeze({ commits: commitsOf(done(result)), truncated: result.truncated })
    },
    mergeBase: async (one: string, other: string) => {
      const result = await call(['merge-base', one, other], 256, 'reject')
      // how: Git exits 1 for two histories that share no commit, and with any other code only when it failed
      if (result.code !== 0 && result.code !== 1) throw createError('a Git call of a page failed')
      return result.code === 0 ? result.stdout.toString('utf8').trim() : null
    },
    diff: async (from: string | null, to: string) => {
      const range = from === null ? ['--root', '--no-commit-id', to] : [from, to]
      const result = await call(
        // why: Git otherwise writes a path that holds a byte above ASCII between quotes with its bytes as octal escapes, which is no name a reader knows
        ['-c', 'core.quotePath=false', 'diff-tree', '-p', '-r', '--no-color', '--no-ext-diff', '--no-textconv', ...range],
        DIFF_BYTES + 1,
        'truncate'
      )
      done(result)
      return freeze({ text: result.stdout.subarray(0, DIFF_BYTES).toString('utf8'), cut: result.stdout.length > DIFF_BYTES })
    },
  })
}
