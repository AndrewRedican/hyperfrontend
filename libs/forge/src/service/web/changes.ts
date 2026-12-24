import type { GitRunner } from '../git/run'
import type { PageCall, PageRepository, TreeEntry, TreeListing } from './git'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { LOG_BYTES, pageCall, pageOutput, TREE_BYTES } from './git'

/** One file a changeset touched. */
export interface TouchedFile {
  /** Its path from the root, as Git writes it. */
  readonly path: string
  /** The lines added, or `null` for a file Git calls binary. */
  readonly added: number | null
  /** The lines removed, or `null` for a file Git calls binary. */
  readonly removed: number | null
}

/**
 * One step on the first-parent line of a branch: a merge with everything it brought, or a single commit. It is what "the latest change"
 * means where no change request exists.
 */
export interface Changeset {
  /** The id of the commit on the line. */
  readonly id: string
  /** Its parents, the first first; more than one makes it a merge. */
  readonly parents: readonly string[]
  /** Its author's name. */
  readonly author: string
  /** When it was authored, in seconds. */
  readonly time: number
  /** Its message's first line. */
  readonly subject: string
  /**
   * What it changed against its first parent, renames read as a removal and an addition; `null` for a changeset whose files were not
   * read, since the read of the page reached its bound at them.
   */
  readonly files: readonly TouchedFile[] | null
}

/** Changesets, newest first. */
export interface ChangesetList {
  /** The changesets asked for, as many as the branch holds: each with its files, or without them from where the read reached its bound. */
  readonly sets: readonly Changeset[]
}

/** When a path was last touched within the changesets read. */
export interface Touch {
  /** Which changeset, counted from the newest as 0. */
  readonly set: number
  /** The lines it added and removed in the file; `null` for a binary file and for a directory. */
  readonly lines: number | null
}

/** How strongly a row is marked for the latest changeset: not at all, hollow for a directory that holds what changed, or one of three strengths. */
export type Heat = 'none' | 'in' | 1 | 2 | 3

/** The Git calls of a page that read what changed. As with every call of a page, no name, path or revision of a request reaches a command line. */
export interface ChangeGit {
  /** Reads changesets from a commit back along its first parents. */
  changesets(to: string, skip: number, count: number): Promise<ChangesetList>
  /** Lists every file below a tree, each entry's name its whole path. */
  files(tree: string): Promise<TreeListing>
}

// note: What starts each changeset in the output: a field that is this one character, which no field of numbers and tabs can be.
const MARK = '\u0001'

/**
 * Reads a count of lines as `--numstat` writes it.
 *
 * @param text - Digits, or `-` for a binary file.
 * @returns The count, or `null`.
 */
function countOf(text: string): number | null {
  return text === '-' ? null : Number(text)
}

/**
 * Reads what `log --numstat -z` writes under the pages' format: per changeset the mark, five fields, then a field per file. A changeset
 * the output was cut in is read as far as it goes, the fields it does not reach empty.
 *
 * @param text - The output, whole or cut.
 * @returns The changesets, the last of which may lack files or fields when the output was cut.
 */
function changesetsOf(text: string): readonly Changeset[] {
  // how: Git puts a line feed before a changeset's first file and may put one before the next mark, so every field is read without it
  const fields = text.split('\0').map((field) => (field.startsWith('\n') ? field.slice(1) : field))
  const sets: Changeset[] = []
  let at = fields.indexOf(MARK)
  while (at !== -1 && at + 1 < fields.length) {
    const [id, author, time, subject = '', parents = ''] = fields.slice(at + 1, at + 6) as [string, string?, string?, string?, string?]
    const next = fields.indexOf(MARK, at + 6)
    const files = fields.slice(at + 6, next === -1 ? fields.length : next).flatMap((line): TouchedFile[] => {
      const first = line.indexOf('\t')
      const second = line.indexOf('\t', first + 1)
      return second === -1
        ? []
        : [freeze({ path: line.slice(second + 1), added: countOf(line.slice(0, first)), removed: countOf(line.slice(first + 1, second)) })]
    })
    sets.push(
      freeze({
        id,
        parents: freeze(parents === '' ? [] : parents.split(' ')),
        author: author ?? '',
        time: Number(time ?? 0),
        subject,
        files: freeze(files),
      })
    )
    at = next
  }
  return sets
}

/**
 * Builds the Git calls that read what changed in one repository.
 *
 * @param git - The instance's Git runner.
 * @param repository - The repository the calls name.
 * @returns The calls.
 *
 * @example The latest changeset of a branch
 * ```typescript
 * const { sets } = await changeGit(runtime.git, repository).changesets(commit, 0, 1)
 * ```
 */
