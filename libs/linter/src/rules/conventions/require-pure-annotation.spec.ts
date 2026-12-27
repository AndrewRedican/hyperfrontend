import type { ExpectedError, InvalidCase, RuleCase } from '../../testing/rule-tester'
import { testRule } from '../../testing/rule-tester'
import rule from './require-pure-annotation'

const MESSAGE =
  "A call evaluated as the module loads is kept by a bundler where its value is unused. Mark it '/*#__PURE__*/', or disable the rule here with the reason if the call is made for an effect."

const PATH = '/root/a.ts'

/**
 * The error the rule reports over one span of a text.
 *
 * @param text - The text linted
 * @param span - The characters reported, as they first appear in the text
 * @returns The error, with the span's position
 */
function reported(text: string, span: string): ExpectedError {
  const before = text.slice(0, text.indexOf(span)).split(/\r?\n/)
  const column = (before.at(-1) as string).length + 1
  return { message: MESSAGE, line: before.length, column, endLine: before.length, endColumn: column + span.length }
}

/**
 * A text the rule accepts.
 *
 * @param name - The test's name
 * @param text - The text linted
 * @returns The case
 */
function accepted(name: string, text: string): RuleCase {
  return { name, path: PATH, text }
}

/**
 * A text the rule reports on and fixes.
 *
 * @param name - The test's name
 * @param text - The text linted
 * @param spans - The characters of each report, in order, as they first appear in the text
 * @param output - The text after the fixes
 * @returns The case
 */
function rejected(name: string, text: string, spans: readonly string[], output: string): InvalidCase {
  return { name, path: PATH, text, errors: spans.map((span) => reported(text, span)), output }
}

