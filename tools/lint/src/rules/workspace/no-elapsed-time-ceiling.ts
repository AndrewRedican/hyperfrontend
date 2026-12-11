/**
 * A spec does not put a ceiling of its own, written as a number, on real elapsed time: how long
 * something took is a fact about the machine, and a loaded CI runner is late by more than any
 * margin that looked safe on an idle one. A difference with a real clock read on either side
 * (`Date.now()`, `performance.now()`, `dateNow()`, or a variable one of them initialised) is
 * reported when `toBeLessThan` or `toBeLessThanOrEqual` compares it against a number literal, and
 * when `<`, `<=`, `>` or `>=` does so inside the argument of `expect`. A ceiling that is a name,
 * such as the deadline the code under test was given, is left alone, as is every floor and a
 * file that installs a fake clock.
 *
 * @module rules/workspace/no-elapsed-time-ceiling
 */

import type { Node } from '@hyperfrontend/linter'
import type { Reference, ScopeAnalysis } from '@hyperfrontend/linter/helpers'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { defineRule } from '@hyperfrontend/linter'
import { referenceOf, scopeAnalysisOf } from '@hyperfrontend/linter/helpers'

/** The objects whose `now` reads a real clock. */
const CLOCKS = createSet(['Date', 'performance'])

/** The matchers that put a ceiling on a value. */
const CEILING_MATCHERS = createSet(['toBeLessThan', 'toBeLessThanOrEqual'])

/** The operators that put a ceiling on their left side. */
const CEILING_OF_LEFT = createSet(['<', '<='])

/** The operators that put a ceiling on their right side. */
const CEILING_OF_RIGHT = createSet(['>', '>='])

/** What the rule says of every ceiling it reports. */
const MESSAGE =
  'A ceiling on real elapsed time written as a number fails on a loaded machine: compare against the deadline the code under test was given, by name, or assert the outcome and leave a hang to the time limit.'

/**
 * Whether an expression reads a real clock.
 *
 * @param node - The expression
 * @returns True for `Date.now()`, `performance.now()` and `dateNow()`
 */
function isClockRead(node: Node): boolean {
  if (node.kind !== 'CallExpression') return false
  const callee = node.callee as Node
  if (callee.kind === 'Identifier') return callee.name === 'dateNow'
  if (callee.kind !== 'MemberExpression' || callee.computed === true) return false
  const object = callee.object as Node
  return object.kind === 'Identifier' && CLOCKS.has(object.name as string) && (callee.property as Node).name === 'now'
}

/**
 * The expressions a variable is given: its initialisers and what later assignments write.
 *
 * @param analysis - The file's scope analysis
 * @param identifier - The identifier read
 * @returns The expressions, none when nothing in the file declares the name
 */
function valuesOf(analysis: ScopeAnalysis, identifier: Node): readonly Node[] {
  // why: an identifier read as an expression always makes a reference, so only its resolution can be missing.
  const variable = (referenceOf(analysis, identifier) as Reference).resolved
  if (variable === null) return []
  const values = [
    ...variable.defs.map((def) => (def.kind === 'Variable' ? ((def.node.init as Node | null | undefined) ?? null) : null)),
    ...variable.references.map((reference) => reference.writeExpr),
  ]
  return values.filter((value): value is Node => value !== null)
}

/**
 * Whether an expression is a reading of a real clock: a read itself, or a variable given one.
 *
 * @param analysis - The file's scope analysis
 * @param node - The expression
 * @returns Whether it holds a clock reading
 */
function isClockValue(analysis: ScopeAnalysis, node: Node): boolean {
  if (isClockRead(node)) return true
  return node.kind === 'Identifier' && valuesOf(analysis, node).some(isClockRead)
}

/**
 * Whether an expression subtracts with a clock reading on either side.
 *
 * @param analysis - The file's scope analysis
 * @param node - The expression
 * @returns Whether it is a difference of real time
 */
function isDifference(analysis: ScopeAnalysis, node: Node): boolean {
  if (node.kind !== 'BinaryExpression' || node.operator !== '-') return false
  return isClockValue(analysis, node.left as Node) || isClockValue(analysis, node.right as Node)
}

/**
 * Whether an expression is real elapsed time: a difference itself, or a variable given one.
 *
 * @param analysis - The file's scope analysis
 * @param node - The expression
 * @returns Whether it measures real time
 */
function isElapsed(analysis: ScopeAnalysis, node: Node): boolean {
  if (isDifference(analysis, node)) return true
  return node.kind === 'Identifier' && valuesOf(analysis, node).some((value) => isDifference(analysis, value))
}

/**
 * Whether an expression is a number written in place.
 *
 * @param node - The expression, absent when a matcher was given no argument
 * @returns Whether it is a number literal
 */
function isNumber(node: Node | undefined): boolean {
  return node?.kind === 'Literal' && typeof node.value === 'number'
}

/**
 * Whether a call is `expect(…)`.
 *
 * @param node - A call expression
 * @returns Whether its callee is the bare name `expect`
 */
function isExpect(node: Node): boolean {
  const callee = node.callee as Node
  return callee.kind === 'Identifier' && callee.name === 'expect'
}

/**
 * What a matcher's receiver asserts on: the argument of the `expect` its chain starts from.
 *
 * @param receiver - The object the matcher is read off
 * @returns The argument, or undefined for a negated chain and for one that does not start at `expect`
 */
function subjectOf(receiver: Node): Node | undefined {
  let current = receiver
  while (current.kind === 'MemberExpression') {
    if (current.computed === true || (current.property as Node).name === 'not') return undefined
    current = current.object as Node
  }
  return current.kind === 'CallExpression' && isExpect(current) ? (current.arguments as readonly Node[])[0] : undefined
}

export default defineRule<undefined, Node>({
  id: 'workspace/no-elapsed-time-ceiling',
  language: 'code',
  fixable: false,
  create(context) {
    const analysis = scopeAnalysisOf(context)
    const ceilings: Node[] = []
    let fakeClock = false
    let insideExpect = 0
    return {
      CallExpression(node) {
        if (isExpect(node)) insideExpect += 1
        const callee = node.callee as Node
        if (callee.kind !== 'MemberExpression' || callee.computed === true) return
        const name = (callee.property as Node).name as string
        if (name === 'useFakeTimers') fakeClock = true
        if (!CEILING_MATCHERS.has(name) || !isNumber((node.arguments as readonly Node[])[0])) return
        const subject = subjectOf(callee.object as Node)
        if (subject !== undefined && isElapsed(analysis, subject)) ceilings.push(node)
      },
      'CallExpression:exit'(node) {
        if (isExpect(node)) insideExpect -= 1
      },
      BinaryExpression(node) {
        if (insideExpect === 0) return
        const operator = node.operator as string
        const left = node.left as Node
        const right = node.right as Node
        if (CEILING_OF_LEFT.has(operator) && isNumber(right) && isElapsed(analysis, left)) ceilings.push(node)
        if (CEILING_OF_RIGHT.has(operator) && isNumber(left) && isElapsed(analysis, right)) ceilings.push(node)
      },
      'Program:exit'() {
        if (fakeClock) return
        for (const ceiling of ceilings) context.report({ start: ceiling.start, end: ceiling.end, message: MESSAGE })
      },
    }
  },
})
