# async-operation

Runs a promise-returning function, dispatching start before it and success or fail after, and calls your handlers as lifecycle states turn on.

[`AsyncOperation`](https://www.hyperfrontend.dev/docs/libraries/state-machine/async-operation/#api-AsyncOperation) takes an [`AsyncProcess`](https://www.hyperfrontend.dev/docs/libraries/state-machine/async-operation/#api-AsyncProcess), a function returning `Promise<void>`, and runs nothing until [`start`](https://www.hyperfrontend.dev/docs/libraries/state-machine/async-operation/#api-AsyncOperation-method-start) is called. The operation exposes no state to read: you learn what happened through [`on`](https://www.hyperfrontend.dev/docs/libraries/state-machine/async-operation/#api-AsyncOperation-method-on), whose handler receives the derived state before and after the transition. A process that produces a value assigns it to something outside itself.

## Behaviour

- **One call per activation.** A handler runs when the state it names turns on, synchronously inside the dispatch, and not again until that state has turned off and on once more. A failed run fires both `'done'` and `'failed'`.
- **Running again tells you why.** Calling [`start`](https://www.hyperfrontend.dev/docs/libraries/state-machine/async-operation/#api-AsyncOperation-method-start) after a failure fires `'retrying'`, after a success `'restarting'`, because a start keeps the previous outcome (see [`/reducer`](https://www.hyperfrontend.dev/docs/libraries/state-machine/reducer/)).
- **[`start`](https://www.hyperfrontend.dev/docs/libraries/state-machine/async-operation/#api-AsyncOperation-method-start) never rejects.** A rejection is caught and dispatched as a failure. The thrown value goes into the fail action, which no handler receives, so a process that needs its error later keeps it itself.
- **Cancel and pause do not stop the work.** [`cancel`](https://www.hyperfrontend.dev/docs/libraries/state-machine/async-operation/#api-AsyncOperation-method-cancel) and [`pause`](https://www.hyperfrontend.dev/docs/libraries/state-machine/async-operation/#api-AsyncOperation-method-pause) change only the observed state. The promise runs on, and when it settles its success or failure is dispatched and clears the halt, so a cancelled operation goes on to report `'successful'` or `'failed'`. For a real abort, pass an `AbortSignal` into the process yourself.

The operation is built on [`/events`](https://www.hyperfrontend.dev/docs/libraries/state-machine/events/), which documents the event order and the first-dispatch rule. To start, pause or cancel several processes together, see [`/coordinated-async-operation`](https://www.hyperfrontend.dev/docs/libraries/state-machine/coordinated-async-operation/).
