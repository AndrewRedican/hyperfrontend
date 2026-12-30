'use client'

import type { ApiHeadingLevel } from './heading-level'
import type { TypeDocNode } from './types'
import { AnchorLink } from '../anchor-link'
import { ApiAnchors, useApiAnchor } from './api-anchors'
import { groupMembers } from './api-exports'
import { DescriptionMarkdown } from './description-markdown'
import { ExampleBlock } from './example-block'
import { DefaultExportBadge, ExportNames, ExtendsNote } from './export-notes'
import { headingTag } from './heading-level'
import { HighlightMatch } from './highlight-match'
import { AccessorEntry, ConstructorEntry, MethodEntry, PropertyEntry } from './member-list'
import { TYPE_EXPRESSION_ATTRIBUTES, TypeLink } from './type-link'
import { getDescription, getExamples } from './type-utils'
import { ReflectionKind } from './types'

interface TypeDefinitionProps {
  node: TypeDocNode
  searchQuery?: string
  /** Heading level of the symbol's own heading, one under the section it is listed in; defaults to `h3` */
  level?: ApiHeadingLevel
}

/** The badge a declaration's kind is shown with. */
interface KindBadge {
  /** The keyword it shows */
  label: string
  /** Its colour classes */
  color: string
}

/**
 * How each kind of declaration is badged.
 *
 * @param kind - The declaration's reflection kind
 * @returns The keyword the badge shows and its colour classes
 */
function kindBadge(kind: number): KindBadge {
  switch (kind) {
    case ReflectionKind.Interface:
      return { label: 'interface', color: 'bg-purple-100 text-purple-700 dark:bg-purple-900/50 dark:text-purple-400' }
    case ReflectionKind.Class:
      return { label: 'class', color: 'bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-400' }
    case ReflectionKind.Variable:
      return { label: 'const', color: 'bg-green-100 text-green-700 dark:bg-green-900/50 dark:text-green-400' }
    case ReflectionKind.Enum:
      return { label: 'enum', color: 'bg-orange-100 text-orange-700 dark:bg-orange-900/50 dark:text-orange-400' }
    default:
      return { label: 'type', color: 'bg-teal-100 text-teal-700 dark:bg-teal-900/50 dark:text-teal-400' }
  }
}

/** Props for {@link PartnerDeclaration}. */
interface PartnerDeclarationProps {
  /** The second declaration of the name */
  node: TypeDocNode
  /** Heading level of the declaration it is documented with */
  level: ApiHeadingLevel
}

/**
 * The type documented beside a value of the same name, drawn inside the value's entry without
 * ids of its own, so the name keeps one anchor.
 * @param props - See {@link PartnerDeclarationProps}.
 * @param props.node - The second declaration of the name
 * @param props.level - Heading level of the declaration it is documented with
 * @returns The nested declaration
 */
export function PartnerDeclaration({ node, level }: PartnerDeclarationProps) {
  return (
    <div className="mt-4 pl-4 border-l-2 border-slate-200 dark:border-slate-700">
      <ApiAnchors enabled={false}>
        <TypeDefinition node={{ ...node, sources: undefined }} level={level} />
      </ApiAnchors>
    </div>
  )
}

