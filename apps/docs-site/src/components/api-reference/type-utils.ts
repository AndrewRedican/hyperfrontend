import type { TypeRef, TextBlock, Comment, Signature, TypeDocOutput, TypeDocNode } from './types'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { ReflectionKind } from './types'

/** One run of rendered type text, optionally carrying a link target. */
export interface TypeSegment {
  /** The literal text of this run */
  text: string
  /** Destination URL for the type name, when a resolver produced one */
  href?: string
  /** Whether the destination leaves the docs site */
  external?: boolean
}

/** Link target for a referenced type name. */
export interface TypeLinkTarget {
  /** Destination URL — site-relative for hyperfrontend types, absolute for external references */
  href: string
  /** Whether the destination leaves the docs site */
  external?: boolean
}

/** Produces the link target for a reference type, or undefined to render it as plain text. */
export type TypeLinkResolver = (type: TypeRef) => TypeLinkTarget | undefined

/**
 * Render a TypeRef to a list of text segments, linking referenced type names
 * through the given resolver
 *
 * @param type - The TypeRef to render
 * @param resolve - Resolver mapping a reference type to a link target
 * @returns Segments that concatenate to the human-readable type string
 */
export function renderTypeSegments(type: TypeRef | undefined, resolve?: TypeLinkResolver): TypeSegment[] {
  if (!type) return [{ text: 'unknown' }]

  const render = (inner: TypeRef | undefined): TypeSegment[] => renderTypeSegments(inner, resolve)

  /**
   * Joins rendered segment lists with a plain-text separator.
   *
   * @param parts - Segment lists to join
   * @param separator - Literal text placed between the lists
   * @returns The flattened, separated segment list
   */
  const joinSegments = (parts: TypeSegment[][], separator: string): TypeSegment[] =>
    parts.flatMap((part, index) => (index === 0 ? part : [{ text: separator }, ...part]))

  switch (type.type) {
    case 'intrinsic':
      return [{ text: type.name || 'unknown' }]

    case 'literal':
      if (typeof type.value === 'string') return [{ text: `"${type.value}"` }]
      if (typeof type.value === 'number' || typeof type.value === 'boolean') return [{ text: String(type.value) }]
      if (type.value === null) return [{ text: 'null' }]
      return [{ text: String(type.value) }]

    case 'reference': {
      const target = type.refersToTypeParameter ? undefined : resolve?.(type)
      const name: TypeSegment = target
        ? { text: type.name || 'unknown', href: target.href, external: target.external }
        : { text: type.name || 'unknown' }
      if (type.typeArguments && type.typeArguments.length > 0) {
        const args = joinSegments(type.typeArguments.map(render), ', ')
        return [name, { text: '<' }, ...args, { text: '>' }]
      }
      return [name]
    }

    case 'array':
      if (type.elementType) {
        const elementType = render(type.elementType)
        if (type.elementType.type === 'union' || type.elementType.type === 'intersection') {
          return [{ text: '(' }, ...elementType, { text: ')[]' }]
        }
        return [...elementType, { text: '[]' }]
      }
      return [{ text: 'unknown[]' }]

    case 'union':
      if (type.types) {
        return joinSegments(type.types.map(render), ' | ')
      }
      return [{ text: 'unknown' }]

    case 'intersection':
      if (type.types) {
        return joinSegments(type.types.map(render), ' & ')
      }
      return [{ text: 'unknown' }]

    case 'tuple':
      if (type.elements) {
        return [{ text: '[' }, ...joinSegments(type.elements.map(render), ', '), { text: ']' }]
      }
      return [{ text: '[]' }]

    case 'rest':
      if (type.elementType) {
        return [{ text: '...' }, ...render(type.elementType)]
      }
      return [{ text: '...unknown' }]

    case 'reflection':
      if (type.declaration?.signatures?.[0]) {
        const sig = type.declaration.signatures[0]
        const params = joinSegments(
          sig.parameters?.map((p) => [{ text: `${p.name}${p.flags?.isOptional ? '?' : ''}: ` }, ...render(p.type)]) ?? [],
          ', '
        )
        return [{ text: '(' }, ...params, { text: ') => ' }, ...render(sig.type)]
      }
      if (type.declaration?.children) {
        const props = joinSegments(
          type.declaration.children.map((child) => [{ text: `${child.name}: ` }, ...render(child.type)]),
          '; '
        )
        return [{ text: '{ ' }, ...props, { text: ' }' }]
      }
      return [{ text: '{ }' }]

    case 'conditional':
      return [{ text: 'conditional' }]

    case 'mapped':
      return [{ text: 'mapped' }]

    case 'indexedAccess':
      return [{ text: 'indexedAccess' }]

    case 'templateLiteral':
      return [{ text: 'templateLiteral' }]

    default:
      return [{ text: 'unknown' }]
  }
}

