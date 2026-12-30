# audio

Creates a browser [`AudioContext`](https://developer.mozilla.org/en-US/docs/Web/API/AudioContext) on the first click or tap on an element you choose, since browsers block audio until the user interacts with the page.

[`setupAudio`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/audio/#api-setupAudio) takes an element or a CSS selector, waits for it to appear in the DOM, and resolves with a new [`AudioContext`](https://developer.mozilla.org/en-US/docs/Web/API/AudioContext) on its first click or tap, then removes its listeners. It listens for [`touchend`](https://developer.mozilla.org/en-US/docs/Web/API/Element/touchend_event) rather than [`touchstart`](https://developer.mozilla.org/en-US/docs/Web/API/Element/touchstart_event), because only the end of a tap counts as the gesture browsers require. It rejects when the element is never found, and when the signal passed in its options is aborted. Each call creates a separate context, so keep the one it returns.