export function TypeDefinition({ node, searchQuery = '', level = 3 }: TypeDefinitionProps) {
  const id = useApiAnchor(`api-${node.name}`)
  const Symbol = headingTag(level)
  const Sub = headingTag((level + 1) as ApiHeadingLevel | 6)
  const description = getDescription(node.comment)
  const examples = getExamples(node.comment)
  const isInterface = node.kind === ReflectionKind.Interface
  const isTypeAlias = node.kind === ReflectionKind.TypeAlias
  const isClass = node.kind === ReflectionKind.Class

  const isVariable = node.kind === ReflectionKind.Variable
  const { label: kindLabel, color: kindColor } = kindBadge(node.kind)

  const members = isInterface || isClass ? groupMembers(node) : null
  const properties = members ? [...members.properties, ...members.accessors] : []

  return (
    <div className="pt-8 pb-4 first:pt-4 border-b border-slate-200 dark:border-slate-800 last:border-0" id={id}>
      <div className="flex flex-wrap items-start gap-2 group">
        {id && <AnchorLink id={id} />}
        <span className={`api-kind px-2 py-0.5 font-medium rounded-sm ${kindColor} shrink-0`}>{kindLabel}</span>
        <DefaultExportBadge node={node} />
        <Symbol className="api-symbol min-w-0 flex-auto text-slate-900 dark:text-white">
          <HighlightMatch text={node.name} query={searchQuery} />
        </Symbol>
      </div>

      <ExportNames node={node} />

      {description && <DescriptionMarkdown text={description} className="mt-2 text-sm text-slate-600 dark:text-slate-400" />}

      {(isInterface || isClass) && <ExtendsNote node={node} />}

      {isVariable && node.type && (
        <div className="mt-3">
          <code className="api-type text-slate-700 dark:text-slate-300" {...TYPE_EXPRESSION_ATTRIBUTES}>
            const {node.name}: <TypeLink type={node.type} />
          </code>
        </div>
      )}

      {isVariable && node.defaultValue && (
        <div className="mt-1 text-sm">
          <span className="text-slate-500">Value:</span>{' '}
          <code className="api-type text-slate-700 dark:text-slate-300" {...TYPE_EXPRESSION_ATTRIBUTES}>
            {node.defaultValue}
          </code>
        </div>
      )}

      {/* For type aliases, show the type definition */}
      {isTypeAlias && node.type && (
        <div className="mt-3">
          <code className="api-type text-slate-700 dark:text-slate-300" {...TYPE_EXPRESSION_ATTRIBUTES}>
            type {node.name} = <TypeLink type={node.type} />
          </code>
        </div>
      )}

      {/* why: a constructor with a signature TypeDoc kept is one a consumer calls, so it is listed first, the way a reader meets the class */}
      {members && members.constructors.length > 0 && (
        <div className="mt-4">
          <Sub className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">Constructor</Sub>
          <div className="space-y-2">
            {members.constructors.map((constructor) => (
              <ConstructorEntry key={constructor.id} parent={node} node={constructor} level={level} />
            ))}
          </div>
        </div>
      )}

      {/* why: an accessor reads like a property to a consumer, so the two share one list in declaration order */}
      {properties.length > 0 && (
        <div className="mt-4">
          <Sub className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">Properties</Sub>
          <div className="space-y-2">
            {properties
              .sort((a, b) => (a.sources?.[0]?.line ?? 0) - (b.sources?.[0]?.line ?? 0))
              .map((member) =>
                member.kind === ReflectionKind.Accessor ? (
                  <AccessorEntry key={member.id} parent={node} node={member} />
                ) : (
                  <PropertyEntry key={member.id} parent={node} node={member} />
                )
              )}
          </div>
        </div>
      )}

      {members && members.methods.length > 0 && (
        <div className="mt-4">
          <Sub className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">Methods</Sub>
          <div className="space-y-3">
            {members.methods.map((method) => (
              <MethodEntry key={method.id} parent={node} node={method} level={level} />
            ))}
          </div>
        </div>
      )}

      {examples.length > 0 && (
        <div className="mt-4">
          <Sub className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">
            {examples.length === 1 ? 'Example' : 'Examples'}
          </Sub>
          {examples.map((example, index) => (
            <ExampleBlock key={index} code={example.code} label={example.label} />
          ))}
        </div>
      )}

      {node.partner && <PartnerDeclaration node={node.partner} level={level} />}

      {/* Source link if available */}
      {node.sources?.[0]?.url && (
        <div className="mt-3">
          <a
            href={node.sources[0].url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs text-slate-500 hover:text-primary-600 dark:hover:text-primary-400"
          >
            View source →
          </a>
        </div>
      )}
    </div>
  )
}
