'use client'

import type { ImportMirror } from '@/lib/runtime-imports'
import type { ReactNode, RefObject } from 'react'
import { commentRanges, importTranslator, inFences, insideAny } from '@/lib/runtime-imports'
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { createWeakMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/weak-map'

/** The runtime a page shows its imports for, and the means to change it. */
export interface RuntimeChoice {
  /** The runtime every import path on the page is shown for */
  runtime: string
  /** Shows every import path on the page for another runtime */
  setRuntime: (runtime: string) => void
  /** Rewrites the import paths of a code text for the runtime shown, keeping those in its comments or at the offsets `skip` names */
  translate: (code: string, skip?: (index: number) => boolean) => string
}

/** The page's choice, absent outside a page of an isomorphic package. */
const RuntimeContext = createContext<RuntimeChoice | null>(null)

/** Props for {@link RuntimeProvider}. */
interface RuntimeProviderProps {
  /** Each mirrored entry of the package, as its import path on each platform */
  table: readonly (readonly ImportMirror[])[]
  /** The runtime shown first: a platform page's own, otherwise the first a mirrored entry names */
  initialRuntime?: string
  /** The page */
  children: ReactNode
}

/**
 * Holds the one runtime a page of an isomorphic package shows its imports for, so every
 * runtime switch on the page changes every import path on it: the import boxes, the examples,
 * the code of descriptions and of the README. A package with no mirrored entry gets no choice.
 * @param props - See {@link RuntimeProviderProps}.
 * @param props.table - Each mirrored entry's import paths
 * @param props.initialRuntime - The runtime shown first
 * @param props.children - The page
 * @returns The page, within the choice
 */
export function RuntimeProvider({ table, initialRuntime, children }: RuntimeProviderProps) {
  const first = initialRuntime ?? table[0]?.[0]?.runtime ?? null
  const [runtime, setRuntime] = useState(first)
  const translator = useMemo(() => importTranslator(table), [table])
  const choice = useMemo(
    () =>
      runtime === null
        ? null
        : { runtime, setRuntime, translate: (code: string, skip?: (index: number) => boolean) => translator(code, runtime, skip) },
    [runtime, translator]
  )
  return <RuntimeContext.Provider value={choice}>{children}</RuntimeContext.Provider>
}

/**
 * The page's runtime choice.
 * @returns The choice, or null outside a page of an isomorphic package
 */
export function useRuntimeChoice(): RuntimeChoice | null {
  return useContext(RuntimeContext)
}

/**
 * A code text with its import paths shown for the page's runtime.
 * @param code - The code as written
 * @param markdown - Whether the text is markdown, whose fenced blocks alone are code
 * @returns The code for the runtime shown, or as written outside a page of an isomorphic package
 */
export function useRuntimeCode(code: string, markdown = false): string {
  const choice = useContext(RuntimeContext)
  return useMemo(() => {
    if (choice === null) return code
    return markdown ? inFences(code, (block) => choice.translate(block)) : choice.translate(code)
  }, [choice, code, markdown])
}

/**
 * Shows the import paths of every `<pre>` inside a container of rendered HTML for the page's
 * runtime, rewriting its text in place from the text it was rendered with, so switching back
 * restores it exactly and a copy control reading the block copies what it shows.
 * @param container - The container of the rendered HTML
 */
export function useRuntimeCodeIn(container: RefObject<HTMLElement | null>): void {
  const choice = useContext(RuntimeContext)
  const written = useRef(createWeakMap<Text, string>())
  useEffect(() => {
    const root = container.current
    if (root === null || choice === null) return
    for (const block of root.querySelectorAll('pre')) {
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
      const nodes: Text[] = []
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) nodes.push(node as Text)
      const originals = nodes.map((text) => {
        const original = written.current.get(text) ?? text.data
        written.current.set(text, original)
        return original
      })
      // why: highlighting splits a block into many text nodes, so its comments are found in the whole block's text and each node is told where it sits in it
      const inComment = insideAny(commentRanges(originals.join('')))
      let offset = 0
      nodes.forEach((text, index) => {
        const original = originals[index] as string
        const base = offset
        const shown = choice.translate(original, (at) => inComment(base + at))
        if (text.data !== shown) text.data = shown
        offset += original.length
      })
    }
  }, [choice, container])
}
