import type { PageGit, RefTip, TreeEntry } from './git'
import type { RevisionSource } from './resolve'
import { describe, expect, it } from '@hyperfrontend/testing'
import { isObjectId, MOST_NAME_SEGMENTS, MOST_PATH_SEGMENTS, resolveName, resolveRevision, walkPath } from './resolve'

const COMMIT = 'c'.repeat(40)
const OTHER = 'd'.repeat(40)
const TAGGED = 'e'.repeat(40)
const BLOB = 'b'.repeat(40)

/** What a stand-in repository holds. */
interface Held {
  /** The branches, by name: the object each names and its type. */
  readonly heads?: Readonly<Record<string, readonly [id: string, type: string]>>
  /** The tags, likewise. */
  readonly tags?: Readonly<Record<string, readonly [id: string, type: string]>>
  /** The type of each object asked for by id. */
  readonly types?: Readonly<Record<string, string>>
  /** The commit each tag object peels to. */
  readonly peeled?: Readonly<Record<string, string>>
  /** The entries of each tree. */
  readonly trees?: Readonly<Record<string, readonly TreeEntry[]>>
}

/**
 * Builds a repository's refs by name.
 *
 * @param refs - The object and its type of each name.
 * @returns Each name with what it points at.
 */
function tips(refs: Readonly<Record<string, readonly [id: string, type: string]>> = {}): Map<string, RefTip> {
  return new Map(Object.entries(refs).map(([name, [id, type]]) => [name, { name, id, type, commit: type === 'commit', created: 0 }]))
}

/**
 * Builds a stand-in for a repository's Git calls that answers from what it is told the repository holds.
 *
 * @param held - The refs, the objects' types, what tags peel to and the trees.
 * @param hex - The length of the repository's object ids.
 * @returns What a revision is read against.
 */
function source(held: Held, hex = 40): RevisionSource {
  const git = {
    refs: async () => ({ heads: tips(held.heads), tags: tips(held.tags) }),
    typeOf: async (id: string) => held.types?.[id] ?? null,
    commitOf: async (id: string) => held.peeled?.[id] ?? null,
    tree: async (id: string) => ({ entries: held.trees?.[id] ?? [], truncated: false }),
  } as unknown as PageGit
  return { git, hex, defaultBranch: 'main' }
}

/**
 * Builds a tree's entry.
 *
 * @param name - What the tree calls it.
 * @param type - `tree` or `blob`.
 * @param id - The object it names.
 * @returns A line of a tree, for a file or a directory.
 */
function entry(name: string, type: string, id: string): TreeEntry {
  return { mode: type === 'tree' ? '040000' : '100644', type, id, size: type === 'tree' ? null : 1, name }
}

describe('isObjectId', () => {
  it.each([
    ['a whole id', 40, COMMIT, true],
    ['a whole id of a SHA-256 repository', 64, 'a'.repeat(64), true],
    ['an abbreviated id', 40, 'ccccccc', false],
    ['an id of the other length', 64, COMMIT, false],
    ['upper-case digits', 40, 'C'.repeat(40), false],
    ['a name of the same length', 40, 'z'.repeat(40), false],
  ])('reads %s', (_name, hex, text, expected) => {
    expect(isObjectId(hex, text)).toBe(expected)
  })
})

