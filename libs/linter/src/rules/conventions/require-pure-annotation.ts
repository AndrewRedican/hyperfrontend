/**
 * A value a module builds with a call as it loads carries the pure annotation, so a bundler that
 * cannot prove the call free of effects still drops it where the value is unused.
 *
 * @module rules/conventions/require-pure-annotation
 */

import type { Node } from '../../code/model'
import type { RuleContext, RuleFile } from '../../engine/rule'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { defineRule } from '../../engine/rule'
import { scopeAnalysisOf } from '../../scope/analysis'
import { isGlobalReference } from '../javascript/shared/constant'
import { commentKind } from './shared/comments'

/** The annotation as a fix writes it, the space that follows it included. */
const ANNOTATION = '/*#__PURE__*/ '

/** The text of a block comment that marks the call after it as free of effects. */
const MARKS = /*#__PURE__*/ createSet(['#__PURE__', '@__PURE__'])

/** The top-level statements whose expressions are the values of module-level bindings. */
const DECLARING = /*#__PURE__*/ createSet(['VariableDeclaration', 'ClassDeclaration', 'ExportDefaultDeclaration'])

/** The nodes whose inside runs later than the module's load, or whose effect an annotation cannot remove. */
const DEFERRED = /*#__PURE__*/ createSet([
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunctionExpression',
  'StaticBlock',
  'Decorator',
  'AwaitExpression',
])

/** The expressions that call. */
const CALLS = /*#__PURE__*/ createSet(['CallExpression', 'NewExpression'])

/** The class members that hold a value: evaluated with the class where static, with each instance otherwise. */
const FIELDS = /*#__PURE__*/ createSet(['PropertyDefinition', 'AccessorProperty'])

/** What a spread argument copies from where a bundler keeps the call it is given to, marked or not. */
const SPREAD_KEPT = /*#__PURE__*/ createSet(['CallExpression', 'NewExpression', 'MemberExpression'])

/** The targets of a destructuring declaration. */
const PATTERNS = /*#__PURE__*/ createSet(['ArrayPattern', 'ObjectPattern'])

