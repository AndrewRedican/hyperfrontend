'use client'

import type { TypeDocNode } from './types'
import { Fragment } from 'react'
import { useApiAnchor } from './api-anchors'
import { externalInheritedCount } from './api-exports'
import { TypeLink } from './type-link'

/** Props shared by the notes a declaration's entry carries about how it is exported. */
interface ExportNoteProps {
  /** The declaration, under the name its entry exports it */
  node: TypeDocNode
}

/**
 * The badge marking a declaration its entry also exports as the default, which is what a
 * default import, or Nx loading an executor, receives.
 * @param props - See {@link ExportNoteProps}.
 * @param props.node - The declaration
 * @returns The badge, or nothing for a declaration that is no default export
 */
export function DefaultExportBadge({ node }: ExportNoteProps) {
  if (!node.isDefaultExport) return null
  return (
    <span className="api-kind px-2 py-0.5 font-medium rounded-sm bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 shrink-0">
      default export
    </span>
  )
}

/** Props for {@link AliasName}. */
interface AliasNameProps {
  /** The further name */
  name: string
}

/**
 * One further name a declaration is exported under, anchored so a link to that name lands here.
 * @param props - See {@link AliasNameProps}.
 * @param props.name - The further name
 * @returns The name as code
 */
function AliasName({ name }: AliasNameProps) {
  const id = useApiAnchor(`api-${name}`)
  return (
    <code id={id} className="text-slate-700 dark:text-slate-300">
      {name}
    </code>
  )
}

/**
 * The line naming the other names an entry exports a declaration under, and the name it is
 * declared with where the entry renames it.
 * @param props - See {@link ExportNoteProps}.
 * @param props.node - The declaration
 * @returns The line, or nothing when the declaration has one name
 */
export function ExportNames({ node }: ExportNoteProps) {
  const aliases = node.exportAliases ?? []
  if (aliases.length === 0 && node.declaredName === undefined) return null
  return (
    <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
      {aliases.length > 0 && (
        <>
          Also exported as{' '}
          {aliases.map((alias, index) => (
            <Fragment key={alias}>
              {index > 0 && ', '}
              <AliasName name={alias} />
            </Fragment>
          ))}
          .{' '}
        </>
      )}
      {node.declaredName !== undefined && (
        <>
          Declared as <code>{node.declaredName}</code>.
        </>
      )}
    </p>
  )
}

/**
 * The line naming the types a class or interface extends, saying so where members it inherits
 * from a type outside the package are left to that type's own documentation.
 * @param props - See {@link ExportNoteProps}.
 * @param props.node - A class or interface
 * @returns The line, or nothing for a declaration that extends nothing
 */
export function ExtendsNote({ node }: ExportNoteProps) {
  const bases = node.extendedTypes ?? []
  if (bases.length === 0) return null
  const hidden = externalInheritedCount(node)
  return (
    <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
      Extends{' '}
      {bases.map((base, index) => (
        <Fragment key={index}>
          {index > 0 && ', '}
          <TypeLink type={base} />
        </Fragment>
      ))}
      {hidden > 0 && <>; the {hidden} members it inherits from outside this package are documented there, not repeated here</>}.
    </p>
  )
}
