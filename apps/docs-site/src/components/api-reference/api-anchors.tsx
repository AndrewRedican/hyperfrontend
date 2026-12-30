'use client'

import type { ReactNode } from 'react'
import { createContext, useContext } from 'react'

const AnchorsContext = createContext(true)

/** Props for {@link ApiAnchors}. */
interface ApiAnchorsProps {
  /** Whether the declarations below carry their `api-` ids */
  enabled: boolean
  /** The declarations */
  children: ReactNode
}

/**
 * Turns the `api-` ids of the declarations below it on or off.
 *
 * A page gives each id once. Where a page shows a declaration a second time, such as a twin
 * declared once per platform on a package's landing page, or the type documented beside a
 * value of the same name, the second copy renders without ids so a link reaches the first.
 * @param props - See {@link ApiAnchorsProps}.
 * @param props.enabled - Whether the ids are rendered
 * @param props.children - The declarations
 * @returns The provider
 */
export function ApiAnchors({ enabled, children }: ApiAnchorsProps) {
  return <AnchorsContext.Provider value={enabled}>{children}</AnchorsContext.Provider>
}

/**
 * The id an element of a declaration carries, or none where its ids are turned off.
 *
 * @param id - The id the element would carry
 * @returns The id, or undefined
 */
export function useApiAnchor(id: string | undefined): string | undefined {
  return useContext(AnchorsContext) ? id : undefined
}
