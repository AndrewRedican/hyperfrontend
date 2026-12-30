'use client'

import type { ReactNode } from 'react'
import type { TypeLinkResolver } from './type-utils'
import { createContext, useContext, useMemo } from 'react'
import { getExternalTypeHref } from './external-links'

/** Docs location and linkable exports for one hyperfrontend package. */
export interface PackageSymbolLinks {
  /** The package's docs page, with a trailing slash */
  href: string
  /** Exported symbol names, each with the page that anchors it as `api-<name>`, trailing slash included */
  symbols: Record<string, string>
}

/** Package name → docs page and linkable exported symbols. */
export type ApiLinkIndex = Record<string, PackageSymbolLinks>

/** Context value shared by every type renderer under one API reference. */
interface ApiLinkContextValue {
  /** Hyperfrontend packages whose exports can be linked */
  index: ApiLinkIndex
  /** Package the current page documents, for references TypeDoc left unattributed */
  currentPackage?: string
  /** Names of the current package anchored on the current page, linked in place */
  pageSymbols?: Readonly<Record<string, true>>
}

const ApiLinkContext = createContext<ApiLinkContextValue>({ index: {} })

/** Props for {@link ApiLinkProvider}. */
export interface ApiLinkProviderProps {
  /** Hyperfrontend packages whose exports can be linked */
  index: ApiLinkIndex
  /** Package the current page documents */
  currentPackage?: string
  /** Names of the current package anchored on the current page, linked in place rather than to the page documenting them */
  pageSymbols?: Readonly<Record<string, true>>
  /** The API reference subtree that should link its type names */
  children: ReactNode
}

/**
 * Provides the symbol-link index that lets type names in an API reference link
 * to where each type is defined — another entry on the same page, another
 * hyperfrontend package's API reference, or external documentation.
 * @param props - Component props
 * @param props.index - Hyperfrontend packages whose exports can be linked
 * @param props.currentPackage - Package the current page documents
 * @param props.pageSymbols - Names of the current package anchored on the current page
 * @param props.children - The API reference subtree that should link its type names
 * @returns The provider wrapping the given children
 */
export function ApiLinkProvider({ index, currentPackage, pageSymbols, children }: ApiLinkProviderProps) {
  const value = useMemo(() => ({ index, currentPackage, pageSymbols }), [index, currentPackage, pageSymbols])
  return <ApiLinkContext.Provider value={value}>{children}</ApiLinkContext.Provider>
}

/**
 * Resolves link targets for referenced type names: hyperfrontend exports link
 * to their `api-<name>` anchor via the provided index, and platform, language,
 * and Node built-ins link out to their canonical documentation.
 * @returns The resolver used by type renderers to link type names
 */
export function useTypeLinkResolver(): TypeLinkResolver {
  const { index, currentPackage, pageSymbols } = useContext(ApiLinkContext)
  return useMemo<TypeLinkResolver>(
    () => (type) => {
      const name = (type.name ?? '').replace(/^globalThis\./, '')
      if (!name) return undefined
      const packageName = type.package ?? (typeof type.target === 'number' ? currentPackage : undefined)
      if (!packageName) return undefined
      // why: a type the page itself documents is a jump down the page, not a trip to another one
      if (packageName === currentPackage && pageSymbols?.[name]) return { href: `#api-${name}` }
      const entry = index[packageName]
      if (entry) {
        const page = entry.symbols[name]
        return page ? { href: `${page}#api-${name}` } : undefined
      }
      const external = getExternalTypeHref(packageName, name)
      return external ? { href: external, external: true } : undefined
    },
    [index, currentPackage, pageSymbols]
  )
}
