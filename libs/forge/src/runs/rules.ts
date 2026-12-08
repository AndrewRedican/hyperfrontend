/* lint-disable workspace/lib-require-jsdoc-example */
import type { WireCheckContext } from './check'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { isInteger, POSITIVE_INFINITY } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { entries, hasOwn, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { RUN_BOUNDS } from './bounds'

/** Checks one value of a document: answers `null` for one that holds, or the path of the member that fails, empty for the value itself. */
export type Rule = (value: unknown, context: WireCheckContext) => string | null

// note: The answer of a rule whose own value fails: a path of no steps.
const HERE = ''

// note: The characters an address of a page and an id may be written in: visible ASCII, no space.
const VISIBLE = /^[!-~]*$/

/**
 * Tells whether a value is an object a document nests: not null, not a list.
 *
 * @param value - Any value of a parsed document.
 * @returns `true` for an object with members.
 */
export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !isArray(value)
}

/**
 * Tells whether a text has no control character: none below U+0020, and none from U+007F to U+009F.
 *
 * @param value - A text member of a document.
 * @returns `true` for a text every reader can show as it is.
 */
function isPlain(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index)
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) {
      return false
    }
  }
  return true
}

/**
 * Joins a member's name with the path of what failed below it.
 *
 * @param name - The member, or a list's step such as `[3]`.
 * @param below - The path below it, empty for the member itself.
 * @returns The path from where the member stands.
 */
function join(name: string, below: string): string {
  if (below === HERE) {
    return name
  }
  return below.startsWith('[') ? `${name}${below}` : `${name}.${below}`
}

/**
 * Turns a test of a value into a rule's answer.
 *
 * @param holds - Whether the value holds.
 * @returns `null` for a value that holds, else the empty path.
 */
function answer(holds: boolean): string | null {
  return holds ? null : HERE
}

/**
 * Builds the rule of a text without control characters.
 *
 * @param max - The most characters it may have.
 * @param min - The fewest it may have.
 * @returns The rule.
 */
export function text(max: number, min = 0): Rule {
  return (value) => answer(typeof value === 'string' && value.length >= min && value.length <= max && isPlain(value))
}

/**
 * Builds the rule of a text of one shape.
 *
 * @param shape - The pattern the whole text matches.
 * @param max - The most characters it may have, where the pattern does not say.
 * @returns The rule.
 */
export function matching(shape: RegExp, max = POSITIVE_INFINITY): Rule {
  return (value) => answer(typeof value === 'string' && value.length <= max && shape.test(value))
}

/**
 * Builds the rule of a value that is one of a few.
 *
 * @param values - Every value that holds.
 * @returns The rule.
 */
export function oneOf(values: readonly unknown[]): Rule {
  return (value) => answer(values.includes(value))
}

/**
 * Builds the rule of an integer between two bounds, both included.
 *
 * @param min - The least it may be.
 * @param max - The most it may be.
 * @returns The rule.
 */
export function integer(min: number, max: number): Rule {
  return (value) => answer(isInteger(value) && (value as number) >= min && (value as number) <= max)
}

/**
 * Checks a member that is true or false.
 *
 * @param value - The member.
 * @returns The rule's answer.
 */
export function flag(value: unknown): string | null {
  return answer(typeof value === 'boolean')
}

/**
 * Checks a member that only has to be there, whatever it holds.
 *
 * @param value - The member.
 * @returns The rule's answer.
 */
export function present(value: unknown): string | null {
  return answer(value !== undefined)
}

/**
 * Builds the rule of a member that may be null.
 *
 * @param rule - What the member is held to when it is not null.
 * @returns The rule.
 */
export function nullable(rule: Rule): Rule {
  return (value, context) => (value === null ? null : rule(value, context))
}

/**
 * Builds the rule of a member that may be left out.
 *
 * @param rule - What the member is held to when it is there.
 * @returns The rule.
 */
export function optional(rule: Rule): Rule {
  return (value, context) => (value === undefined ? null : rule(value, context))
}

/**
 * Builds the rule of a list.
 *
 * @param rule - What every item is held to.
 * @param max - The most items it may have.
 * @param min - The fewest it may have.
 * @returns The rule, which names the first item that fails by its place.
 */
