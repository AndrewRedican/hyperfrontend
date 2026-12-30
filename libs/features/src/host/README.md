# Host

Mount a feature app in a host page as an iframe or a window, and exchange its contract's messages through the handle you get back.

```ts
import { builtInDisplayModes, createShell, DisplayMode } from '@hyperfrontend/features/host'

const shell = createShell({
  modes: builtInDisplayModes,
  url: 'https://features.example.com/clock',
  container: '#clock-slot',
  displayMode: DisplayMode.Embedded,
})

shell.on('open', () => console.log('feature connected'))
shell.on('tick', (time) => console.log('feature said', time))

shell.open()
shell.send('set-timezone', { tz: 'UTC' })
```

The [`modes`](https://www.hyperfrontend.dev/docs/libraries/features/host/#api-CreateShellOptions-prop-modes) map decides which modes a shell can open, and only the mounts you pass reach your bundle. A host that only embeds passes `{ embedded: mountEmbedded }`; [`builtInDisplayModes`](https://www.hyperfrontend.dev/docs/libraries/features/host/#api-builtInDisplayModes) holds all four. Opening a mode outside the map throws.

## Display modes

![Four display modes side by side, grouped in two pairs. Under "An iframe in your page": embedded, where the feature fills a container inside the host's page and the host reports its size; and dialog, where a clear pane covers the host's page and the feature draws its own box in the middle of it. Under "A window of its own": popup, where the feature opens in a browser window in front of the host's and the browser owns its size; and standalone, where the feature opens in a new tab and nothing needs coordinating.](https://www.hyperfrontend.dev/media/feature-display-modes/figure.webp)

The frame stays hidden until the session opens. In dialog mode the feature draws its own box, and [`dialogBackdrop`](https://www.hyperfrontend.dev/docs/libraries/features/host/#api-ShellOptions-prop-dialogBackdrop) decides what a press on the backdrop does. The iframe modes are transparent, so give the container a background for an opaque embed. A feature whose height follows its content can emit that height as a contract action for you to set on the container. The [architecture guide](https://www.hyperfrontend.dev/docs/libraries/features/architecture/#display-modes) explains how the host sizes the frame.

Both window modes need the window to keep its opener, and a feature origin that sends `Cross-Origin-Opener-Policy: same-origin` severs it. The feature renders, but no message gets through and the session fails. Declare [`isolation`](https://www.hyperfrontend.dev/docs/libraries/features/#api-FeatureConfig-prop-isolation) in `feature.config.*` and the build composes the iframe modes only; a config that also declares a window mode does not compile.

## Sessions

Opening is asynchronous: sends queue until the feature completes the handshake and the session opens. `close()` asks the feature to close, which gives it a last chance to send unsaved work; check [`isDirty`](https://www.hyperfrontend.dev/docs/libraries/features/host/#api-ShellHandle-prop-isDirty) first. `destroy()` closes at once and removes the frame. When the feature reloads itself, the session closes with `{ reason: 'peer-reload' }` and opens again on the same mount.

The feature sends a heartbeat, and the [`status`](https://www.hyperfrontend.dev/docs/libraries/features/host/#api-ShellHandle) event reports its state. [`onUnresponsive`](https://www.hyperfrontend.dev/docs/libraries/features/host/#api-ShellOptions-prop-onUnresponsive) decides what happens when it falls silent. The [`reopen`](https://www.hyperfrontend.dev/docs/libraries/features/host/#api-UnresponsivePolicy) policy replaces a frame that stays silent, which is how a crashed renderer recovers. [Detecting an unresponsive feature](https://www.hyperfrontend.dev/docs/guides/detect-unresponsive-feature/) covers the states.

## Errors

Every [`error`](https://www.hyperfrontend.dev/docs/libraries/features/host/#api-ShellHandle) event the shell emits carries a reason:

| reason                                                                             | Emitted when                                                                                                                                                                                        |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `'open-timeout'`                                                                   | The feature did not complete the handshake within [`openTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/features/host/#api-ShellOptions-prop-openTimeoutMs).                               |
| `'open-failed'`                                                                    | The mode could not open a window, as when a popup is blocked.                                                                                                                                       |
| `'target-lost'`                                                                    | A popup or tab became unreachable before the handshake completed. A short time since opening points to an isolated feature origin, not a closed window.                                             |
| [`DenyReason`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-DenyReason) | The handshake refused the feature: its contract, its version, or a protocol it cannot run.                                                                                                          |
| `'handshake-cancelled'`                                                            | The feature refused the host.                                                                                                                                                                       |
| `'invalid-payload'`                                                                | An incoming message failed its contract schema and was dropped.                                                                                                                                     |
| `'security-error'`                                                                 | A message could not be sealed or opened, and was dropped.                                                                                                                                           |
| `'unresponsive'`                                                                   | The feature stopped beating while visible. [`frame`](https://www.hyperfrontend.dev/docs/libraries/features/host/#api-UnresponsiveInfo-prop-frame) says whether it is `'gone'` or still `'present'`. |
| `'reopen-exhausted'`                                                               | The [`reopen`](https://www.hyperfrontend.dev/docs/libraries/features/host/#api-UnresponsivePolicy) policy used its last attempt and tore the feature down.                                          |

## Browser capabilities

Both settings apply to the iframe modes only, before the frame loads.

[`permissions`](https://www.hyperfrontend.dev/docs/libraries/features/host/#api-ShellOptions-prop-permissions) delegates browser features such as the camera or fullscreen, which browsers deny a cross-origin frame by default. A generated shell delegates what the feature declared, and a list you pass replaces it.

[`sandbox`](https://www.hyperfrontend.dev/docs/libraries/features/host/#api-ShellOptions-prop-sandbox) is yours alone and never baked. It starts from the browser's deny-all sandbox and always keeps scripts. It grants `allow-same-origin` only to a cross-origin feature, because a same-origin frame holding both could remove its own sandbox. A sandbox on a window mode throws. The [Security Model](https://www.hyperfrontend.dev/docs/core-concepts/security) places both among the browser's controls.

```ts
shell.open({
  permissions: ['fullscreen', 'clipboard-write'],
  sandbox: { downloads: true },
})
```
