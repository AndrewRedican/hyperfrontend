# state-change

Keeps the previous and the current derived state, and calls its callbacks with both each time a new state is added.

[`StateChange`](https://www.hyperfrontend.dev/docs/libraries/state-machine/state-change/#api-StateChange) computes no difference: [`addItem`](https://www.hyperfrontend.dev/docs/libraries/state-machine/state-change/#api-StateChange-method-addItem) notifies every callback even when the new state equals the last one, and comparing the pair is the callback's job. [`Events`](https://www.hyperfrontend.dev/docs/libraries/state-machine/events/#api-Events) builds its edge detection this way.

Only the two most recent states are kept. [`previous`](https://www.hyperfrontend.dev/docs/libraries/state-machine/state-change/#api-StateChange-prop-previous) and [`current`](https://www.hyperfrontend.dev/docs/libraries/state-machine/state-change/#api-StateChange-prop-current) return copies, and `null` until enough states have been added. A callback registered with [`registerCallback`](https://www.hyperfrontend.dev/docs/libraries/state-machine/state-change/#api-StateChange-method-registerCallback) is first called on the next [`addItem`](https://www.hyperfrontend.dev/docs/libraries/state-machine/state-change/#api-StateChange-method-addItem); registered twice, it runs twice, and there is no way to remove it.
