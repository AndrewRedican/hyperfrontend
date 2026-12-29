# locked-prop-descriptors

Builds the property descriptor for one locked value, to pass to `Object.defineProperty` when you define the property yourself.

[`lockedPropertyDescriptors`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/locked-prop-descriptors/#api-lockedPropertyDescriptors) takes a value and an optional enumerable flag, `false` by default, and returns `{ value, writable: false, configurable: false, enumerable }`. It is the primitive [`lockedProps`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/locked-props/#api-lockedProps) applies to each pair; reach for it when a locked property should be enumerable, or when it sits in a descriptor map beside properties that stay writable.

```typescript
import { lockedPropertyDescriptors } from '@hyperfrontend/immutable-api-utils/locked-prop-descriptors'

const plugin = Object.defineProperties(
  {},
  {
    name: lockedPropertyDescriptors('analytics', true),
    enabled: { value: true, writable: true, enumerable: true },
  }
)

Object.keys(plugin) // ['name', 'enabled']
```