/** The expressions that stand for the expression inside them. */
const WRAPPERS = /*#__PURE__*/ createSet(['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'ChainExpression'])

/** The top-level statements that run as the module loads, where a declaration only names something. */
const RUNNING = /*#__PURE__*/ createSet([
  'ExpressionStatement',
  'IfStatement',
  'SwitchStatement',
  'TryStatement',
  'ThrowStatement',
  'BlockStatement',
  'LabeledStatement',
  'ForStatement',
  'ForInStatement',
  'ForOfStatement',
  'WhileStatement',
  'DoWhileStatement',
])

/** The collections a bundler knows to build without effects from nothing or from literals. */
const COLLECTIONS = /*#__PURE__*/ createSet(['Set', 'Map'])

/** The collections a bundler knows to build without effects from nothing only: a literal is no key a weak collection holds. */
const WEAK_COLLECTIONS = /*#__PURE__*/ createSet(['WeakSet', 'WeakMap'])

/**
 * The offsets a pure annotation applies at: after each annotation, the first character that is not whitespace, an opening
 * parenthesis or part of another comment, and each opening parenthesis passed on the way.
 *
 * @param file - The file linted
 * @returns Where a call must start for an annotation to cover it
 *
 * @example Find where the annotations of a file apply
 * ```ts
 * // file.text: 'const names = /*#__PURE__*\/ list()'
 * annotatedOffsets(file).has(28) // => true
 * ```
 */
function annotatedOffsets(file: RuleFile): Set<number> {
  const ends = createMap(file.comments.map((comment): [number, number] => [comment.start, comment.end]))
  const offsets = createSet<number>()
  for (const comment of file.comments) {
    if (commentKind(file, comment) !== 'block' || !MARKS.has(comment.text.trim())) continue
    let offset = comment.end
    for (;;) {
      const character = file.text[offset]
      if (character === undefined) break
      // why: a call may start at the parenthesis, as `(make() as Maker).with(1)` does, or behind it, as `(make())` does
      if (character === '(') offsets.add(offset)
      if (character.trim() === '' || character === '(') offset += 1
      else if (ends.has(offset)) offset = ends.get(offset) as number
      else break
    }
    offsets.add(offset)
  }
  return offsets
}

/**
 * Whether an expression is evaluated as its module loads, as part of the value of a module-level binding: under a top-level
 * declaration or default export, and outside every function, instance field, static block, decorator and awaited expression.
 *
 * @param parents - The nodes the expression sits in, the program first
 * @returns Whether it is
 *
 * @example Tell a module-level value from a function's body
 * ```ts
 * // 'const names = list()': the call sits in [Program, VariableDeclaration, VariableDeclarator]
 * loadsWithModule(parents) // => true
 * // 'function names() { return list() }': the call sits in a FunctionDeclaration
 * loadsWithModule(parents) // => false
 * ```
 */
function loadsWithModule(parents: readonly Node[]): boolean {
  const top = parents[1] as Node
  const holder = top.kind === 'ExportNamedDeclaration' ? (parents[2] as Node) : top
  if (!DECLARING.has(holder.kind)) return false
  return !parents.some((parent) => DEFERRED.has(parent.kind) || (FIELDS.has(parent.kind) && parent.static !== true))
}

/**
 * Whether a call sits in what an outer call calls, as `make()` does in `make().with(1)` and in `(make() as Maker).with(1)`. A bundler
 * that drops an annotated call drops everything it calls with it, so the outer call answers for the inner one.
 *
 * @param node - The call
 * @param parents - The nodes the call sits in, the program first
 * @returns Whether an outer call covers it
 *
 * @example Tell the head of a chain from an argument
 * ```ts
 * // 'const names = make().with(list())'
 * inCallee(make, parents) // => true: 'make()' is part of what the outer call calls
 * inCallee(list, parents) // => false: 'list()' is an argument, evaluated whether or not the outer call is dropped
 * ```
 */
function inCallee(node: Node, parents: readonly Node[]): boolean {
  return parents.some((parent, index) => CALLS.has(parent.kind) && parent.callee === (parents[index + 1] ?? node))
}

/**
 * Whether an expression is a literal, or an array of them.
 *
 * @param node - The expression
 * @returns Whether evaluating it can do nothing
 *
 * @example Tell literal entries from a name
 * ```ts
 * // "[['first', 1]]" is an array of arrays of literals
 * isPlain(entries) // => true
 * // 'names' is an identifier, whose iteration may run code
 * isPlain(names) // => false
 * ```
 */
function isPlain(node: Node | null): boolean {
  if (node?.kind === 'ArrayExpression') return (node.elements as readonly (Node | null)[]).every(isPlain)
  return node?.kind === 'Literal'
}

/**
 * Whether a call is one every bundler drops unannotated: a `Set` or `Map` built from nothing or from an array of literals, a
 * `WeakSet` or `WeakMap` built from nothing, and `Symbol` or `Symbol.for` called with literals. The name must be the language's
 * own: a bundler knows nothing of a class or an import that happens to be called `Set`.
 *
 * @param context - The rule's context
 * @param node - The call
 * @returns Whether it is
 *
 * @example Tell a collection of literals from one copied from a name
 * ```ts
 * // "new Set(['first', 'second'])"
 * isKnownPure(context, node) // => true
 * // 'new Set(names)': iterating `names` may run code
 * isKnownPure(context, node) // => false
 * // "import { Set } from './sets'" then 'new Set()': the import's constructor may do anything
 * isKnownPure(context, node) // => false
 * ```
 */
function isKnownPure(context: RuleContext<undefined, Node>, node: Node): boolean {
  const callee = node.callee as Node
  const given = node.arguments as readonly Node[]
  const owner = callee.kind === 'MemberExpression' ? (callee.object as Node) : callee
  if (owner.kind !== 'Identifier') return false
  const name = owner.name as string
  let known: boolean
  if (node.kind === 'NewExpression') {
    const filled = given.length === 1 && (given[0] as Node).kind === 'ArrayExpression' && isPlain(given[0] as Node)
    known = callee === owner && (given.length === 0 ? COLLECTIONS.has(name) || WEAK_COLLECTIONS.has(name) : filled && COLLECTIONS.has(name))
  } else {
    const called = callee === owner || (callee.computed !== true && (callee.property as Node).name === 'for')
    known = name === 'Symbol' && called && given.every(isPlain)
  }
  return known && isGlobalReference(scopeAnalysisOf(context), owner)
}

/**
 * The expression a type assertion, a non-null assertion or an optional chain stands for.
 *
 * @param node - The expression
 * @returns The expression inside every wrapper
 *
 * @example Look through a cast
 * ```ts
 * // 'list() as Names'
 * unwrapped(node).kind // => 'CallExpression'
 * ```
 */
function unwrapped(node: Node): Node {
  let inner = node
  while (WRAPPERS.has(inner.kind)) inner = inner.expression as Node
  return inner
}

/**
 * Whether an annotation would change nothing where a call stands, because esbuild and webpack keep the expression around it
 * whatever the call is marked: a spread, a template literal, a destructuring declaration, a property read from the call's
 * result, and a call given a spread of another call's result or of a property.
 *
 * @param node - The call
 * @param parents - The nodes the call sits in, the program first
 * @returns Whether the call is kept either way
 *
 * @example Tell a spread from an element
 * ```ts
 * // 'const names = [...list()]'
 * isKeptEitherWay(list, parents) // => true
 * // 'const names = [list()]'
 * isKeptEitherWay(list, parents) // => false
 * // 'const names = make(...list())'
 * isKeptEitherWay(make, parents) // => true
 * ```
 */
function isKeptEitherWay(node: Node, parents: readonly Node[]): boolean {
  let index = parents.length - 1
  let inner = node
  while (WRAPPERS.has((parents[index] as Node).kind)) {
    inner = parents[index] as Node
    index -= 1
  }
  const outer = parents[index] as Node
  if (outer.kind === 'MemberExpression' && outer.object === inner) return true
  const spreads = (node.arguments as readonly Node[]).filter((given) => given.kind === 'SpreadElement')
  if (spreads.some((spread) => SPREAD_KEPT.has(unwrapped(spread.argument as Node).kind))) return true
  return parents.some(
    (parent) =>
      parent.kind === 'TemplateLiteral' ||
      parent.kind === 'SpreadElement' ||
      (parent.kind === 'VariableDeclarator' && PATTERNS.has((parent.id as Node).kind))
  )
}

/**
 * Whether a name is read by a statement that runs as the module loads, such as `if (root !== null) mount(root)`: a value such a
 * statement reads is used wherever the module is, so no bundler would drop the call that builds it.
 *
 * @param identifier - A reference to the name
 * @returns Whether the reference sits in a top-level statement that runs, outside every function
 *
 * @example Tell a read at load from a read in a function
 * ```ts
 * // 'const root = find()\nif (root !== null) mount(root)'
 * isReadAtLoad(root) // => true
 * // 'const root = find()\nexport function mount() { return root }'
 * isReadAtLoad(root) // => false
 * ```
 */
function isReadAtLoad(identifier: Node): boolean {
  let node = identifier
  while ((node.parent as Node).kind !== 'Program') {
    if (DEFERRED.has(node.kind)) return false
    node = node.parent as Node
  }
  return RUNNING.has(node.kind)
}

/**
 * Whether the name a call's value is declared under is read by a statement that runs as the module loads.
 *
 * @param context - The rule's context
 * @param parents - The nodes the call sits in, the program first
 * @returns Whether the value is used wherever the module is
 *
 * @example A value a top-level statement reads
 * ```ts
 * // 'const root = find()\nif (root !== null) mount(root)': the call sits in the declarator of `root`
 * feedsLoad(context, parents) // => true
 * ```
 */
function feedsLoad(context: RuleContext<undefined, Node>, parents: readonly Node[]): boolean {
  const declarator = parents.find((parent) => parent.kind === 'VariableDeclarator')
  if (declarator === undefined) return false
  return scopeAnalysisOf(context)
    .declaredVariables(declarator)
    .some((variable) => variable.references.some((reference) => reference.isRead() && isReadAtLoad(reference.identifier)))
}

export default defineRule<undefined, Node>({
  id: 'require-pure-annotation',
  language: 'code',
  fixable: true,
  create(context) {
    let annotated: Set<number> | undefined
    const check = (node: Node, parents: readonly Node[]): void => {
      if (!loadsWithModule(parents) || inCallee(node, parents)) return
      const callee = node.callee as Node
      if (node.kind === 'CallExpression' && callee.kind === 'Identifier' && callee.name === 'require') return
      if (isKnownPure(context, node) || isKeptEitherWay(node, parents)) return
      annotated ??= annotatedOffsets(context.file)
      if (annotated.has(node.start) || feedsLoad(context, parents)) return
      context.report({
        start: node.start,
        end: callee.end,
        message: `A call evaluated as the module loads is kept by a bundler where its value is unused. Mark it '/*#__PURE__*/', or disable the rule here with the reason if the call is made for an effect.`,
        fix: { start: node.start, end: node.start, text: ANNOTATION },
      })
    }
    return { CallExpression: check, NewExpression: check }
  },
})