export function list(rule: Rule, max: number, min = 0): Rule {
  return (value, context) => {
    if (!isArray(value) || value.length < min || value.length > max) {
      return HERE
    }
    for (let index = 0; index < value.length; index++) {
      const below = rule(value[index], context)
      if (below !== null) {
        return join(`[${index}]`, below)
      }
    }
    return null
  }
}

/**
 * Builds the rule of an object with named members. A member the rule does not name is left alone.
 *
 * @param members - What each member is held to, by its name.
 * @returns The rule, which names the first member that fails.
 */
export function shape(members: Readonly<Record<string, Rule>>): Rule {
  return (value, context) => {
    if (!isRecord(value)) {
      return HERE
    }
    for (const [name, rule] of entries(members)) {
      const below = rule(value[name], context)
      if (below !== null) {
        return join(name, below)
      }
    }
    return null
  }
}

/**
 * Builds the rule of an object that is one of a few shapes, told apart by one member.
 *
 * @param tag - The member that says which shape it is.
 * @param shapes - The rule of each shape, by the value of that member.
 * @returns The rule, which names the telling member when its value is none of them.
 */
export function variants(tag: string, shapes: Readonly<Record<string, Rule>>): Rule {
  return (value, context) => {
    if (!isRecord(value)) {
      return HERE
    }
    const told = value[tag]
    return typeof told === 'string' && hasOwn(shapes, told) ? shapes[told](value, context) : tag
  }
}

/**
 * Builds the rule of an object used as a table: any member names, each held to one rule, and its value to another.
 *
 * @param name - What every member's name is held to.
 * @param rule - What every member's value is held to.
 * @param max - The most members it may have.
 * @returns The rule, which names the first member that fails.
 */
export function table(name: Rule, rule: Rule, max: number): Rule {
  return (value, context) => {
    if (!isRecord(value) || keys(value).length > max) {
      return HERE
    }
    for (const key of keys(value)) {
      const below = name(key, context) ?? rule(value[key], context)
      if (below !== null) {
        return join(key, below)
      }
    }
    return null
  }
}

/**
 * Builds a rule from two, the second asked only of a value the first holds.
 *
 * @param first - The rule of the value's shape.
 * @param second - A rule that reads the value as that shape.
 * @returns The rule.
 */
export function both(first: Rule, second: Rule): Rule {
  return (value, context) => first(value, context) ?? second(value, context)
}

/**
 * Tells whether a time is inside the window a checker that has a clock holds it to.
 *
 * @param value - The time, in milliseconds since the epoch.
 * @param now - The checker's clock, or `undefined` for a checker without one, which holds a time to no window.
 * @param from - What the window is measured back from, the clock when left out.
 * @param behind - How far before that the time may be.
 * @returns `true` for a time inside the window.
 */
function isInWindow(value: number, now: number | undefined, from: number | undefined, behind: number): boolean {
  return now === undefined || (value <= now + RUN_BOUNDS.aheadMs && value >= (from ?? now) - behind)
}

/**
 * Checks a time of a report: an integer, not far ahead of the clock and not long before the attempt.
 *
 * @param value - The member.
 * @param context - What the checker knows.
 * @returns The rule's answer.
 */
export function time(value: unknown, context: WireCheckContext): string | null {
  return answer(isInteger(value) && isInWindow(value as number, context.now, context.attemptReceivedAt, RUN_BOUNDS.behindMs))
}

/**
 * Checks when an inherited task really ended: an integer, not far ahead of the clock and not longer before the run than a proof stands.
 *
 * @param value - The member.
 * @param context - What the checker knows.
 * @returns The rule's answer.
 */
export function originTime(value: unknown, context: WireCheckContext): string | null {
  return answer(isInteger(value) && isInWindow(value as number, context.now, context.runReceivedAt, RUN_BOUNDS.originBehindMs))
}

/**
 * Checks the address of a run's page: visible ASCII, at most 255 characters, and below the prefix the repository's run pages have.
 *
 * @param value - The member.
 * @param context - What the checker knows; without a prefix the address only has to be over `https`.
 * @returns The rule's answer.
 */
export function pageAddress(value: unknown, context: WireCheckContext): string | null {
  return answer(
    typeof value === 'string' && value.length <= 255 && VISIBLE.test(value) && value.startsWith(context.runPagePrefix ?? 'https://')
  )
}