testRule(rule, {
  valid: [
    accepted('an annotated call', 'export const names = /*#__PURE__*/ list()\n'),
    accepted('the annotation spelled with an at sign and spaces', 'const names = /* @__PURE__ */ list()\n'),
    accepted('an annotation before a parenthesis', 'const names = /*#__PURE__*/ (list())\n'),
    accepted('an annotation before another comment', 'const names = /*#__PURE__*/ /* why */ list()\n'),
    accepted('an annotation that ends the file', 'const names = /*#__PURE__*/ list() /*#__PURE__*/ '),
    accepted('a chain of calls under one annotation', 'const names = /*#__PURE__*/ make().with(1)\n'),
    accepted('a chain of calls under one annotation before a cast', 'const names = /*#__PURE__*/ (make() as Maker).with(1)\n'),
    accepted('the argument of a call at the head of an annotated chain', 'const names = /*#__PURE__*/ make(list()).with(1)\n'),
    accepted('a call in a computed member of an annotated call', 'const names = /*#__PURE__*/ makers[pick()](1)\n'),
    accepted('an annotated call with an annotated argument', 'const names = /*#__PURE__*/ outer(/*#__PURE__*/ inner())\n'),
    accepted('a call in a function declaration', 'function names() {\n  return list()\n}\n'),
    accepted('a call in an arrow function', 'export const names = () => list()\n'),
    accepted('a call in a method of an object', 'const names = { all() { return list() } }\n'),
    accepted('a call in a default export that is a function', 'export default function names() {\n  return list()\n}\n'),
    accepted('a call made as a statement, and its arguments', 'register(list())\n'),
    accepted('a call in a top-level condition', 'if (ready()) start()\n'),
    accepted('a call in an instance field', 'class Names {\n  all = list()\n}\n'),
    accepted('a call in an instance accessor', 'class Names {\n  accessor all = list()\n}\n'),
    accepted('a call in a static block', 'class Names {\n  static {\n    Names.all = list()\n  }\n}\n'),
    accepted('a call in a decorator', '@tagged()\nclass Names {}\n'),
    accepted('an awaited call', 'const names = await load()\n'),
    accepted('a require call', "const fs = require('node:fs')\n"),
    accepted('a call in a namespace', 'namespace Names {\n  const all = list()\n}\n'),
    accepted('a call in an exported namespace', 'export namespace Names {\n  export const all = list()\n}\n'),
    accepted('a tagged template', 'const names = tag`a b`\n'),
    accepted('an empty set', 'const names = new Set<string>()\n'),
    accepted('a set of literals', "const names = new Set(['first', 'second'])\n"),
    accepted('a map of literal entries', "const names = new Map([['first', 1]])\n"),
    accepted('an empty weak map', 'const names = new WeakMap()\n'),
    accepted('an empty weak set', 'const names = new WeakSet()\n'),
    accepted('a symbol with a description', "const NAME = Symbol('name')\n"),
    accepted('a symbol without a description', 'const NAME = Symbol()\n'),
    accepted('a registered symbol', "const NAME = Symbol.for('name')\n"),
    accepted('a call spread into an array', 'const names = [...list()]\n'),
    accepted('a call spread into an object', 'const names = { ...defaults() }\n'),
    accepted('a call spread into the arguments of another, and the call given it', 'const names = make(...list())\n'),
    accepted('a call given a spread of a call behind a cast', 'const names = make(...(list() as Names))\n'),
    accepted('a call given a spread of a property', 'const names = make(...table.rows)\n'),
    accepted('a call in a template literal', 'const names = `all: ${list()}`\n'),
    accepted('a property read from the result of a call', 'const first = list().first\n'),
    accepted('a property read from the result of a call behind a cast', 'const first = (list() as Names).first\n'),
    accepted('a property read from the result of a call behind a non-null assertion', 'const first = list()!.first\n'),
    accepted('a call destructured into names', 'const { first } = list()\n'),
    accepted('a call destructured into positions', 'const [first] = list()\n'),
    accepted('a call whose value a top-level statement reads', 'const root = find()\nif (root !== null) mount(root)\n'),
  ],
  invalid: [
    rejected('a call that initialises a constant', 'const names = list()\n', ['list'], 'const names = /*#__PURE__*/ list()\n'),
    rejected(
      'a constructor call in an exported constant',
      'export const names = new Registry()\n',
      ['new Registry'],
      'export const names = /*#__PURE__*/ new Registry()\n'
    ),
    rejected(
      'a call through a member',
      'const names = Object.freeze({})\n',
      ['Object.freeze'],
      'const names = /*#__PURE__*/ Object.freeze({})\n'
    ),
    rejected('a default export built by a call', 'export default define({})\n', ['define'], 'export default /*#__PURE__*/ define({})\n'),
    rejected('a chain of calls once', 'const names = make().with(1)\n', ['make().with'], 'const names = /*#__PURE__*/ make().with(1)\n'),
    rejected(
      'a chain of calls behind a cast once',
      'const names = (make() as Maker).with(1)\n',
      ['(make() as Maker).with'],
      'const names = /*#__PURE__*/ (make() as Maker).with(1)\n'
    ),
    rejected(
      'the argument of an annotated call',
      'const names = /*#__PURE__*/ outer(inner())\n',
      ['inner'],
      'const names = /*#__PURE__*/ outer(/*#__PURE__*/ inner())\n'
    ),
    rejected('a call given a spread of a name', 'const names = make(...rest)\n', ['make'], 'const names = /*#__PURE__*/ make(...rest)\n'),
    rejected(
      'a call given a spread of an array',
      "const names = make(...['first'])\n",
      ['make'],
      "const names = /*#__PURE__*/ make(...['first'])\n"
    ),
    rejected(
      'each call of a conditional value',
      'const names = short ? one() : two()\n',
      ['one', 'two'],
      'const names = short ? /*#__PURE__*/ one() : /*#__PURE__*/ two()\n'
    ),
    rejected('a call that picks a member', 'const names = table[pick()]\n', ['pick'], 'const names = table[/*#__PURE__*/ pick()]\n'),
    rejected(
      'a call in a static field',
      'class Names { static all = list() }\n',
      ['list'],
      'class Names { static all = /*#__PURE__*/ list() }\n'
    ),
    rejected(
      'a call in a static accessor',
      'class Names { static accessor all = list() }\n',
      ['list'],
      'class Names { static accessor all = /*#__PURE__*/ list() }\n'
    ),
    rejected(
      'a call in a static field of an exported class',
      'export class Names { static all = list() }\n',
      ['list'],
      'export class Names { static all = /*#__PURE__*/ list() }\n'
    ),
    rejected(
      'a call a class extends',
      'class Names extends mixin(Base) {}\n',
      ['mixin'],
      'class Names extends /*#__PURE__*/ mixin(Base) {}\n'
    ),
    rejected(
      'a function called where it is written',
      'const names = (() => list())()\n',
      ['(() => list()'],
      'const names = /*#__PURE__*/ (() => list())()\n'
    ),
    rejected(
      'a call after a line comment that names the annotation',
      'const names = list() // #__PURE__\n',
      ['list'],
      'const names = /*#__PURE__*/ list() // #__PURE__\n'
    ),
    rejected(
      'a call after a block comment that says something else',
      'const names = /* pure */ list()\n',
      ['list'],
      'const names = /* pure */ /*#__PURE__*/ list()\n'
    ),
    rejected('a set copied from a name', 'const names = new Set(others)\n', ['new Set'], 'const names = /*#__PURE__*/ new Set(others)\n'),
    rejected('a set of names', 'const names = new Set([first])\n', ['new Set'], 'const names = /*#__PURE__*/ new Set([first])\n'),
    rejected(
      'a set of an array with a hole',
      "const names = new Set([, 'first'])\n",
      ['new Set'],
      "const names = /*#__PURE__*/ new Set([, 'first'])\n"
    ),
    rejected(
      'a collection given a second argument',
      "const names = new Set(['first'], 2)\n",
      ['new Set'],
      "const names = /*#__PURE__*/ new Set(['first'], 2)\n"
    ),
    rejected(
      'a weak map of literal entries',
      "const names = new WeakMap([['first', 1]])\n",
      ['new WeakMap'],
      "const names = /*#__PURE__*/ new WeakMap([['first', 1]])\n"
    ),
    rejected(
      'a set of an import under that name',
      "import { Set } from './sets'\nconst names = new Set()\n",
      ['new Set'],
      "import { Set } from './sets'\nconst names = /*#__PURE__*/ new Set()\n"
    ),
    rejected(
      'a symbol of a function declared under that name',
      "const NAME = Symbol('name')\nfunction Symbol(name: string): string {\n  return name\n}\n",
      ['Symbol'],
      "const NAME = /*#__PURE__*/ Symbol('name')\nfunction Symbol(name: string): string {\n  return name\n}\n"
    ),
    rejected(
      'a collection of another name',
      'const names = new makers.Set()\n',
      ['new makers.Set'],
      'const names = /*#__PURE__*/ new makers.Set()\n'
    ),
    rejected('a symbol described by a name', 'const NAME = Symbol(label)\n', ['Symbol'], 'const NAME = /*#__PURE__*/ Symbol(label)\n'),
    rejected(
      'another function of Symbol',
      "const NAME = Symbol.keyFor('name')\n",
      ['Symbol.keyFor'],
      "const NAME = /*#__PURE__*/ Symbol.keyFor('name')\n"
    ),
    rejected(
      'a function of Symbol picked by a computed name',
      "const NAME = Symbol['for']('name')\n",
      ["Symbol['for']"],
      "const NAME = /*#__PURE__*/ Symbol['for']('name')\n"
    ),
    rejected(
      'a call whose value only an exported function reads',
      'const root = find()\nexport function mount() {\n  return root\n}\n',
      ['find'],
      'const root = /*#__PURE__*/ find()\nexport function mount() {\n  return root\n}\n'
    ),
    rejected(
      'a call whose value only a function reads',
      'const root = find()\nfunction mount() {\n  return root\n}\n',
      ['find'],
      'const root = /*#__PURE__*/ find()\nfunction mount() {\n  return root\n}\n'
    ),
    rejected(
      'a call whose value only a function passed to a statement reads',
      'const root = find()\nregister(() => root)\n',
      ['find'],
      'const root = /*#__PURE__*/ find()\nregister(() => root)\n'
    ),
    rejected(
      'a call whose value only an export names',
      'const root = find()\nexport { root }\n',
      ['find'],
      'const root = /*#__PURE__*/ find()\nexport { root }\n'
    ),
    rejected(
      'a call whose value only another declaration reads',
      'const root = find()\nconst other = root\n',
      ['find'],
      'const root = /*#__PURE__*/ find()\nconst other = root\n'
    ),
    rejected(
      'a call whose value only a type reads',
      'const names = list()\ntype Name = typeof names\n',
      ['list'],
      'const names = /*#__PURE__*/ list()\ntype Name = typeof names\n'
    ),
  ],
})
