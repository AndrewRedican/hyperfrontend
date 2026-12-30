/**
 * The options schema an executor or generator implies: the JSON schema of its options type, with
 * each property's description taken from its comment, its default from an `@default` tag holding
 * a literal and, for a generator, its command-line position from a `@positional` tag.
 *
 * @module lint/shared/options-schema
 */

import type * as TypeScript from 'typescript'
import type { Contribution } from '../../runner/packages'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { entries, fromEntries, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { isFile } from '@hyperfrontend/project-scope/core'

/** A JSON schema, or a part of one. */
export type JsonSchema = { [keyword: string]: unknown }

/** The schema a module's options imply, with what kept a tag out of it. */
export interface ImpliedSchema {
  /** The schema, or undefined when the module's options could not be found. */
  readonly schema?: JsonSchema
  /** Why the options or a tag could not be read, one sentence each. */
  readonly problems: readonly string[]
}

/** The dialect the schemas declare. */
const DIALECT = 'http://json-schema.org/schema'

/** The configurations a project's library is compiled with, in the order tried. */
const CONFIGURATIONS = ['tsconfig.lib.json', 'tsconfig.json']

/** A whole number from 1. */
const POSITION = /^[1-9]\d*$/

/** The programs built, by project root and modules. */
const programs = /*#__PURE__*/ createMap<string, TypeScript.Program>()

/** The compiler, once a schema has needed it. */
let compiler: typeof TypeScript | undefined

/**
 * The compiler, loaded the first time a schema is implied, so a lint run that checks no schema
 * never loads it.
 *
 * @returns The `typescript` module this package depends on
 */
function typescript(): typeof TypeScript {
  compiler ??= createRequire(import.meta.url)('typescript') as typeof TypeScript
  return compiler
}

/** A literal's value, boxed so that `null` is told from no value. */
interface BoxedValue {
  /** The value. */
  readonly value: unknown
}

/** An object type's schema, with the positions its members take on the command line. */
interface ObjectConversion {
  /** The schema. */
  readonly schema: JsonSchema
  /** The member taking each position counted from 1. */
  readonly positions: Map<number, string>
}

/** A type whose schema is kept under `definitions` while the conversion runs. */
interface Definition {
  /** The key under `definitions`. */
  readonly name: string
  /** The schema, unset while it is being built. */
  schema?: JsonSchema
}

/** An `@default` waiting for the whole schema, to be checked against its property. */
interface PendingDefault {
  /** The property schema the default belongs to. */
  readonly node: JsonSchema
  /** The value. */
  readonly value: unknown
  /** The property's path, for a problem. */
  readonly label: string
}

/** The state of one conversion. */
interface Conversion {
  /** The checker of the program the options type comes from. */
  readonly checker: TypeScript.TypeChecker
  /** The program, to tell the default library's types apart. */
  readonly program: TypeScript.Program
  /** The named object types met, by type. */
  readonly definitions: Map<TypeScript.Type, Definition>
  /** The defaults read, checked once the schema is whole. */
  readonly defaults: PendingDefault[]
  /** The problems met. */
  readonly problems: string[]
}

/**
 * The program over a project's executor and generator modules, built once per lint run with the
 * compiler options of the project's library configuration.
 *
 * @param projectRoot - The project's root, absolute
 * @param modules - The modules its manifests name, absolute
 * @returns The program, the one built before when the project and its modules are the same
 */
function programOf(projectRoot: string, modules: readonly string[]): TypeScript.Program {
  const ts = typescript()
  const key = stringify([projectRoot, ...modules])
  const known = programs.get(key)
  if (known !== undefined) return known
  const configuration = CONFIGURATIONS.map((name) => join(projectRoot, name)).find(isFile)
  // why: the compiler calls the handler only when a configuration found a moment before can no longer be read, and the options then fall back to strict ones
  /* node:coverage ignore next 1 */
  const host: TypeScript.ParseConfigFileHost = { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => undefined }
  const parsed = configuration === undefined ? undefined : ts.getParsedCommandLineOfConfigFile(configuration, {}, host)
  const options = parsed?.options ?? { strict: true }
  const program = ts.createProgram({ rootNames: modules, options: { ...options, noEmit: true } })
  programs.set(key, program)
  return program
}

/**
 * The type of the options parameter of a module's default export: the first parameter of an
 * executor, the second of a generator.
 *
 * @param program - The program holding the module
 * @param file - The module, absolute
 * @param contribution - Whether the module implements an executor or a generator
 * @returns The options type, or the sentence saying why there is none
 */
function optionsType(program: TypeScript.Program, file: string, contribution: Contribution): TypeScript.Type | string {
  const ts = typescript()
  const checker = program.getTypeChecker()
  const source = program.getSourceFile(file)
  const symbol = source === undefined ? undefined : checker.getSymbolAtLocation(source)
  const exported = symbol === undefined ? undefined : checker.getExportsOfModule(symbol).find((entry) => entry.escapedName === 'default')
  if (exported === undefined) return 'The module has no default export.'
  const target = exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported
  const [signature] = checker.getTypeOfSymbol(target).getCallSignatures()
  const index = contribution === 'executors' ? 0 : 1
  const parameter = signature?.getParameters()[index]
  if (parameter === undefined) return `The module's default export takes no options as its ${index === 0 ? 'first' : 'second'} parameter.`
  return checker.getNonNullableType(checker.getTypeOfSymbol(parameter))
}

/** A line that starts a list item. */
const LIST_ITEM = /^\s*(?:[-*+]|\d+\.)\s/

/** A line that opens or closes a code fence. */
const FENCE = /^\s*```/

/**
 * A comment's text as one line per paragraph, list item or code line: the lines a comment is
 * wrapped at are joined, and each inline link is written as its label.
 *
 * @param parts - The comment as the checker gives it
 * @returns The text, trimmed, empty for a type or member with no comment
 */
function commentText(parts: readonly TypeScript.SymbolDisplayPart[]): string {
  let text = ''
  let label = ''
  for (const part of parts) {
    if (part.kind === 'linkName' || part.kind === 'linkText') label = part.text
    else if (part.kind === 'link') {
      if (part.text === '}') text += label
      label = ''
    } else text += part.text
  }
  let joined = ''
  let fenced = false
  let previous: string | undefined
  for (const line of text.trim().split(/\r?\n/)) {
    const fence = FENCE.test(line)
    const wrapped = previous !== undefined && previous.trim() !== '' && line.trim() !== '' && !fenced && !fence && !LIST_ITEM.test(line)
    joined += previous === undefined ? line : `${wrapped ? ' ' : '\n'}${wrapped ? line.trim() : line}`
    if (fence) fenced = !fenced
    previous = fence ? '' : line
  }
  return joined
}

/**
 * Whether a type is an object type the schema keeps under `definitions`: an interface or type
 * alias the workspace or a package declares, not one of the default library.
 *
 * @param type - An object type
 * @param conversion - The conversion's state
 * @returns The declared name, or undefined for a type written inline
 */
function declaredName(type: TypeScript.Type, conversion: Conversion): string | undefined {
  const ts = typescript()
  const symbol = type.aliasSymbol ?? type.getSymbol()
  const declaration = symbol?.declarations?.[0]
  if (declaration === undefined || !(ts.isInterfaceDeclaration(declaration) || ts.isTypeAliasDeclaration(declaration))) return undefined
  return conversion.program.isSourceFileDefaultLibrary(declaration.getSourceFile()) ? undefined : declaration.name.text
}

/**
 * A key under `definitions` no other type holds.
 *
 * @param name - The type's name
 * @param conversion - The conversion's state
 * @returns The name, numbered when another type took it
 */
function definitionKey(name: string, conversion: Conversion): string {
  const taken = createSet([...conversion.definitions.values()].map((definition) => definition.name))
  let key = name
  for (let count = 2; taken.has(key); count++) key = `${name}${count}`
  return key
}

/**
 * The schema of a union, its literals gathered into one enumeration per JSON type.
 *
 * @param members - The union's members, without `undefined`
 * @param conversion - The conversion's state
 * @param path - Where the union sits among the options, for a problem
 * @returns The schema, or undefined when only functions are left
 */
function unionSchema(members: readonly TypeScript.Type[], conversion: Conversion, path: string): JsonSchema | undefined {
  const ts = typescript()
  const strings: string[] = []
  const numbers: number[] = []
  const booleans: boolean[] = []
  const branches: JsonSchema[] = []
  for (const member of members) {
    if (member.isStringLiteral()) strings.push(member.value)
    else if (member.isNumberLiteral()) numbers.push(member.value)
    else if (member.flags & ts.TypeFlags.BooleanLiteral) booleans.push(member === conversion.checker.getTrueType())
    else {
      const branch = typeSchema(member, conversion, path)
      if (branch !== undefined) branches.push(branch)
    }
  }
  if (strings.length > 0) branches.push({ type: 'string', enum: strings.sort() })
  if (numbers.length > 0) branches.push({ type: 'number', enum: numbers.sort((left, right) => left - right) })
  if (booleans.length === 2) branches.push({ type: 'boolean' })
  else if (booleans.length === 1) branches.push({ type: 'boolean', enum: booleans })
  if (branches.length <= 1) return branches[0]
  const ordered = branches.map((branch) => [stringify(branch), branch] as const).sort(([left], [right]) => (left < right ? -1 : 1))
  return { oneOf: ordered.map(([, branch]) => branch) }
}

/**
 * The schema of an object type: its properties in the order declared, the members it requires
 * and what it takes under other keys.
 *
 * @param type - An object type, or an intersection of them
 * @param conversion - The conversion's state
 * @param path - Where the object sits among the options, empty at the top, for a problem
 * @param positional - Whether a member may carry `@positional`, true only for a generator's options
 * @returns The schema, with the positions its members take
 */
function objectSchema(type: TypeScript.Type, conversion: Conversion, path: string, positional = false): ObjectConversion {
  const ts = typescript()
  const { checker } = conversion
  const properties: Record<string, JsonSchema> = {}
  const required: string[] = []
  const positions = createMap<number, string>()
  for (const member of checker.getPropertiesOfType(type)) {
    const label = path === '' ? member.name : `${path}.${member.name}`
    const value = typeSchema(checker.getTypeOfSymbol(member), conversion, label)
    if (value === undefined) continue
    const description = commentText(member.getDocumentationComment(checker))
    const node: JsonSchema = description === '' ? { ...value } : { description, ...value }
    for (const tag of member.getJsDocTags(checker)) {
      const text = ts.displayPartsToString(tag.text).trim()
      if (tag.name === 'default') {
        const parsed = literalValue(text)
        if (parsed === undefined) conversion.problems.push(`The @default of ${label} is not a literal: ${text}`)
        else conversion.defaults.push({ node, value: parsed.value, label })
      } else if (tag.name === 'positional') {
        if (!positional) conversion.problems.push(`${label} carries @positional, which only a generator's own options take.`)
        else if (!POSITION.test(text)) conversion.problems.push(`The @positional of ${label} is not a position counted from 1: ${text}`)
        else if (positions.has(Number(text)))
          conversion.problems.push(`${label} and ${positions.get(Number(text))} both take position ${text}.`)
        else positions.set(Number(text), member.name)
      }
    }
    properties[member.name] = node
    if (!(member.flags & ts.SymbolFlags.Optional)) required.push(member.name)
  }
  const schema: JsonSchema = { type: 'object' }
  if (keys(properties).length > 0) schema['properties'] = properties
  if (required.length > 0) schema['required'] = required
  const index = checker.getIndexInfosOfType(type).find((info) => info.keyType.flags & ts.TypeFlags.String)
  schema['additionalProperties'] = index === undefined ? false : (typeSchema(index.type, conversion, `${path}[]`) ?? {})
  return { schema, positions }
}

