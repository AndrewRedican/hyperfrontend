/** The kind of a documented export that exists at run time, as the reference labels it. */
export type ApiKind = 'function' | 'class' | 'variable' | 'enum' | 'namespace'

/** What the reference calls each kind of export, as its own badges do. */
export const API_KIND_LABELS: Readonly<Record<ApiKind, string>> = {
  function: 'function',
  class: 'class',
  variable: 'const',
  enum: 'enum',
  namespace: 'namespace',
}

/** The documentation of one entry point. */
export interface EntryDocs {
  /** The entry point's own page, with a trailing slash; null where it has none. */
  readonly href: string | null
  /** The page whose `api-<name>` anchors hold its exports, with a trailing slash. */
  readonly reference: string
  /** Each documented export's kind, by name. */
  readonly kinds: Readonly<Record<string, ApiKind>>
}

/** The pages of one package of the workspace. */
export interface PackageLinks {
  /** Its documentation page, with a trailing slash. */
  readonly docs: string
  /** Its size page, with a trailing slash; null for a package npm does not have. */
  readonly sizes: string | null
}

/** The documentation the size page of one package links to. */
export interface SizeDocs {
  /** The package's documentation page, with a trailing slash; null where it has none. */
  readonly packageHref: string | null
  /** Each documented entry point, by subpath, `.` for the root. */
  readonly entries: Readonly<Record<string, EntryDocs>>
  /** Every documented package of the workspace, by name. */
  readonly packages: Readonly<Record<string, PackageLinks>>
}

/** The documentation of one export. */
export interface ExportDocs {
  /** Its kind, or null for an export the reference does not hold. */
  readonly kind: ApiKind | null
  /** Its reference, or null for an export the reference does not hold. */
  readonly href: string | null
}

/** Documentation that links nowhere, for a page built without any. */
export const NO_DOCS: SizeDocs = { packageHref: null, entries: {}, packages: {} }

/**
 * The documentation of one export of an entry point.
 *
 * @param docs - The package's documentation index
 * @param subpath - The entry point's subpath
 * @param name - What the entry point exports it as
 * @returns Its kind and its reference, both null for an export the reference does not hold
 *
 * @example
 * ```typescript
 * exportDocs(docs, './service', 'runForge') // => { kind: 'function', href: '/docs/libraries/forge/service/#api-runForge' }
 * ```
 */
export function exportDocs(docs: SizeDocs, subpath: string, name: string): ExportDocs {
  const entry = docs.entries[subpath]
  const kind = entry?.kinds[name]
  return entry === undefined || kind === undefined ? { kind: null, href: null } : { kind, href: `${entry.reference}#api-${name}` }
}

/**
 * The package a bare specifier names: its first segment, or its first two for a scoped name.
 *
 * @param specifier - A bare import specifier
 * @returns The package's name
 *
 * @example
 * ```typescript
 * packageOfSpecifier('@hyperfrontend/server/kernel') // => '@hyperfrontend/server'
 * ```
 */
export function packageOfSpecifier(specifier: string): string {
  const segments = specifier.split('/')
  return specifier.startsWith('@') ? segments.slice(0, 2).join('/') : (segments[0] as string)
}
