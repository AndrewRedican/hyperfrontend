# lines

Ships what a process writes to a private store of lines, beside standard output and never instead of it.

A platform usually keeps a service's output per deployment, so one question across every service and the last week has no place to be asked: this entry puts every line in one place of your own, batched and bounded, and a store that is slow or dead costs the service nothing but its shipped lines.

```ts
import { defineService, health, startService } from '@hyperfrontend/server'
import { asPort, defineEnvironment, optional } from '@hyperfrontend/server/environment'
import { lineVariables, openLines } from '@hyperfrontend/server/lines'

export const service = defineService({
  environment: defineEnvironment({ http: { PORT: optional(asPort(), 8080) }, logs: lineVariables() }),
  lines: (values, context) => openLines(values.logs, { report: context.report }),
  start: (values, context) => startService({ port: values.http.PORT, steps: [health()] }, { report: context.report }),
})
```

## Usage

[`lineVariables`](https://www.hyperfrontend.dev/docs/libraries/server/lines/#api-lineVariables) declares two optional variables. Where both are set the service ships its lines; where either is missing or empty it writes to standard output alone, as in development and in a spec.

| Variable                                                                                      | Holds                                                                                                                                                                      |
| --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`LOGS_ORIGIN`](https://www.hyperfrontend.dev/docs/libraries/server/lines/#api-LineVariables) | The store's origin, such as `http://logs.svc.internal:8080`. Plain `http` is accepted, for a private network                                                               |
| [`LOGS_KEY`](https://www.hyperfrontend.dev/docs/libraries/server/lines/#api-LineVariables)    | The service's own key at the store, 32 to 256 characters of base64 or base64url, such as `openssl rand -base64 48` prints. The store names the lines by it, not by a claim |

The runner hands the sink every line it writes once the environment has loaded: the started, stopping and stopped lines, each event, and a fatal block line by line. It flushes the sink as it exits, within the two seconds its streams have, so the line that explains an end is sent before the process ends. Neither the exit code nor that bound depends on the store. If the definition's [`lines`](https://www.hyperfrontend.dev/docs/libraries/server/#api-ServiceDefinition-prop-lines) member throws, the service prints `failure code=lines-failed` and starts without shipping.

Something that is no service ships lines with [`shipLines`](https://www.hyperfrontend.dev/docs/libraries/server/lines/#api-shipLines) directly, and flushes before it ends:

```ts
import { shipLines } from '@hyperfrontend/server/lines'

const lines = shipLines({ origin: 'http://logs.svc.internal:8080', key: process.env.LOGS_KEY ?? '' })
lines.write('import rows=4100 skipped=3')
await lines.flush()
```

## What can be lost, and what can arrive twice

- **Lines wait in memory.** They are sent a second after the first of them was written. A process that is killed loses what it had not sent; standard output still has it.
- **The oldest lines go first.** While the store is away the newest 5000 lines, or 4 MiB of them, are kept and the older ones are dropped, since the last lines are the ones that explain an end.
- **A batch can be stored twice.** A call that fails is tried again after a pause that doubles up to 30 seconds. When the store took a batch and its answer was lost, the batch is sent again, with the same times. A batch the store refuses with 400, 413 or 422 is dropped instead. A 401 is tried again, because a new key often reaches the store after it reached the service. A redirect is never followed, because it would send the key elsewhere.
- **A long line is cut** to 8192 characters, and a line break inside a line becomes a space.

A shipper given a report function tells it what went wrong, each distinct cause once until the store takes a batch again: the store cannot be reached, it refuses, or lines were dropped. The context's report function, as above, writes that to standard output alone and never to the store, so a wrong key shows as one line, `failure code=lines-refused name=Error cause=status-401`. Without a report function it fails silently.

## What leaves the host

Every line does, so whoever reads the store reads what the services log. A service built on this package keeps query strings out of its lines, and error messages out of a running service's. Two things still get through: the message of an error that ends a start, and the path of a request no route claimed. Never put a secret in an error message or in a path.

The shipper masks one thing, its own key, wherever a line holds it whole. A value that was cut at its limit inside the key keeps the part before the cut.

## The call

A store of your own answers one route:

```text
POST <origin>/v1/lines
X-Api-Key: <the writer's key>
Content-Type: application/json

{ "schema": 1, "lines": [{ "at": 1765762800000, "line": "started port=8080" }] }
```

The time of a line is when it was written, in milliseconds since the epoch by the writer's clock. A call carries at most 500 lines and 256 KiB, and any answer from 200 to 299 is a batch taken. To keep the lines, the [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/) entry has a line store that is asked by time, by writer and by text, and that forgets.
