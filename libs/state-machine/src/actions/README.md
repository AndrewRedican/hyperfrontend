# actions

Action creators and type constants for the five things that happen to an async process: it starts, pauses, is cancelled, succeeds or fails.

[`start`](https://www.hyperfrontend.dev/docs/libraries/state-machine/actions/#api-start), [`pause`](https://www.hyperfrontend.dev/docs/libraries/state-machine/actions/#api-pause), [`cancel`](https://www.hyperfrontend.dev/docs/libraries/state-machine/actions/#api-cancel) and [`success`](https://www.hyperfrontend.dev/docs/libraries/state-machine/actions/#api-success) carry an optional payload; [`fail`](https://www.hyperfrontend.dev/docs/libraries/state-machine/actions/#api-fail) puts its argument in an error field instead. The reducer reads only the type, so a payload or an error reaches store subscribers and nothing else. The type constants hold descriptive strings (`'process started'`, not `'START'`), so compare an action's type against the constant rather than a literal.

The [state model](https://www.hyperfrontend.dev/docs/libraries/state-machine/architecture/#state-model) shows what each action does to the four flags.