describe('resolveRevision', () => {
  it('takes a first segment that is the id of a commit as that commit, and the rest as the path', async () => {
    expect(await resolveRevision(source({ types: { [COMMIT]: 'commit' } }), [COMMIT, 'docs', 'guide.md'])).toEqual({
      commit: COMMIT,
      revision: COMMIT,
      pinned: true,
      path: ['docs', 'guide.md'],
    })
  })

  it('takes an id of 64 characters in a SHA-256 repository', async () => {
    const id = 'a'.repeat(64)
    expect((await resolveRevision(source({ types: { [id]: 'commit' } }, 64), [id]))?.pinned).toBe(true)
  })

  it('reads an id that names no commit as a name', async () => {
    expect(await resolveRevision(source({ types: { [BLOB]: 'blob' }, heads: { [BLOB]: [COMMIT, 'commit'] } }), [BLOB])).toEqual({
      commit: COMMIT,
      revision: BLOB,
      pinned: false,
      path: [],
    })
  })

  it("takes HEAD as the default branch's tip", async () => {
    expect(await resolveRevision(source({ heads: { main: [COMMIT, 'commit'] } }), ['HEAD', 'docs'])).toEqual({
      commit: COMMIT,
      revision: 'HEAD',
      pinned: false,
      path: ['docs'],
    })
  })

  it('finds no HEAD in a repository without its default branch', async () => {
    expect(await resolveRevision(source({ heads: { other: [COMMIT, 'commit'] } }), ['HEAD'])).toBeNull()
  })

  it('takes the longest prefix that names a branch', async () => {
    const held = { heads: { feature: [OTHER, 'commit'], 'feature/pages': [COMMIT, 'commit'] } } as const
    expect(await resolveRevision(source(held), ['feature', 'pages', 'docs'])).toEqual({
      commit: COMMIT,
      revision: 'feature/pages',
      pinned: false,
      path: ['docs'],
    })
  })

  it('takes a shorter prefix when no longer one names a ref', async () => {
    expect((await resolveRevision(source({ heads: { feature: [OTHER, 'commit'] } }), ['feature', 'pages']))?.path).toEqual(['pages'])
  })

  it('takes a branch before a tag of the same name', async () => {
    const held = { heads: { stable: [COMMIT, 'commit'] }, tags: { stable: [OTHER, 'commit'] } } as const
    expect((await resolveRevision(source(held), ['stable']))?.commit).toBe(COMMIT)
  })

  it('takes a tag when no branch has the name', async () => {
    expect((await resolveRevision(source({ tags: { light: [COMMIT, 'commit'] } }), ['light']))?.commit).toBe(COMMIT)
  })

  it('peels an annotated tag to its commit', async () => {
    const held = { tags: { 'v1.0.0': [TAGGED, 'tag'] }, peeled: { [TAGGED]: COMMIT } } as const
    expect((await resolveRevision(source(held), ['v1.0.0', 'docs']))?.commit).toBe(COMMIT)
  })

  it('finds nothing for a tag that peels to no commit', async () => {
    expect(await resolveRevision(source({ tags: { data: [BLOB, 'blob'] } }), ['data'])).toBeNull()
  })

  it('finds nothing for a name the repository does not hold', async () => {
    expect(await resolveRevision(source({ heads: { main: [COMMIT, 'commit'] } }), ['gone', 'docs'])).toBeNull()
  })

  it('looks for a name in as many segments as its bound and no more', async () => {
    const name = Array.from({ length: MOST_NAME_SEGMENTS + 1 }, () => 'a')
    expect(await resolveRevision(source({ heads: { [name.join('/')]: [COMMIT, 'commit'] } }), name)).toBeNull()
  })

  it('finds a name of as many segments as its bound', async () => {
    const name = Array.from({ length: MOST_NAME_SEGMENTS }, () => 'a')
    expect((await resolveRevision(source({ heads: { [name.join('/')]: [COMMIT, 'commit'] } }), [...name, 'docs']))?.path).toEqual(['docs'])
  })
})

describe('resolveName', () => {
  it('takes the id of a commit', async () => {
    expect(await resolveName(source({ types: { [COMMIT]: 'commit' } }), COMMIT)).toEqual({
      commit: COMMIT,
      revision: COMMIT,
      pinned: true,
      path: [],
    })
  })

  it("takes HEAD as the default branch's tip", async () => {
    expect((await resolveName(source({ heads: { main: [COMMIT, 'commit'] } }), 'HEAD'))?.commit).toBe(COMMIT)
  })

  it('finds no HEAD in an empty repository', async () => {
    expect(await resolveName(source({}), 'HEAD')).toBeNull()
  })

  it('takes the whole text as the name of a branch, slashes included', async () => {
    expect(await resolveName(source({ heads: { 'feature/pages': [COMMIT, 'commit'] } }), 'feature/pages')).toEqual({
      commit: COMMIT,
      revision: 'feature/pages',
      pinned: false,
      path: [],
    })
  })

  it('takes a tag when no branch has the name', async () => {
    const held = { tags: { 'v1.0.0': [TAGGED, 'tag'] }, peeled: { [TAGGED]: COMMIT } } as const
    expect((await resolveName(source(held), 'v1.0.0'))?.commit).toBe(COMMIT)
  })

  it('never looks for a prefix', async () => {
    expect(await resolveName(source({ heads: { feature: [COMMIT, 'commit'] } }), 'feature/pages')).toBeNull()
  })
})

describe('walkPath', () => {
  const trees = {
    root: [entry('docs', 'tree', 'docs-tree'), entry('README.md', 'blob', 'readme')],
    'docs-tree': [entry('guide.md', 'blob', 'guide')],
  }

  it('answers the root as a tree for no path', async () => {
    expect(await walkPath(source({ trees }).git, 'root', [])).toEqual({ mode: '040000', type: 'tree', id: 'root', size: null, name: '' })
  })

  it('walks to a file a directory down', async () => {
    expect((await walkPath(source({ trees }).git, 'root', ['docs', 'guide.md']))?.id).toBe('guide')
  })

  it('walks to a directory', async () => {
    expect((await walkPath(source({ trees }).git, 'root', ['docs']))?.type).toBe('tree')
  })

  it('finds nothing for a name the directory does not hold', async () => {
    expect(await walkPath(source({ trees }).git, 'root', ['docs', 'gone.md'])).toBeNull()
  })

  it('matches a name exactly, its case included', async () => {
    expect(await walkPath(source({ trees }).git, 'root', ['readme.md'])).toBeNull()
  })

  it('finds nothing below a file', async () => {
    expect(await walkPath(source({ trees }).git, 'root', ['README.md', 'x'])).toBeNull()
  })

  it('walks no path of more segments than its bound', async () => {
    expect(
      await walkPath(
        source({ trees }).git,
        'root',
        Array.from({ length: MOST_PATH_SEGMENTS + 1 }, () => 'docs')
      )
    ).toBeNull()
  })
})
