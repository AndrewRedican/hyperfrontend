# event

Dispatches a synthetic mousedown at page coordinates, and calls back when the user presses Escape or spreads two fingers apart on a touch screen.

[`clickAtPosition`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/event/#api-clickAtPosition) dispatches a bubbling [mousedown](https://developer.mozilla.org/en-US/docs/Web/API/Element/mousedown_event) on the element under the given page coordinates, or on the document where it cannot tell, which makes it useful for testing click-outside handlers. [`createGestureListener`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/event/#api-createGestureListener) calls a [`Callback`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/event/#api-Callback) on an Escape keypress or when two fingers spread at least 20% further apart, and returns a function that removes its document listeners.