/**
 * The schema of a type.
 *
 * @param type - Any type an option or a member of one is declared with
 * @param conversion - The conversion's state
 * @param path - Where the type sits among the options, for a problem
 * @returns The schema, or undefined for a function or a list of them, which no JSON value holds
 */
function typeSchema(type: TypeScript.Type, conversion: Conversion, path: string): JsonSchema | undefined {
  const ts = typescript()
  const { checker } = conversion
  if (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return {}
  if (type.isUnion())
    return unionSchema(
      type.types.filter((member) => !(member.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Void))),
      conversion,
      path
    )
  if (type.isStringLiteral() || type.isNumberLiteral() || type.flags & ts.TypeFlags.BooleanLiteral)
    return unionSchema([type], conversion, path)
  if (type.flags & ts.TypeFlags.StringLike) return { type: 'string' }
  if (type.flags & ts.TypeFlags.NumberLike) return { type: 'number' }
  if (type.flags & ts.TypeFlags.Null) return { type: 'null' }
  if (checker.isArrayType(type) || checker.isTupleType(type)) {
    const elements = checker.getTypeArguments(type as TypeScript.TypeReference)
    const items =
      elements.length === 1
        ? typeSchema(elements[0] as TypeScript.Type, conversion, `${path}[]`)
        : unionSchema(elements, conversion, `${path}[]`)
    return items === undefined ? undefined : { type: 'array', items }
  }
  if (!(type.flags & ts.TypeFlags.Object) && !type.isIntersection()) return {}
  if (type.getCallSignatures().length > 0 && checker.getPropertiesOfType(type).length === 0) return undefined
  const name = declaredName(type, conversion)
  if (name === undefined) return objectSchema(type, conversion, path).schema
  const known = conversion.definitions.get(type)
  if (known !== undefined) return { $ref: `#/definitions/${known.name}` }
  const definition: Definition = { name: definitionKey(name, conversion) }
  conversion.definitions.set(type, definition)
  const symbol = (type.aliasSymbol ?? type.getSymbol()) as TypeScript.Symbol
  const description = commentText(symbol.getDocumentationComment(checker))
  const { schema } = objectSchema(type, conversion, name)
  definition.schema = description === '' ? schema : { description, ...schema }
  return { $ref: `#/definitions/${definition.name}` }
}

