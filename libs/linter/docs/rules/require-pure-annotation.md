# require-pure-annotation

Require the [pure annotation](https://github.com/javascript-compiler-hints/compiler-notations-spec/tree/main/pure-notation) on a call whose value a module keeps as it loads.

## Rule Details

A bundler removes an unused module-level value only when it can tell that computing the value has no side effects. A literal passes; a call does not, unless the bundler works out what the called function does, and bundlers differ in how far they look. [Rollup](https://rollupjs.org/configuration-options/#treeshake-annotations) follows a function defined in the bundle. [esbuild](https://esbuild.github.io/api/#pure) does not look, and webpack sees through only the simplest functions. So one import from a module can carry code it never uses. The annotation `/*#__PURE__*/` before a call tells all of them the call may be dropped when its value is unused.

The rule reports a call or `new` expression evaluated as the module loads, as part of:

- the value of a top-level variable declaration;
- a default export;
- a static field of a top-level class, or its `extends` clause.

A call made as a statement is an effect the module means to have and is not reported, nor are its arguments. Nothing that runs later is reported: the body of a function, an instance field. Neither is a `require` call, which loads a module, nor an awaited call, which every bundler keeps. An annotation covers everything its call calls, so a chain such as `/*#__PURE__*/ make().with(1)` needs one; an argument of the annotated call that is itself a call needs its own.

The rule stays silent where the annotation would change nothing:

- a `Set` or `Map` built from nothing or from an array of literals, a `WeakSet` or `WeakMap` built from nothing, and `Symbol` or `Symbol.for` called with literals, which every bundler drops unmarked. The name must be the language's own: a class or an import the file calls `Set` is reported like any other call;
- a call under a spread, a call given a spread of another call's result or of a property, a call in a template literal, a call whose result is destructured or read a property from, which esbuild and webpack keep even when marked;
- a call whose value a top-level statement reads, as in `const root = find()` followed by `if (root !== null) mount(root)`, since the value is used wherever the module is.

The fix writes `/*#__PURE__*/` before the call. It is right only for a call made for its value alone: see [When Not To Use It](#when-not-to-use-it).

## Options

This rule has no options.

## Examples

### ❌ Incorrect

```ts
export const DEFAULTS = createDefaults()
```

```ts
const NAMES = new Set(others)
```

```ts
export const TABLE = /*#__PURE__*/ build(rows())
```

```ts
export class Registry {
  static shared = createRegistry()
}
```

### ✅ Correct

```ts
export const DEFAULTS = /*#__PURE__*/ createDefaults()
export const TABLE = /*#__PURE__*/ build(/*#__PURE__*/ rows())
export const NAMES = new Set(['first', 'second'])
```

```ts
export function defaults() {
  return createDefaults()
}

register(createDefaults())
```

```ts
const root = find()
if (root !== null) mount(root)
```

## When Not To Use It

In code no bundler reads, such as scripts and tests.

Where a call both returns a value and does something the program relies on, such as starting a timer, registering a handler or writing to shared state, the annotation is wrong: a bundler drops the call with its effect wherever the value is unused, and a test that bundles with the annotation in place will not notice. Do not apply the fix there. Disable the rule on that line and say why.

## Limitations

The rule reads module-level declarations only. A call assigned at the top level (`shared = make()`, `Names.all = make()`), in a top-level block or in an enum's initialiser is not reported. A tagged template is not reported: esbuild keeps one whether or not it is marked.

The rule does not read the arguments of a marked call. esbuild drops a marked call only when every argument is free of effects as well, and it takes a property read, a template literal with a substitution and a global it does not know for a possible effect, so `/*#__PURE__*/ make(config.limit)` stays whole. Give such an argument a constant of its own, `const limit = config.limit`, and esbuild drops the call and keeps only the read.

Not everything a bundler keeps is a call. A property read from an imported object and a template literal that interpolates a name are kept by some bundlers, and no annotation removes them.
