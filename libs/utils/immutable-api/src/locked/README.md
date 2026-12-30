# locked

A class method decorator that makes the method impossible to reassign and keeps it bound to its instance when passed around as a callback.

`@locked()` replaces the method on the prototype with a non-configurable accessor. Reading it returns the method bound to the instance, bound on first read and then cached in a `WeakMap` keyed by the instance, so every later read returns the same function and a frozen or sealed instance still works. Assigning to it calls a setter that throws a `TypeError` in every mode, not only in strict code.

```typescript
import { locked } from '@hyperfrontend/immutable-api-utils/locked'

class Session {
  private user = 'ada'

  @locked()
  whoAmI(): string {
    return this.user
  }
}

const session = new Session()
const { whoAmI } = session
whoAmI() // 'ada': still bound after being torn off

session.whoAmI = () => 'mallory'
// TypeError: Cannot overwrite locked method whoAmI
```

The decorator uses TypeScript's legacy decorator signature, so the consuming project needs `"experimentalDecorators": true` in its compiler options; with standard decorators the compiler rejects it. It applies to prototype methods only, not to class fields or arrow functions. To lock plain data properties instead, use [`lockedProps`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/locked-props/#api-lockedProps).
