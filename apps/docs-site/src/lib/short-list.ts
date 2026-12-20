/** How a list is folded. */
export interface FoldOptions<Item> {
  /** How many rows are shown before the fold. */
  readonly limit: number
  /** The text a row is filtered by. */
  readonly textOf: (item: Item) => string
  /** A row that is shown wherever it falls, such as the one that is open. */
  readonly keep?: (item: Item) => boolean
}

/** What the reader has done with a list. */
export interface FoldState {
  /** What the filter holds. */
  readonly query: string
  /** Whether the reader asked for every row. */
  readonly open: boolean
}

/** A list as far as it is shown. */
export interface Folded<Item> {
  /** The rows to draw. */
  readonly shown: readonly Item[]
  /** How many matching rows the fold holds back. */
  readonly hidden: number
  /** Whether the list is long enough to fold, and so to offer a filter. */
  readonly folds: boolean
}

/** How many rows past the limit a list may run before it is folded: a fold that hides two rows costs more than it saves. */
const SLACK = 2

/**
 * The rows of a ranked list to draw. A list is folded to its first rows only where that hides more than a couple; a filter searches
 * every row, folded or not, without regard to case.
 *
 * @param items - Every row, ranked
 * @param options - See {@link FoldOptions}.
 * @param state - See {@link FoldState}.
 * @returns The rows to draw, how many the fold holds back, and whether the list folds at all
 *
 * @example
 * ```typescript
 * foldList(['a', 'b', 'c', 'd', 'e'], { limit: 2, textOf: (item) => item }, { query: '', open: false })
 * // => { shown: ['a', 'b'], hidden: 3, folds: true }
 * ```
 */
export function foldList<Item>(items: readonly Item[], options: FoldOptions<Item>, state: FoldState): Folded<Item> {
  const needle = state.query.trim().toLowerCase()
  const folds = items.length > options.limit + SLACK
  const matched = needle === '' ? items : items.filter((item) => options.textOf(item).toLowerCase().includes(needle))
  const shown =
    !folds || state.open || needle !== ''
      ? matched
      : matched.filter((item, index) => index < options.limit || options.keep?.(item) === true)
  return { shown, hidden: matched.length - shown.length, folds }
}
