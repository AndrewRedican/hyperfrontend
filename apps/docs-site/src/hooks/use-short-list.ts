'use client'

import type { FoldOptions } from '@/lib/short-list'
import { foldList } from '@/lib/short-list'
import { useState } from 'react'

/** A long list shown by its first rows, with the rest one step away. */
export interface ShortList<Item> {
  /** The rows to draw */
  shown: readonly Item[]
  /** How many rows the fold holds back; 0 once the list is open, filtered, or short enough to show whole */
  hidden: number
  /** Whether the list is long enough to offer a filter */
  filterable: boolean
  /** What the filter holds */
  query: string
  /** Sets what the filter holds */
  setQuery: (query: string) => void
  /** Shows every row, or folds the list back */
  setOpen: (open: boolean) => void
  /** Whether every row is shown at the reader's asking */
  open: boolean
}

/**
 * Folds a long list to its first rows, and filters it by text.
 *
 * The rows arrive ranked, so the first few are the ones that matter most and
 * the rest are one press away. A filter searches the whole list, folded or
 * not, and a list short enough to read at a glance is never folded.
 *
 * @param items - Every row, ranked
 * @param options - How many rows are shown before the fold, the text a row is filtered by, and a row that is shown wherever it falls
 * @returns The rows to draw, and what the fold and the filter hold
 * @example The exports of an entry point, largest first
 * ```tsx
 * const list = useShortList(entry.exports, { limit: 8, textOf: (item) => item.name })
 * ```
 */
export function useShortList<Item>(items: readonly Item[], options: FoldOptions<Item>): ShortList<Item> {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const folded = foldList(items, options, { query, open })
  return { shown: folded.shown, hidden: folded.hidden, filterable: folded.folds, query, setQuery, setOpen, open }
}