/** No value: what {@link literal} answers for an expression that is not a literal. */
const NOT_LITERAL: unique symbol = Symbol('not a literal')

/**
 * The value an expression writes literally: a string, a number, `true`, `false`, `null`, or an
 * array or object of them.
 *
 * @param node - The expression
 * @returns The value, or {@link NOT_LITERAL} when the expression computes anything
 */
function literal(node: TypeScript.Expression): unknown {
  const ts = typescript()
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text
  if (ts.isNumericLiteral(node)) return Number(node.text)
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(node.operand))
    return -Number(node.operand.text)
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false
  if (node.kind === ts.SyntaxKind.NullKeyword) return null
  if (ts.isArrayLiteralExpression(node)) {
    const items = node.elements.map((element) => literal(element))
    return items.includes(NOT_LITERAL) ? NOT_LITERAL : items
  }
  if (!ts.isObjectLiteralExpression(node)) return NOT_LITERAL
  const record: Record<string, unknown> = {}
  for (const property of node.properties) {
    if (
      !ts.isPropertyAssignment(property) ||
      !(ts.isIdentifier(property.name) || ts.isStringLiteral(property.name) || ts.isNumericLiteral(property.name))
    )
      return NOT_LITERAL
    const value = literal(property.initializer)
    if (value === NOT_LITERAL) return NOT_LITERAL
    record[property.name.text] = value
  }
  return record
}

