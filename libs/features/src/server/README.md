# Server

Test host and hostee feature apps in a dev server that gives each app its own origin and a debug UI, and serve a built site in production through `hf serve`.

## Quick start

Start a dev server from a resolved `hf-dev.config.*`:

```ts
import { resolveDevConfig, startDevServer } from '@hyperfrontend/features/server'

const config = await resolveDevConfig({ cwd: process.cwd(), flags })
const handle = await startDevServer(config)

console.log(handle.debugUrl) // http://localhost:4280/
handle.apps.forEach((app) => console.log(app.name, app.url))

await handle.close()
```

Or serve a built site for production:

```bash
hf serve --root dist/site --port 8080
```

## How it serves

Each app in the config gets a static server of its own on its own [`port`](https://www.hyperfrontend.dev/docs/libraries/features/server/#api-ResolvedDevApp-prop-port), so the host and the feature talk across origins as they will in production. The debug UI runs on a separate server, on [`debug.port`](https://www.hyperfrontend.dev/docs/libraries/features/server/#api-ResolvedDevConfig-prop-debugPort) or the `--port` flag. From it you switch the display mode, resize the frame, read the message log and change the security settings. An app whose port collides with the debug UI's fails at startup.

## Production serving

`hf serve` is the static server of [`@hyperfrontend/server`](https://www.hyperfrontend.dev/docs/libraries/server/), which this entry re-exports, configured from `hf-serve.config.*`. Its [policy reference](https://www.hyperfrontend.dev/docs/libraries/server/policy/) describes every field. Three of them decide how a feature may be used:

```json
{
  "root": "dist/site",
  "embedders": ["'self'", "https://host.example"],
  "permissionsPolicy": { "camera": [], "geolocation": ["self"] },
  "isolation": "credentialless",
  "headers": [{ "suffix": ".html", "headers": { "Cache-Control": "no-cache" } }]
}
```

- [`embedders`](https://www.hyperfrontend.dev/docs/libraries/server/policy/#api-ServeConfig-prop-embedders) lists the hosts allowed to frame the feature, sent as `frame-ancestors`.
- [`permissionsPolicy`](https://www.hyperfrontend.dev/docs/libraries/server/policy/#api-ServeConfig-prop-permissionsPolicy) limits what the feature's documents may use, whatever a host delegates. A permission the feature config declares and this field disables stays off.
- [`isolation`](https://www.hyperfrontend.dev/docs/libraries/server/policy/#api-ServeConfig-prop-isolation) makes the site cross-origin isolated, which rules out the popup and standalone modes.

`hf build` reads the `hf-serve.config.json` in the project's `public/` directory, or beside the feature config, and warns when either of the last two disagrees with the feature config.

The config is checked whole when it loads, and every problem is reported at once, an unknown field included. Releases of this package before 0.13.0 ignore [`embedders`](https://www.hyperfrontend.dev/docs/libraries/server/policy/#api-ServeConfig-prop-embedders) and [`permissionsPolicy`](https://www.hyperfrontend.dev/docs/libraries/server/policy/#api-ServeConfig-prop-permissionsPolicy) without an error. Where the server is pinned separately from the config, check the headers on a deployed response.

No config is needed: with none, `hf serve` serves the working directory. `--config` names a file. Otherwise an `hf-serve.config.json` inside the `--root` directory wins, so the policy travels with the build without being served, and then the working directory is searched. A port the platform assigns through the environment (`PORT=8080`) overrides the config's port, and the flags override both.

There is no fallback page for client-side routing, and no directory listing or range request. CORS, and anything else a config cannot express, is a custom step written in code, as the [server package](https://www.hyperfrontend.dev/docs/libraries/server/) shows. The config types, `defineDevConfig()` and `defineServeConfig()` live in the root entry.