/**
 * Render a signature's type parameters, parameters and return type as segments, the way a
 * reference prints them after the symbol's name: `<T>(a: A, b?: B, ...rest: C[]): R`.
 *
 * Every surface that prints a callable shares this, so a function, a method and a
 * constructor fold their optional and rest markers identically.
 *
 * @param signature - The signature to render
 * @param resolve - Resolver mapping a reference type to a link target
 * @returns Segments that concatenate to the signature text
 * @example
 * ```typescript
 * signatureSegments(node.signatures[0]).map((segment) => segment.text).join('')
 * // '(event: Event, eventHandler: EventHandler): void'
 * ```
 */
export function signatureSegments(signature: Signature, resolve?: TypeLinkResolver): TypeSegment[] {
  return [...parameterSegments(signature, resolve), { text: ': ' }, ...renderTypeSegments(signature.type, resolve)]
}

/**
 * Render a signature's type parameters and parameter list without its return type:
 * `<T>(a: A, b?: B)`. A constructor prints this alone, since what it returns is the class
 * whose entry it sits in.
 *
 * @param signature - The signature to render
 * @param resolve - Resolver mapping a reference type to a link target
 * @returns Segments that concatenate to the parenthesised parameter list
 */
export function parameterSegments(signature: Signature, resolve?: TypeLinkResolver): TypeSegment[] {
  const typeParams = signature.typeParameters?.map((tp) => tp.name).join(', ')
  const segments: TypeSegment[] = [{ text: `${typeParams ? `<${typeParams}>` : ''}(` }]
  signature.parameters?.forEach((p, index) => {
    const optional = p.flags?.isOptional ? '?' : ''
    const rest = p.flags?.isRest ? '...' : ''
    if (index > 0) segments.push({ text: ', ' })
    segments.push({ text: `${rest}${p.name}${optional}: ` }, ...renderTypeSegments(p.type, resolve))
  })
  segments.push({ text: ')' })
  return segments
}

/**
 * Render a signature to plain text, for surfaces that cannot carry links.
 *
 * @param signature - The signature to render
 * @returns The signature text after the symbol's name
 */
export function signatureText(signature: Signature): string {
  return signatureSegments(signature)
    .map((segment) => segment.text)
    .join('')
}

/**
 * Render a TypeRef to a human-readable type string
 *
 * @param type - The TypeRef to render
 * @returns Human-readable type string representation
 */
export function renderType(type: TypeRef | undefined): string {
  return renderTypeSegments(type)
    .map((segment) => segment.text)
    .join('')
}

/**
 * Render text blocks to a plain string
 *
 * @param blocks - Array of text blocks to render
 * @returns Concatenated plain text string
 */
export function renderTextBlocks(blocks: TextBlock[] | undefined): string {
  if (!blocks) return ''
  return blocks.map((block) => block.text).join('')
}

/**
 * Strip a leading dash-style name/description separator from extracted JSDoc
 * text. TypeDoc removes only the ASCII `-` form of `@param name - description`,
 * so em/en dash separators would otherwise leak into rendered descriptions.
 *
 * @param text - The extracted text to normalize
 * @returns The text without a leading dash separator
 */
function stripLeadingDashSeparator(text: string): string {
  return text.replace(/^\s*[—–]\s*/, '')
}

/**
 * Extract description from a comment
 *
 * @param comment - The comment to extract description from
 * @returns Description text from the comment summary
 */
export function getDescription(comment: Comment | undefined): string {
  if (!comment?.summary) return ''
  return stripLeadingDashSeparator(renderTextBlocks(comment.summary))
}

/**
 * Extract returns tag content from a comment
 *
 * @param comment - The comment to extract returns description from
 * @returns Text from the `@returns` tag
 */
export function getReturnsDescription(comment: Comment | undefined): string {
  if (!comment?.blockTags) return ''
  const returnsTag = comment.blockTags.find((tag) => tag.tag === '@returns')
  if (!returnsTag) return ''
  return stripLeadingDashSeparator(renderTextBlocks(returnsTag.content))
}

/** A fenced code block: its opening fence with any language, its code, its closing fence. */
const FENCED = /^```[^\n]*\n([\s\S]*?)\n?```$/

/**
 * Extract the value an `@default` tag gives
 *
 * @param comment - The comment to read
 * @returns The value as written, on one line, without the fence TypeDoc puts around it; empty when the comment has no `@default`
 */
