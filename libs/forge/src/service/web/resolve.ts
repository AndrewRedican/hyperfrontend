import type { PageGit, RefTip, TreeEntry } from './git'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** What a revision in an address came to. */
export interface Resolved {
  /** The commit. */
  readonly commit: string
  /** The revision as the address wrote it: a commit id, `HEAD`, or a branch's or tag's name, which may hold slashes. */
  readonly revision: string
  /** Whether the revision is a commit id, whose pages never change. */
  readonly pinned: boolean
  /** The segments left after the revision: the path. */
  readonly path: readonly string[]
}

/** What an address's revision is read against. */
export interface RevisionSource {
  /** The repository's Git calls. */
  readonly git: PageGit
  /** How many hexadecimal characters its object ids have. */
  readonly hex: number
  /** The branch `HEAD` names. */
  readonly defaultBranch: string
}

/** The most segments of an address a branch's or a tag's name is looked for in. */
export const MOST_NAME_SEGMENTS = 16

/** The most segments of a path walked. */
export const MOST_PATH_SEGMENTS = 64

/**
 * Peels a ref's tip to its commit.
 *
 * @param git - The repository's Git calls.
 * @param tip - A branch's or a tag's tip, or `undefined` for none.
 * @returns The commit, or `null` for no tip and for a tag that names no commit.
 */
async function commitAt(git: PageGit, tip: RefTip | undefined): Promise<string | null> {
  if (tip === undefined) return null
  return tip.type === 'commit' ? tip.id : git.commitOf(tip.id)
}

/**
 * Tells whether a text has the shape of one of a repository's object ids, whole: abbreviated ids are never read.
 *
 * @param hex - How many hexadecimal characters the repository's object ids have.
 * @param text - A segment of an address.
 * @returns `true` for that many lower-case hexadecimal characters.
 *
 * @example An abbreviated id is no id
 * ```typescript
 * isObjectId(40, '4f2a9c1') // => false
 * ```
 */
export function isObjectId(hex: number, text: string): boolean {
  return text.length === hex && /^[0-9a-f]+$/.test(text)
}

/**
 * Reads a commit id or `HEAD`, the two revisions that are one segment by their shape.
 *
 * @param source - The repository.
 * @param first - The first segment of what the address holds after the route's word.
 * @returns The commit and whether it was named by id; `undefined` when the segment is neither; `null` for `HEAD` of an empty repository.
 */
async function byShape(source: RevisionSource, first: string): Promise<Pick<Resolved, 'commit' | 'pinned'> | null | undefined> {
  if (isObjectId(source.hex, first) && (await source.git.typeOf(first)) === 'commit') return freeze({ commit: first, pinned: true })
  if (first !== 'HEAD') return undefined
  const commit = await commitAt(source.git, (await source.git.refs()).heads.get(source.defaultBranch))
  return commit === null ? null : freeze({ commit, pinned: false })
}

/**
 * Resolves what an address holds after its route's word into a revision and a path. A first segment that is an id of a commit the
 * repository holds is that commit; `HEAD` is the default branch's tip; otherwise the revision is the longest prefix of at most 16 segments
 * that names a branch, then a tag, a branch first at equal length, which is how a branch whose name holds a slash is found. The names are
 * compared in Forge's code against one read of the refs, so nothing of the address reaches Git but an id of its own shape.
 *
 * @param source - The repository.
 * @param segments - The decoded segments, at least one.
 * @returns The commit, the revision and the path, or `null` for a revision the repository does not hold and a tag that names no commit.
 *
 * @example A branch whose name holds a slash
 * ```typescript
 * await resolveRevision(source, ['feature', 'pages', 'docs', 'guide.md'])
 * // => { commit: '9c1f…', revision: 'feature/pages', pinned: false, path: ['docs', 'guide.md'] }
 * ```
 */
export async function resolveRevision(source: RevisionSource, segments: readonly string[]): Promise<Resolved | null> {
  const first = segments[0] as string
  const shaped = await byShape(source, first)
  if (shaped !== undefined) return shaped === null ? null : freeze({ ...shaped, revision: first, path: freeze(segments.slice(1)) })
  const { heads, tags } = await source.git.refs()
  for (let length = segments.length < MOST_NAME_SEGMENTS ? segments.length : MOST_NAME_SEGMENTS; length > 0; length--) {
    const revision = segments.slice(0, length).join('/')
    const tip = heads.get(revision) ?? tags.get(revision)
    if (tip === undefined) continue
    const commit = await commitAt(source.git, tip)
    return commit === null ? null : freeze({ commit, revision, pinned: false, path: freeze(segments.slice(length)) })
  }
  return null
}

/**
 * Resolves a whole text as one revision, as each side of a comparison is: a commit id, `HEAD`, or the exact name of a branch, then of a
 * tag.
 *
 * @param source - The repository.
 * @param name - One side of a comparison.
 * @returns The commit and the revision with no path, or `null` for a name the repository does not hold.
 *
 * @example One side of a comparison
 * ```typescript
 * await resolveName(source, 'v1.0.0')
 * // => { commit: '4f2a…', revision: 'v1.0.0', pinned: false, path: [] }
 * ```
 */
export async function resolveName(source: RevisionSource, name: string): Promise<Resolved | null> {
  let found = await byShape(source, name)
  if (found === undefined) {
    const { heads, tags } = await source.git.refs()
    const commit = await commitAt(source.git, heads.get(name) ?? tags.get(name))
    found = commit === null ? null : freeze({ commit, pinned: false })
  }
  return found === null ? null : freeze({ ...found, revision: name, path: freeze([]) })
}

/**
 * Walks a path from a commit's root tree, one listing per segment and an exact match of each name in Forge's code. A symbolic link is an
 * entry like any other and is never followed.
 *
 * @param git - The repository's Git calls.
 * @param root - The root tree's id.
 * @param path - The path's segments, none for the root.
 * @returns The entry the path names, the root as a tree without a name; `null` for a path the tree does not hold or of more than 64
 * segments.
 *
 * @example A file two directories down
 * ```typescript
 * await walkPath(git, tree, ['docs', 'guides', 'first.md'])
 * // => { mode: '100644', type: 'blob', id: '83ba…', size: 1204, name: 'first.md' }
 * ```
 */
export async function walkPath(git: PageGit, root: string, path: readonly string[]): Promise<TreeEntry | null> {
  if (path.length > MOST_PATH_SEGMENTS) return null
  let at: TreeEntry = freeze({ mode: '040000', type: 'tree', id: root, size: null, name: '' })
  for (const segment of path) {
    if (at.type !== 'tree') return null
    const next = (await git.tree(at.id)).entries.find((entry) => entry.name === segment)
    if (next === undefined) return null
    at = next
  }
  return at
}
