# audio

Creates a browser `AudioContext` on the first click or tap on an element you choose, since browsers block audio until the user interacts with the page.

[`setupAudio`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/audio/#api-setupAudio) takes an element or a CSS selector, waits for it to appear in the DOM, and resolves with a new `AudioContext` on its first click or touchstart, then removes both listeners. It rejects when the element is never found. Each call creates a separate context, so keep the one it returns and use it to play sounds, decode audio buffers, or schedule audio nodes.
