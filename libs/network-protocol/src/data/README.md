# data

The data envelope wraps each message with a conversation id, a step number, a fresh message id and a hashed JSON Schema of the message's shape.

## The envelope

`createData(pid, sequence, message)` returns the envelope a channel's [`send`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-Channel-prop-send) carries once it is deserialised. [`pid`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-Data-prop-pid) is a UUID v4 you choose to name a conversation and keep across its steps; [`sequence`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-Data-prop-sequence) is the step within it and must be greater than zero; the message id is generated. The schema is inferred from the message, and [`schemaHash`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-Data-prop-schemaHash) is the SHA-256 of that schema, so a receiver can tell that the shape of a message changed without comparing schemas.

[`createData`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-createData) resolves to the serialised form, with the message as a JSON string, which is how it travels inside a sealed frame. [`deserializeData`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-deserializeData) turns it into the form [`send`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-Channel-prop-send) takes, with the message as a value again; [`serializeData`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-serializeData) goes the other way. Both return frozen objects.

## What a message may hold

[`createData`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-createData) rejects, by throwing, a [`pid`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-Data-prop-pid) that is not a UUID v4, a sequence that is not above zero, a message with a circular reference, and a message holding `null`, `undefined`, a function, a symbol or a bigint anywhere in its structure. [`isValidMessage`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-isValidMessage) applies the same test without throwing.

The schema travels with the message, but nothing checks the message against it on arrival: an opened packet has passed the envelope checks (the ids, the sequence, the kinds of value in the message, a schema, a hash), and validating the message against its schema, or against a schema you expected, is yours to do.

```typescript
import { createData } from '@hyperfrontend/network-protocol/browser/data'

const pid = crypto.randomUUID()
const first = await createData(pid, 1, { sku: 'A-1', qty: 1 })
const second = await createData(pid, 2, { sku: 'B-2', qty: 3 })

first.schemaHash === second.schemaHash // true: same shape, different values
```