export function changeGit(git: Pick<GitRunner, 'run'>, repository: PageRepository): ChangeGit {
  const call = pageCall(git, repository)
  return freeze({
    changesets: async (to: string, skip: number, count: number) => {
      const read = (from: number, most: number, files: boolean): ReturnType<PageCall> =>
        call(
          [
            'log',
            '--first-parent',
            '--no-color',
            // why: what shapes a diff goes with the files alone; `--diff-merges` without `--numstat` makes Git write every merge's whole patch, which counts against the bound and runs into the mark of the changeset after it
            ...(files ? ['--diff-merges=first-parent', '--no-renames', '--no-ext-diff', '--no-textconv', '--numstat'] : []),
            '-z',
            // why: the parents come last, since a merge may name thousands of them: a header that passes the bound then cuts them, and not what a row says
            '--format=%x01%x00%H%x00%an%x00%at%x00%s%x00%P%x00',
            `--skip=${from}`,
            `--max-count=${most}`,
            to,
          ],
          LOG_BYTES,
          'truncate'
        )
      const first = await read(skip, count, true)
      const sets = changesetsOf(pageOutput(first))
      if (!first.truncated) return freeze({ sets })
      // why: a read cut at its bound may have cut the last changeset's files, and a changeset shown with some of its files would be a wrong one; it and the ones after it are read again without their files, so a page holds the changesets its number says and none is skipped
      const whole = sets.slice(0, -1)
      const bare: Changeset[] = []
      while (whole.length + bare.length < count) {
        const again = await read(skip + whole.length + bare.length, count - whole.length - bare.length, false)
        const got = changesetsOf(pageOutput(again))
        // why: a changeset whose header alone passes the bound is the only one of its read, and is kept as far as it was read, so every read moves on
        bare.push(...(again.truncated && got.length > 1 ? got.slice(0, -1) : got))
        if (!again.truncated || got.length === 0) break
      }
      return freeze({ sets: freeze([...whole, ...bare.map((set) => freeze({ ...set, files: null }))]) })
    },
    files: async (tree: string) => {
      const result = await call(['ls-tree', '-r', '-z', '-l', tree], TREE_BYTES, 'truncate')
      const entries = pageOutput(result)
        .split('\0')
        .slice(0, -1)
        .map((entry): TreeEntry => {
          const tab = entry.indexOf('\t')
          const [mode, type, id, size] = entry.slice(0, tab).split(/ +/) as [string, string, string, string]
          return freeze({ mode, type, id, size: size === '-' ? null : Number(size), name: entry.slice(tab + 1) })
        })
      return freeze({ entries, truncated: result.truncated })
    },
  })
}

/**
 * Reads when each path was last touched within some changesets: every file by its path, and every directory on the way to one by its
 * path with a slash at its end.
 *
 * @param sets - The changesets, newest first.
 * @returns The touches, by path.
 *
 * @example The latest changeset alone, for the marks on a listing
 * ```typescript
 * const touches = touchesOf(sets.slice(0, 1))
 * touches.get('src/') // => { set: 0, lines: null }
 * ```
 */
export function touchesOf(sets: readonly Changeset[]): ReadonlyMap<string, Touch> {
  const touches = createMap<string, Touch>()
  sets.forEach((changeset, set) => {
    for (const file of changeset.files ?? []) {
      if (!touches.has(file.path))
        touches.set(file.path, freeze({ set, lines: file.added === null || file.removed === null ? null : file.added + file.removed }))
      for (let slash = file.path.indexOf('/'); slash !== -1; slash = file.path.indexOf('/', slash + 1)) {
        const directory = file.path.slice(0, slash + 1)
        if (!touches.has(directory)) touches.set(directory, freeze({ set, lines: null }))
      }
    }
  })
  return touches
}

/**
 * Says how strongly an entry is marked for the latest changeset: a file by how many lines of it changed, up to 8, up to 64 or more; a
 * directory hollow when it holds such a file; anything the latest changeset left alone not at all.
 *
 * @param touches - The touches of the changesets read.
 * @param path - The entry's path from the root.
 * @param directory - Whether it is a directory.
 * @returns The strength of its mark.
 *
 * @example A file the latest changeset rewrote
 * ```typescript
 * heatOf(touches, 'src/lib/render.ts', false) // => 3
 * ```
 */
export function heatOf(touches: ReadonlyMap<string, Touch>, path: string, directory: boolean): Heat {
  const touch = touches.get(directory ? `${path}/` : path)
  if (touch === undefined || touch.set !== 0) return 'none'
  if (directory) return 'in'
  // why: a binary file has no lines to count, and a change to one is neither slight nor a rewrite
  return touch.lines === null ? 2 : touch.lines <= 8 ? 1 : touch.lines <= 64 ? 2 : 3
}