/**
 * A tag's text read as a literal, written as JSON or as a TypeScript literal such as
 * `'hybrid'` or `['cjs', 'esm']`.
 *
 * @param text - The tag's text, trimmed
 * @returns The value, boxed so `null` is told from failure; undefined when the text is no literal
 */
function literalValue(text: string): BoxedValue | undefined {
  const ts = typescript()
  const source = ts.createSourceFile('default.ts', `(${text})`, ts.ScriptTarget.Latest)
  if (source.statements.length !== 1) return undefined
  // why: a statement that opens with a parenthesis is always an expression statement
  const { expression } = source.statements[0] as TypeScript.ExpressionStatement
  if (!ts.isParenthesizedExpression(expression) || expression.end !== text.length + 2) return undefined
  const value = literal(expression.expression)
  return value === NOT_LITERAL ? undefined : { value }
}

/**
 * The JSON type of a value.
 *
 * @param value - A JSON value
 * @returns `null`, `array`, `object`, `string`, `number` or `boolean`
 */
function jsonType(value: unknown): string {
  if (value === null) return 'null'
  return isArray(value) ? 'array' : typeof value
}

/**
 * Whether a value fits a schema, as far as the generated keywords go.
 *
 * @param value - A default's value
 * @param schema - The property schema it belongs to, or a part of it
 * @param definitions - The definitions a `$ref` points into
 * @returns Whether it fits
 */
function fits(value: unknown, schema: JsonSchema, definitions: Readonly<Record<string, JsonSchema>>): boolean {
  if (typeof schema['$ref'] === 'string')
    return fits(value, definitions[schema['$ref'].slice('#/definitions/'.length)] as JsonSchema, definitions)
  if (isArray(schema['oneOf'])) return (schema['oneOf'] as JsonSchema[]).some((branch) => fits(value, branch, definitions))
  if (isArray(schema['enum']) && !schema['enum'].includes(value)) return false
  const type = schema['type']
  if (type === undefined) return true
  if (type !== jsonType(value)) return false
  if (type === 'array') return (value as unknown[]).every((item) => fits(item, schema['items'] as JsonSchema, definitions))
  if (type !== 'object') return true
  const record = value as Record<string, unknown>
  const properties = (schema['properties'] ?? {}) as Record<string, JsonSchema>
  const extra = schema['additionalProperties'] as JsonSchema | false
  if (((schema['required'] ?? []) as string[]).some((name) => !(name in record))) return false
  return entries(record).every(([name, entry]) => {
    const property = properties[name] ?? extra
    return property !== false && fits(entry, property, definitions)
  })
}

