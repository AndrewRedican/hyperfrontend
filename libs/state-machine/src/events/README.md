# events

An edge-triggered dispatcher: actions go into a store of its own, and each handler runs when the lifecycle state it names turns on.

[`Events`](https://www.hyperfrontend.dev/docs/libraries/state-machine/events/#api-Events) holds a [`Store`](https://www.hyperfrontend.dev/docs/libraries/state-machine/store/#api-Store) and a [`StateChange`](https://www.hyperfrontend.dev/docs/libraries/state-machine/state-change/#api-StateChange). Every [`dispatch`](https://www.hyperfrontend.dev/docs/libraries/state-machine/events/#api-Events-method-dispatch) reduces the action, derives the named states and compares them with the previous ones. For each state that went from off to on, the handlers registered for it with [`on`](https://www.hyperfrontend.dev/docs/libraries/state-machine/events/#api-Events-method-on) run before [`dispatch`](https://www.hyperfrontend.dev/docs/libraries/state-machine/events/#api-Events-method-dispatch) returns. A state that stays on fires nothing, so a handler is called once per activation. [`AsyncOperation`](https://www.hyperfrontend.dev/docs/libraries/state-machine/async-operation/#api-AsyncOperation) is built on this class; use it directly when you dispatch the actions yourself.

## What fires, and in what order

- One dispatch can fire several events: a failure fires `'done'` and `'failed'` together. They run in the order the [`event`](https://www.hyperfrontend.dev/docs/libraries/state-machine/models/#api-event) constant declares them, and the handlers of one event in registration order.
- The first dispatch is compared with no state at all, so every state it leaves on fires. A cancel before any start fires `'notStarted'` and `'cancelled'`.
- There is no event for the halt flag on its own; listen for `'paused'` or `'cancelled'`.
- Handlers receive copies of the derived states, so changing them changes nothing.
- A handler registered twice runs twice, and there is no way to remove one.
