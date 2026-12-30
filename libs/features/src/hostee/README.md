# Hostee

Connect a feature app to whichever host embeds it: declare the contract it speaks, wait for the handshake, then send and receive its messages.

```ts
import { createFeature } from '@hyperfrontend/features/hostee'

const feature = createFeature({
  name: 'clock',
  contract: {
    emitted: [{ type: 'tick' }],
    accepted: [{ type: 'set-timezone' }],
  },
})

await feature.ready()
feature.on('set-timezone', ({ tz }) => render(tz))
setInterval(() => feature.send('tick', Date.now()), 1000)
```

`ready()` resolves once the handshake with the host completes, and sends made before then wait in a queue. It rejects when the host refuses the feature, or does not answer within [`readyTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/features/hostee/#api-FeatureOptions-prop-readyTimeoutMs), and an [`error`](https://www.hyperfrontend.dev/docs/libraries/features/hostee/#api-FeatureHandle) event names the reason. `close()` ends the session politely, and `setDirty(true)` tells the host there is unsaved work before it closes.

[`feature.hosted`](https://www.hyperfrontend.dev/docs/libraries/features/hostee/#api-FeatureHandle-prop-hosted) says at once whether a parent or opener window exists. On a direct visit it is `false`: [`displayMode`](https://www.hyperfrontend.dev/docs/libraries/features/hostee/#api-FeatureHandle-prop-displayMode) stays `null` and `ready()` never settles, so render a standalone version instead of waiting.

## Presentation

The host decides how the feature is shown and how large it is. Right after the session opens it announces the display mode, readable from [`feature.displayMode`](https://www.hyperfrontend.dev/docs/libraries/features/hostee/#api-FeatureHandle-prop-displayMode), and the frame's size, which arrives as the first [`resize`](https://www.hyperfrontend.dev/docs/libraries/features/hostee/#api-ViewportPayload) event. In the iframe modes each later change arrives as another resize event, and the SDK sizes `html` and `body` to match. In a popup or a tab, the events follow the window. Making the layout respond is yours.

In dialog mode the frame covers the host's whole viewport and is transparent. The SDK places your root element, the body's first element child or [`root`](https://www.hyperfrontend.dev/docs/libraries/features/hostee/#api-FeatureOptions-prop-root), at the agreed size and position, and everything around it is the backdrop. Style the box yourself: without a background it is invisible. A press on the backdrop or an Escape is reported to the host, which decides whether to close.

The SDK resets `html` and `body` to no margin and a transparent background, which embedding and dialog backdrops depend on, even on a direct visit. Its stylesheet lands after yours, so paint the feature's background on its root element, never on `body`. Pass `resetBody: false` to own the reset yourself.