export function getDefaultValue(comment: Comment | undefined): string {
  const tag = comment?.blockTags?.find((candidate) => candidate.tag === '@default' || candidate.tag === '@defaultValue')
  if (!tag) return ''
  const text = renderTextBlocks(tag.content).trim()
  return (FENCED.exec(text)?.[1] ?? text)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join(' ')
}

/**
 * Extract the position an `@positional` tag gives
 *
 * @param comment - The comment to read
 * @returns The position on the command line, counted from 1; empty when the comment has no `@positional`
 */
export function getPositional(comment: Comment | undefined): string {
  const tag = comment?.blockTags?.find((candidate) => candidate.tag === '@positional')
  return tag ? renderTextBlocks(tag.content).trim() : ''
}

/**
 * Text as an inline code span, its fence longer than any run of backticks inside it
 *
 * @param text - The literal shown
 * @returns The literal between backtick fences
 */
function codeSpan(text: string): string {
  const fence = '`'.repeat(max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length)) + 1)
  return fence.length > 1 ? `${fence} ${text} ${fence}` : `\`${text}\``
}

/**
 * The description of a property followed by what its tags add: the value it takes when unset and
 * its position on a command line
 *
 * @param comment - The comment TypeDoc read from the property
 * @returns Markdown, empty when the comment says nothing
 */
export function getPropertyDescription(comment: Comment | undefined): string {
  const description = getDescription(comment).trim()
  const value = getDefaultValue(comment)
  const position = getPositional(comment)
  if (!value && !position) return description
  // why: each note follows as a sentence of its own, so a description written without a closing stop gets one
  const summary = description && !/[.!?]$/.test(description) ? `${description}.` : description
  return [summary, value ? `Default: ${codeSpan(value)}.` : '', position ? `Positional argument ${position}.` : '']
    .filter(Boolean)
    .join(' ')
}

/** An example block with optional label */
export interface Example {
  /** Optional label for the example (e.g., "6-digit hex") */
  label?: string
  /** The example code */
  code: string
}

/**
 * Extract example blocks from a comment
 *
 * @param comment - The comment to extract examples from
 * @returns Array of example objects with label and code
 */
export function getExamples(comment: Comment | undefined): Example[] {
  if (!comment?.blockTags) return []
  return comment.blockTags
    .filter((tag) => tag.tag === '@example')
    .map((tag) => ({
      label: tag.name,
      code: renderTextBlocks(tag.content),
    }))
}

/**
 * Extract remarks content from a comment
 *
 * @param comment - The comment to extract remarks from
 * @returns Text from the `@remarks` tag
 */
export function getRemarks(comment: Comment | undefined): string {
  if (!comment?.blockTags) return ''
  const remarksTag = comment.blockTags.find((tag) => tag.tag === '@remarks')
  if (!remarksTag) return ''
  return stripLeadingDashSeparator(renderTextBlocks(remarksTag.content))
}

/**
 * Extract param descriptions from a comment by parameter name
 *
 * @param comment - The comment to extract param descriptions from
 * @returns Record mapping parameter names to their descriptions
 */
export function getParamDescriptions(comment: Comment | undefined): Record<string, string> {
  if (!comment?.blockTags) return {}
  const result: Record<string, string> = {}
  comment.blockTags
    .filter((tag) => tag.tag === '@param' && tag.name)
    .forEach((tag) => {
      if (tag.name) {
        const raw = renderTextBlocks(tag.content).trim()
        result[tag.name] = raw.replace(/^[-—–]\s*/, '')
      }
    })
  return result
}

/**
 * Builds a lookup map of node ID to TypeDocNode.
 * Traverses the entire TypeDoc output tree to index all nodes.
 *
 * @param data - TypeDoc output data to index
 * @returns Map from node ID to TypeDocNode
 */
export function buildNodeLookup(data: TypeDocOutput): Map<number, TypeDocNode> {
  const lookup = createMap<number, TypeDocNode>()

  /**
   * Recursively traverses a TypeDocNode and its children to populate the lookup map.
   *
   * @param node - The node to traverse and index
   */
  function traverse(node: TypeDocNode) {
    lookup.set(node.id, node)
    if (node.children) {
      node.children.forEach(traverse)
    }
  }

  if (data.children) {
    data.children.forEach(traverse)
  }

  return lookup
}

/**
 * Resolves a Reference node to its target declaration.
 * If the node is a Reference (kind 4194304), returns the target declaration.
 * Otherwise returns the node unchanged.
 *
 * @param node - The node to potentially resolve
 * @param lookup - Map of node IDs to TypeDocNodes
 * @returns The resolved target declaration or the original node
 */
export function resolveReference(node: TypeDocNode, lookup: Map<number, TypeDocNode>): TypeDocNode {
  if (node.kind === ReflectionKind.Reference && node.target !== undefined) {
    return lookup.get(node.target) ?? node
  }
  return node
}

