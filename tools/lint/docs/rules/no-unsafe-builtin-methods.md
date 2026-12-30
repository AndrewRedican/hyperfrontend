# no-unsafe-builtin-methods

Prohibit direct use of certain built-in methods in favor of safe alternatives.

## Rule Details

This rule disallows direct access to certain global built-in methods (like `Object.freeze`, `Array.isArray`, `JSON.parse`) and requires using the safe versions from `@hyperfrontend/immutable-api-utils`.

### Why?

- **Prototype pollution protection**: Built-in methods can be overwritten via prototype pollution
- **Consistency**: Centralized, tested implementations
- **Immutability**: Ensures frozen copies are used consistently

## Examples

### ❌ Incorrect

```typescript
const frozen = Object.freeze(obj)
const isArr = Array.isArray(value)
const parsed = JSON.parse(str)
console.log('debug')
```

### ✅ Correct

```typescript
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { log } from '@hyperfrontend/immutable-api-utils/built-in-copy/console'

const frozen = freeze(obj)
const isArr = isArray(value)
const parsed = parse(str)
log('debug')
```

## Covered Built-ins

The rule reports four kinds of direct use, each with the copy that replaces it:

- Static methods of `Object`, `Array`, `JSON`, `Promise`, `Date`, `Map`, `Symbol`, `Reflect`, `console`, `Math`, `Number`, `String`, `URL`, `ArrayBuffer` and `Uint8Array`
- Global functions: timers, `queueMicrotask`, animation frames, `structuredClone`, `atob`, `btoa`, `parseInt`, `parseFloat`, `isNaN` and `isFinite`
- Built-in constructors (`new Map()`, `new URL()`, typed arrays, errors and others)
- `Object.prototype.hasOwnProperty` and `Object.prototype.toString` called through `call`

The method-by-method table is in `src/rules/workspace/no-unsafe-builtin-methods.ts`. The copies themselves and test files are exempt.

## When Not To Use It

If you don't use `@hyperfrontend/immutable-api-utils` or have different security requirements.

## Related Rules

- [no-direct-console](./no-direct-console.md)
