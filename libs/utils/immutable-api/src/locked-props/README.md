# locked-props

Locks a list of properties on an object you already have, each one non-writable and non-configurable, in a single call.

[`lockedProps`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/locked-props/#api-lockedProps) takes the target object and an array of `[key, value]` pairs, defines every pair at once and returns nothing: it changes the object you pass. The properties are not enumerable, so `Object.keys` and `JSON.stringify` skip them. Assigning to one throws a `TypeError` in strict code, which includes every ES module, and is ignored in sloppy code. Deleting one fails the same way, and redefining one with `Object.defineProperty` always throws.

```typescript
import { lockedProps } from '@hyperfrontend/immutable-api-utils/locked-props'

const config: { apiUrl?: string; retries?: number } = {}
lockedProps(config, [
  ['apiUrl', 'https://api.example.com'],
  ['retries', 3],
])

config.apiUrl // 'https://api.example.com'
config.apiUrl = 'https://attacker.example' // TypeError in strict code
```

A key named `__proto__` throws a `TypeError` before anything is defined, because an own `__proto__` property is the shape of a prototype-pollution payload. Unlike `Object.freeze`, only the listed properties are locked and the rest of the object stays ordinary; like it, locking is shallow, so a locked property holding an object still hands out an object you can change.
