# @hyperfrontend/demo-clock

A clock coin: a minted-metal coin floating on a transparent background, an analog clock face on one side and a digital face on the other. Spin it: the resting face _is_ the clock's format, so every flip is contract traffic.

This app is a **self-contained hyperfrontend feature**: it consumes the published `@hyperfrontend/features` package from the npm registry exactly as an external consumer would (no workspace imports, its own lockfile and `node_modules`, a scaffold-native tsconfig that never extends the workspace base).

## Topology and origins

| Piece              | Where it runs                                                                      | Origin boundary |
| ------------------ | ---------------------------------------------------------------------------------- | --------------- |
| Feature app (this) | Railway static service (`*.up.railway.app`), built to `dist/apps/demos/clock/app/` | —               |
| Host: docs-site    | Railway Website (landing hero + demos-page carousel)                               | **cross-site**  |
| Host: dev host     | `hf dev` debug UI, local                                                           | cross-origin    |

The docs-site consumes this feature through the **released shell tarball** (`@hyperfrontend/demo-clock-shell`, installed by URL from the [artifact host](../../artifact-host/README.md#publishing-the-shells)), a real install step: the feature team shipped a shell, and the consumer's lock pins it. The main run releases the shell when the `version` in [feature.config.ts](feature.config.ts) is raised. The shell is self-contained (`hf build` bundles the SDK; zero install-time dependencies) and carries the feature's declared display modes, its contract version, and the **v3 security envelope**: [feature.config.ts](feature.config.ts) declares `protocol: 'v3'`, so product traffic crosses the boundary on session keys agreed over the wire, with no key-provisioning story (v4's pre-shared key is the security demo's territory).

## Contract

The feature owns all state; the host commands, the feature confirms with echo events. Declared in [clock.contract.ts](clock.contract.ts) (referenced by [feature.config.ts](feature.config.ts)).

| accepted (host → feature)           | emitted (feature → host)                                                                           |
| ----------------------------------- | -------------------------------------------------------------------------------------------------- |
| `get-time`                          | `tick` `{epochMs, iso, timezone, locale, format, formatted}` @ 1 Hz                                |
| `set-format` `{format}`             | `time`: same snapshot, answers `get-time`                                                          |
| `set-timezone` `{timezone}`         | `format-changed` `{format, cause: 'user'\|'host'\|'alarm'}`                                        |
| `set-locale` `{locale}`             | `timezone-changed` `{timezone}`                                                                    |
| `set-alarm` `{at: 'HH:mm', label?}` | `locale-changed` `{locale}`                                                                        |
| `clear-alarm` `{id}`                | `alarm-set` `{id, at, firesAtEpochMs}` · `alarm-fired` `{id, at, label?}` · `alarm-cleared` `{id}` |

Timezone = IANA id, locale = BCP-47, both applied via `Intl`. Alarms are multiple, one-shot, in-memory.

The contract carries `version: 0.3.0` (gated for compatibility at the handshake). `get-time` doubles as a **correlated request**: a host calling `request('get-time')` gets the snapshot back directly, while plain listeners still observe the `time` echo. Armed alarms report as **dirty state** (`setDirty`), so a host proposing a polite close can see unsaved work first. The config declares all four display modes: `embedded` (default, fills the container), `dialog` (420×420 inner box), `popup` (480×480), and `standalone`.

## Layout

| File                           | Role                                                             |
| ------------------------------ | ---------------------------------------------------------------- |
| `clock.contract.ts`            | The feature contract (accepted commands, emitted events)         |
| `feature.config.ts`            | Feature identity + contract pointer for the `hf` CLI             |
| `hf-dev.config.ts`             | Dev-server config (serves the built app from the workspace dist) |
| `src/hyperfrontend.feature.ts` | Host integration: `createFeature` + `wireClockContract`          |
| `src/feature/`                 | Contract-to-store wiring (unit-tested, DI-friendly)              |
| `src/physics/`                 | Framework-agnostic coin physics (drag, momentum, snap, flips)    |
| `src/time/` · `src/alarms/`    | `Intl` time math and the one-shot alarm engine                   |
| `src/components/`              | The CSS-3D coin, analog and digital faces                        |

## Working on it

```bash
# npm install in this directory
npm run hf -- run demo-clock:install
# vite build --watch + dev servers (dev host on :4280)
npm run hf -- run-many -t dev -p demo-clock
# vue-tsc
npm run hf -- run-many -t typecheck -p demo-clock
# type-check + vite build → dist/apps/demos/clock/app/
npm run hf -- run-many -t build -p demo-clock
# hf build → self-contained shell tarball in dist/apps/demos/clock/shell/
npm run hf -- run-many -t pack-shell -p demo-clock
```

To see the full host↔hostee wiring locally before any deploy: run `npm run hf -- run-many -t dev -p demo-clock`
(serves the built app at `http://localhost:4280/`) alongside the docs-site's `npm run dev`. The
docs-site's committed `.env.development` points its embeds at that port, while production builds
keep the deployed origin.

## SDK workarounds: none

The demo consumes `@hyperfrontend/features@0.7.1` with no workarounds. The 0.1.0-era scaffolding (hand-rolled dev host, `SharedArrayBuffer` stub, dev-server launcher script, external shell compiler) is gone (`hf dev` and `hf build` are the real dev loop), and the 0.3.0-era published-package gaps shipped fixed in `features@0.4.0`/`builder@0.1.3`: `hf build` runs in a fresh install with no extra devDependencies, the generated handle types `request`/`handle`/`isDirty` so typed hosts need no casts, and [feature.config.ts](feature.config.ts) authors its extended keys through `defineConfig` directly.