/**
 * Every `$ref` under a schema, counted by the definition it names.
 *
 * @param node - A part of the schema
 * @param counts - The counts so far
 */
function countReferences(node: unknown, counts: Map<string, number>): void {
  if (isArray(node)) {
    for (const item of node) countReferences(item, counts)
    return
  }
  if (node === null || typeof node !== 'object') return
  for (const [key, value] of entries(node)) {
    if (key === '$ref' && typeof value === 'string') counts.set(value, (counts.get(value) ?? 0) + 1)
    else countReferences(value, counts)
  }
}

/**
 * A schema with each definition used once written in place of its `$ref`, the keywords beside
 * the `$ref`, such as the property's description, written over the definition's.
 *
 * @param node - A part of the schema
 * @param inline - The definitions written in place, by `$ref`
 * @returns The part with them written in
 */
function inlined(node: unknown, inline: ReadonlyMap<string, JsonSchema>): unknown {
  if (isArray(node)) return node.map((item) => inlined(item, inline))
  if (node === null || typeof node !== 'object') return node
  const record = node as JsonSchema
  const reference = record['$ref']
  const body = typeof reference === 'string' ? inline.get(reference) : undefined
  if (body !== undefined) {
    const beside = fromEntries(entries(record).filter(([key]) => key !== '$ref'))
    return inlined({ ...body, ...beside }, inline)
  }
  return fromEntries(entries(record).map(([key, value]) => [key, inlined(value, inline)]))
}

/**
 * The schema a module's options imply.
 *
 * @param projectRoot - The root of the project implementing the module, absolute
 * @param modules - Every module the project's manifests name, absolute, compiled together
 * @param file - The module, absolute
 * @param contribution - Whether it implements an executor or a generator
 * @param description - The description its manifest entry gives, written at the schema's top
 * @returns The schema and the problems met
 *
 * @example The schema of an executor's options
 * ```typescript
 * impliedSchema('/repo/tools/tooling', modules, '/repo/tools/tooling/src/executors/lint/index.ts', 'executors', 'Lint a project.')
 * // => { schema: { $schema: 'http://json-schema.org/schema', description: 'Lint a project.', type: 'object', properties: { fix: { description: 'Write the fixes.', type: 'boolean', default: false } }, additionalProperties: false }, problems: [] }
 * ```
 */
export function impliedSchema(
  projectRoot: string,
  modules: readonly string[],
  file: string,
  contribution: Contribution,
  description: string | undefined
): ImpliedSchema {
  const program = programOf(projectRoot, modules)
  const options = optionsType(program, file, contribution)
  if (typeof options === 'string') return { problems: [options] }
  const conversion: Conversion = { checker: program.getTypeChecker(), program, definitions: createMap(), defaults: [], problems: [] }
  const { schema: object, positions } = objectSchema(options, conversion, '', contribution === 'generators')
  const definitions: Record<string, JsonSchema> = {}
  for (const definition of [...conversion.definitions.values()].sort((left, right) => (left.name < right.name ? -1 : 1)))
    definitions[definition.name] = definition.schema as JsonSchema
  for (const pending of conversion.defaults) {
    if (fits(pending.value, pending.node, definitions)) pending.node['default'] = pending.value
    else conversion.problems.push(`The @default of ${pending.label} does not fit its type: ${stringify(pending.value)}`)
  }
  const properties = object['properties'] as Record<string, JsonSchema>
  const ordered = [...positions.keys()].sort((left, right) => left - right)
  ordered.forEach((position, index) => {
    if (position !== index + 1)
      conversion.problems.push(`Position ${index + 1} is taken by no option, so position ${position} cannot be reached.`)
    const property = properties[positions.get(position) as string] as JsonSchema
    property['$default'] = { $source: 'argv', index: position - 1 }
  })
  const counts = createMap<string, number>()
  countReferences([object, definitions], counts)
  const inline = createMap(
    keys(definitions).flatMap((name) =>
      counts.get(`#/definitions/${name}`) === 1 ? [[`#/definitions/${name}`, definitions[name] as JsonSchema] as const] : []
    )
  )
  const kept = fromEntries(entries(definitions).filter(([name]) => !inline.has(`#/definitions/${name}`)))
  const schema: JsonSchema = { $schema: DIALECT }
  if (description !== undefined) schema['description'] = description
  schema['type'] = 'object'
  schema['properties'] = inlined(properties, inline)
  if (object['required'] !== undefined) schema['required'] = object['required']
  schema['additionalProperties'] = object['additionalProperties']
  if (keys(kept).length > 0) schema['definitions'] = inlined(kept, inline)
  return { schema, problems: conversion.problems }
}
