# reducer

The pure reducer behind Store: one handler per lifecycle action over the four-flag state, and the same state back for any other action.

[`rootReducer`](https://www.hyperfrontend.dev/docs/libraries/state-machine/reducer/#api-rootReducer) returns a new object for a recognised action and the state it was given for any other type. Called with `undefined`, it starts from [`createInitialState`](https://www.hyperfrontend.dev/docs/libraries/state-machine/state/#api-createInitialState). It reads only the action's type, never its payload or error.

An outcome survives a new start, which is what [`retrying`](https://www.hyperfrontend.dev/docs/libraries/state-machine/selectors/#api-retrying) and [`restarting`](https://www.hyperfrontend.dev/docs/libraries/state-machine/selectors/#api-restarting) read. The halt flag survives everything but an outcome, so a start after a pause or a cancel reads as [`paused`](https://www.hyperfrontend.dev/docs/libraries/state-machine/selectors/#api-paused), and a pause on an idle process marks it in progress. The [state model](https://www.hyperfrontend.dev/docs/libraries/state-machine/architecture/#state-model) tabulates what each action sets.
