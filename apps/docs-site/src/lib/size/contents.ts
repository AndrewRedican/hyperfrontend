import type { Sizes } from './metrics'
import type { SizeFile, SizeReportView } from './report'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { pathInPackage, vendoredOwner } from './entries'
import { publishedSizes, sumSizes } from './metrics'

/**
 * A tarball's contents as a hierarchy: what kind of bytes they are, then the
 * folders and files that hold them. Every file is in exactly one category,
 * so the categories add up to the unpacked size.
 */

/**
 * What a file's bytes are: the package's own code, a vendored copy of another
 * package, declarations, or any other file.
 */
export type Category = 'own' | 'vendored' | 'types' | 'other'

/** Every category, in the order the page lists them. */
export const CATEGORIES: readonly Category[] = ['own', 'vendored', 'types', 'other']

/** What each category is called. */
export const CATEGORY_LABELS: Readonly<Record<Category, string>> = {
  own: 'Package code',
  vendored: 'Vendored',
  types: 'Declarations',
  other: 'Other',
}

/** A node of the hierarchy: a category, a package, a folder, or a file at the leaves. */
export interface ContentNode {
  /** Its place in the hierarchy, unique in the tree. */
  readonly id: string
  /** What it is called among its siblings. */
  readonly label: string
  /** The category of its bytes; null for the root, which holds several. */
  readonly category: Category | null
  /** Its files as the tarball holds them, summed. */
  readonly sizes: Sizes
  /** How many files it holds; 1 for a file. */
  readonly files: number
  /** Its nodes one level down, largest first; none for a file. */
  readonly children: readonly ContentNode[]
  /** The file, at a leaf. */
  readonly file: SizeFile | null
}

/** A file placed by the segments of its path below a node. */
interface Placed {
  /** The path's segments, the file's name last. */
  readonly segments: readonly string[]
  /** The file. */
  readonly file: SizeFile
}

/**
 * The category of a file.
 *
 * @param file - A file of the report
 * @returns Its category
 *
 * @example
 * ```typescript
 * categoryOf({ role: 'workspace' }) // => 'vendored'
 * ```
 */
export function categoryOf(file: Pick<SizeFile, 'role'>): Category {
  if (file.role === 'types') return 'types'
  if (file.role === 'workspace' || file.role === 'npm') return 'vendored'
  return file.role === 'own' || file.role === 'shared' ? 'own' : 'other'
}

/**
 * A node holding others: its figures the sums of theirs, its nodes largest first.
 *
 * @param id - Its place in the hierarchy
 * @param label - What it is called
 * @param category - The category of its bytes
 * @param children - Its nodes
 * @returns The node
 */
function group(id: string, label: string, category: Category | null, children: readonly ContentNode[]): ContentNode {
  return {
    id,
    label,
    category,
    sizes: sumSizes(children.map((child) => child.sizes)),
    files: children.reduce((total, child) => total + child.files, 0),
    children: [...children].sort((left, right) => right.sizes[0] - left.sizes[0] || left.label.localeCompare(right.label)),
    file: null,
  }
}

/**
 * A node holding the files and folders the first segment of each path names.
 *
 * @param id - The node's place in the hierarchy
 * @param label - What it is called
 * @param category - The category of the files
 * @param placed - The files, each by the segments of its path below the node
 * @returns The node
 */
function holder(id: string, label: string, category: Category, placed: readonly Placed[]): ContentNode {
  const names = [...createSet(placed.map((item) => item.segments[0] as string))]
  return group(
    id,
    label,
    category,
    names.map((name): ContentNode => {
      const here = placed.filter((item) => item.segments[0] === name)
      const leaf = here.find((item) => item.segments.length === 1)
      if (leaf !== undefined)
        return { id: `${id}/${name}`, label: name, category, sizes: publishedSizes(leaf.file), files: 1, children: [], file: leaf.file }
      return folder(
        `${id}/${name}`,
        name,
        category,
        here.map((item) => ({ segments: item.segments.slice(1), file: item.file }))
      )
    })
  )
}

/**
 * A folder. One that holds a single folder and nothing else is drawn as that folder, named by both, so a deep path costs one step
 * and not one per segment.
 *
 * @param id - The folder's place in the hierarchy
 * @param label - What it is called
 * @param category - The category of the files
 * @param placed - The files, each by the segments of its path below the folder
 * @returns The node
 */
function folder(id: string, label: string, category: Category, placed: readonly Placed[]): ContentNode {
  const node = holder(id, label, category, placed)
  const only = node.children[0]
  return node.children.length === 1 && only !== undefined && only.file === null ? { ...only, label: `${label}/${only.label}` } : node
}

/**
 * A category's node: a node a package for vendored code, then the folders and files of each path as the package holds it.
 *
 * @param category - Which of the four kinds of bytes the node holds
 * @param files - Its files
 * @returns The category's node, holding every one of the files
 */
function categoryNode(category: Category, files: readonly SizeFile[]): ContentNode {
  const label = CATEGORY_LABELS[category]
  if (category !== 'vendored') {
    return holder(
      category,
      label,
      category,
      files.map((file) => ({ segments: file.path.split('/'), file }))
    )
  }
  const owners = [...createSet(files.map(vendoredOwner))]
  return group(
    category,
    label,
    category,
    owners.map((owner) =>
      holder(
        `${category}/${owner}`,
        `${owner}`,
        category,
        files.filter((file) => vendoredOwner(file) === owner).map((file) => ({ segments: pathInPackage(file).split('/'), file }))
      )
    )
  )
}

/**
 * The hierarchy of a tarball's contents: category, then package for vendored code, then folders, then files.
 *
 * @param report - The version's size analysis
 * @returns The root, holding each category the tarball has a file of
 *
 * @example
 * ```typescript
 * contentsTree(report).children.map((node) => [node.label, node.files]) // => [['Package code', 60], ['Vendored', 48], ...]
 * ```
 */
export function contentsTree(report: SizeReportView): ContentNode {
  const categories = CATEGORIES.flatMap((category) => {
    const files = report.files.filter((file) => categoryOf(file) === category)
    return files.length === 0 ? [] : [categoryNode(category, files)]
  })
  // why: the categories keep the page's order, which the legend shares, where every other level is largest first
  return { ...group('', report.name, null, categories), children: categories }
}

/**
 * The nodes from the root down to a node.
 *
 * @param root - The hierarchy's root
 * @param id - The place of a node in it
 * @returns The nodes below the root that lead to it, the node last; empty for the root or a place the tree does not hold
 *
 * @example
 * ```typescript
 * pathTo(root, 'own/service/index.mjs').map((node) => node.label) // => ['Package code', 'service', 'index.mjs']
 * ```
 */
export function pathTo(root: ContentNode, id: string): ContentNode[] {
  const trail: ContentNode[] = []
  let node = root
  while (node.id !== id) {
    const next = node.children.find((child) => id === child.id || id.startsWith(`${child.id}/`))
    if (next === undefined) return []
    trail.push(next)
    node = next
  }
  return trail
}
