# lib-isomorphic-exports

Require every platform of a mirrored entry to export the same names, with each type declared once, and keep the compiler's proof that each isomorphic value has one type on every platform.

## Rule Details

The rule reads the isomorphic groups of a publishable library's `project.json`, as [`lib-isomorphic-entries`](./lib-isomorphic-entries.md) describes them. It runs on two kinds of file.

### Platform entry points

On the source module of each mirrored entry point, for instance `src/node/channel/index.ts`, it compares the names each platform exports:

- **The same names.** A name one platform exports and another does not is reported in the module that lacks it, at its first statement.
- **The same kind.** A name is a value on every platform or a type on every platform.
- **One declaration per type.** An interface or type alias each platform declares for itself is two contracts that happen to agree today. The rule requires one declaration, in code every platform shares, re-exported from each entry point.

A value may be declared once per platform. That is what makes an export isomorphic. Its type is compared by the compiler, not by this rule.

### The parity proof

Lint reads syntax. It cannot tell that two function signatures, overload sets or class shapes are one type. The compiler can, so the rule keeps a type-only spec file, `src/isomorphic-types.spec.ts`, that asks it.

For every isomorphic value of every mirrored entry, the file holds one `Same<typeof browser.x, typeof node.x>` identity. `Same` is strict: parameters, optionality, overloads and `readonly` must all agree. The file is part of the spec tsconfig, so the project's `typecheck` target fails when a mirrored value's type drifts. Exports every platform resolves to one declaration are platform-neutral, and the file leaves them out.

The rule writes the file from the groups and the entry points:

| Message         | Reported when                                                                      | Fix                     |
| --------------- | ---------------------------------------------------------------------------------- | ----------------------- |
| `STALE_PARITY`  | The file differs from the proof the groups and the entry points make today.        | Writes the proof again. |
| `UNUSED_PARITY` | The library declares no group with a mirrored entry, so there is nothing to prove. | None: delete the file.  |

To create the proof, add an empty `src/isomorphic-types.spec.ts` and run lint with `--fix`. `lib-isomorphic-entries` asks for the file once a group makes a mirrored entry.

### What the rule reports

| Message         | Reported when                                                                 |
| --------------- | ----------------------------------------------------------------------------- |
| `missingName`   | A mirror exports a name this entry point does not.                            |
| `mixedKinds`    | A name is a type on one platform and a value on another.                      |
| `separateType`  | Each platform declares its own interface or type alias under a mirrored name. |
| `STALE_PARITY`  | The parity proof is out of date.                                              |
| `UNUSED_PARITY` | A parity proof exists in a library that has nothing to prove.                 |

## Examples

### ❌ Incorrect

`src/browser/index.ts`:

```typescript
export interface Options {
  readonly timeout: number
}

export function connect(options: Options): Channel {
  // …
}
```

`src/node/index.ts`:

```typescript
export interface Options {
  readonly timeout: number
}

export function connect(options: Options, retries?: number): Channel {
  // …
}
```

`Options` is reported on both platforms. The extra parameter fails the typecheck at the line of the parity proof that compares `connect`.

### ✅ Correct

`src/lib/options.ts`:

```typescript
export interface Options {
  readonly timeout: number
}
```

`src/browser/index.ts` and `src/node/index.ts` each hold:

```typescript
export type { Options } from '../lib/options'

export function connect(options: Options): Channel {
  // …
}
```

## Related Rules

- [lib-isomorphic-entries](./lib-isomorphic-entries.md)
- [lib-isomorphic-docs](./lib-isomorphic-docs.md)
