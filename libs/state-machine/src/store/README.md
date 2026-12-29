# store

A Store holds the four lifecycle flags, runs each dispatched action through rootReducer and then calls every subscriber with the result.

[`Store`](https://www.hyperfrontend.dev/docs/libraries/state-machine/store/#api-Store) takes no options: it always starts from the initial state and uses the package's reducer, so nothing from [`/state`](https://www.hyperfrontend.dev/docs/libraries/state-machine/state/) or [`/reducer`](https://www.hyperfrontend.dev/docs/libraries/state-machine/reducer/) is needed beside it.

Listeners run synchronously on every [`dispatch`](https://www.hyperfrontend.dev/docs/libraries/state-machine/store/#api-Store-method-dispatch), including one whose action changed nothing. Each listener receives its own fresh copy of the state, so the object is never the same twice: compare flag values, or the output of [`derivedState`](https://www.hyperfrontend.dev/docs/libraries/state-machine/selectors/#api-derivedState), to tell whether anything changed. [`/events`](https://www.hyperfrontend.dev/docs/libraries/state-machine/events/) does that comparison for you and calls a handler only when a named state turns on.

[`subscribe`](https://www.hyperfrontend.dev/docs/libraries/state-machine/store/#api-Store-method-subscribe) does not call the new listener with the current state; read [`getState`](https://www.hyperfrontend.dev/docs/libraries/state-machine/store/#api-Store-method-getState) for that. A listener subscribed twice is held once, and the returned unsubscribe can be called more than once.