/** Kinds whose declarations a consumer imports as values rather than as types. */
const VALUE_KINDS = createSet<number>([ReflectionKind.Variable, ReflectionKind.Function, ReflectionKind.Class, ReflectionKind.Enum])

/**
 * A declaration as one entry exports it: under the exported name, with the name it is
 * declared under kept when the two differ.
 *
 * @param declaration - The declaration, references resolved
 * @param name - The name the entry exports it under
 * @returns A copy carrying the exported name
 */
function exportedAs(declaration: TypeDocNode, name: string): TypeDocNode {
  return name === declaration.name ? { ...declaration } : { ...declaration, name, declaredName: declaration.name }
}

/**
 * Resolves a module's exports to the names a consumer imports, each name and each
 * declaration once.
 *
 * TypeDoc records one declaration per symbol, under the name it has in the first module it
 * converts, and every other module refers to it. A page renders the name its own entry
 * exports, so each declaration is copied under the module's name for it:
 *
 * - `export { a as b }` renders as `b`, with `declaredName` set to `a`.
 * - `export { a as default }` beside `a` marks `a` as the default export; a default with no
 *   named twin keeps the declaration's name.
 * - A second name for the same declaration is listed in `exportAliases`.
 * - A value and a type sharing one name are one entry, the value first, the type as its
 *   `partner`, so the name carries one anchor.
 *
 * @param exports - A module's child nodes, references included
 * @param lookup - Map of node IDs to TypeDocNodes
 * @returns The exported declarations in export order, one per name
 * @example
 * ```typescript
 * resolveUniqueExports(moduleNode.children ?? [], buildNodeLookup(data))
 * ```
 */
export function resolveUniqueExports(exports: TypeDocNode[], lookup: Map<number, TypeDocNode>): TypeDocNode[] {
  const resolved: TypeDocNode[] = []
  const byName = createMap<string, TypeDocNode>()
  const byId = createMap<number, TypeDocNode>()
  const defaults: TypeDocNode[] = []
  for (const node of exports) {
    const target = resolveReference(node, lookup)
    // why: a shared module of an isomorphic package says on its reference which platforms declare the export, and the page renders that with the declaration
    const declaration =
      node.platforms === undefined || target === node
        ? target
        : { ...target, platforms: node.platforms, ...(node.exclusive ? { exclusive: true } : {}) }
    if (node.name === 'default' && declaration.name !== 'default') {
      defaults.push(declaration)
      continue
    }
    const known = byId.get(declaration.id)
    if (known !== undefined) {
      if (known.name !== node.name) known.exportAliases = [...(known.exportAliases ?? []), node.name]
      continue
    }
    const named = byName.get(node.name)
    if (named === undefined) {
      const entry = exportedAs(declaration, node.name)
      resolved.push(entry)
      byName.set(node.name, entry)
      byId.set(declaration.id, entry)
      continue
    }
    // why: a value and a type of one name are one import to a consumer, so they share an entry and its anchor; the value leads because it is what runs
    if (VALUE_KINDS.has(declaration.kind) && !VALUE_KINDS.has(named.kind)) {
      const entry: TypeDocNode = {
        ...exportedAs(declaration, node.name),
        partner: { ...named, exportAliases: undefined, isDefaultExport: undefined },
        exportAliases: named.exportAliases,
        isDefaultExport: named.isDefaultExport,
      }
      resolved[resolved.indexOf(named)] = entry
      byName.set(node.name, entry)
      byId.set(named.id, entry)
      byId.set(declaration.id, entry)
    } else {
      named.partner = exportedAs(declaration, node.name)
      byId.set(declaration.id, named)
    }
  }
  for (const declaration of defaults) {
    const known = byId.get(declaration.id)
    if (known !== undefined) {
      known.isDefaultExport = true
      continue
    }
    const entry: TypeDocNode = { ...declaration, isDefaultExport: true }
    resolved.push(entry)
    byId.set(declaration.id, entry)
  }
  return resolved
}

/**
 * Extract the module description from a comment.
 * First checks for `@module` block tag content, then falls back to summary.
 *
 * @param comment - The comment to extract module description from
 * @returns Description text from the `@module` tag or summary
 */
export function getModuleDescription(comment: Comment | undefined): string {
  if (!comment) return ''

  if (comment.blockTags) {
    const moduleTag = comment.blockTags.find((tag) => tag.tag === '@module')
    if (moduleTag) {
      const content = stripLeadingDashSeparator(renderTextBlocks(moduleTag.content).trim())
      if (content) return content
    }
  }

  return stripLeadingDashSeparator(renderTextBlocks(comment.summary))
}
