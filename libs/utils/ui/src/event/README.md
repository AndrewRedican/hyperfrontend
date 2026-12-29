# event

Dispatches a synthetic mousedown at page coordinates, and calls back when the user presses Escape or spreads two fingers apart on a touch screen.

[`clickAtPosition`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/event/#api-clickAtPosition) dispatches a synthetic mousedown event on the document carrying the given page coordinates, useful for testing click-outside handlers. [`createGestureListener`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/event/#api-createGestureListener) calls a [`Callback`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/event/#api-Callback) on an Escape keypress or a two-finger pinch-out, and returns a function that removes its document listeners.
