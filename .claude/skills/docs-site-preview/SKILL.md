---
name: docs-site-preview
description: Serve apps/docs-site locally for a person to review in a browser with its live parts working — the pipeline page's runs, the downloads and size figures, the embedded demos — which a plain `npm run start` or `next dev` draws empty. Use when asked to run, load, preview or show the docs site, to let someone inspect a docs-site change before it is committed, or when a local page says the run state or statistics could not be read, or a demo never connects.
---

# Docs Site Preview

## Paths

| Role                        | Where                                                              |
| --------------------------- | ------------------------------------------------------------------ |
| Preview server              | `apps/docs-site/scripts/preview.mjs` (`npm run preview`)           |
| Service origins + overrides | `apps/docs-site/src/lib/site.ts`                                   |
| Demo URLs in dev            | `apps/docs-site/.env.development`, `src/lib/demo-manifest.ts`      |
| Demo dev servers            | `koi-pond-demo` skill; `apps/demos/{clock,heartbeat}/project.json` |

## What a plain local server cannot load

| Page                               | Why                                                           | Preview does                           |
| ---------------------------------- | ------------------------------------------------------------- | -------------------------------------- |
| `/docs/contributing/pipeline/`     | run state answers browsers on the deployed site's origin only | relays it same-origin under `/__runs`  |
| `/docs/downloads/`, `/docs/sizes/` | statistics service, same rule                                 | relays it same-origin under `/__stats` |
| `/demos/`, landing showcase        | deployed demos let only the deployed site frame them          | `--demos` relays each on its dev port  |

## Run

```bash
cd apps/docs-site
npm run preview              # site + services at http://localhost:3200/
npm run preview -- --demos   # + deployed demos on 4280 (clock), 4281 (heartbeat), 4282 (koi pond)
```

- Run it in the background; ready once the log prints `Ready`. First load of a page compiles it (slow once).
- Hand over `http://localhost:3200/<path>`. **Never 3201**: that is the dev server alone, with no services.
- Edits to READMEs, `ARCHITECTURE.md` files and the root documents reload live. A guide needs `npm run generate:guides`, and a JSDoc change needs `npm run generate`, which rebuilds every library's API reference. Stop the preview when the review ends.
- `PREVIEW_PORT=3300` moves the pair to 3300/3301.

**A demo's local changes:** omit `--demos` and serve that demo on its port instead.

```bash
npx hf run-many -t dev -p demo-clock             # 4280
npx hf run-many -t dev -p demo-heartbeat         # 4281
npx hf run-many -t dev-hosted -p demo-koi-pond   # 4282
```

## Check before handing over

```bash
curl -s -o /dev/null -w '%{http_code}\n' 'http://localhost:3200/__runs/v1/hyperfrontend/runs?limit=1'   # 200
curl -s -o /dev/null -w '%{http_code}\n' 'http://localhost:3200/__stats/v1/packages'                    # 200
```

To look at a page, drive headless Chromium with the root `playwright-core`
(`createRequire('/workspaces/hyperfrontend/package.json')('playwright-core')`) at widths 1440 and 390.

## Gotchas

- **Dev server only.** `NEXT_PUBLIC_*` origins are inlined at build, so an existing `npm run build` output cannot be pointed at the relays.
- One `next dev` per checkout: stop any other before starting.
- Relays show what is **deployed**. Local changes to `apps/run-state` or `apps/statistics` need that service run locally and its origin variable set (their READMEs).
- Codespace: forward 3200 (and 4280–4282 with `--demos`). In a browser-tab Codespace each forwarded port is its own origin, so demos stay blank; use VS Code desktop. **Never make a forwarded port public** for this.
- **Never widen a production allowlist** (`RUN_STATE_ALLOWED_ORIGINS`, a demo's `frame-ancestors`) to make a local page work.
- Keep the relays as they are: loopback only, `GET`/`HEAD` only, origins fixed in the script. No upstream taken from a request.

## Checklist

- [ ] Preview running in the background, both `curl` checks 200
- [ ] Changed page viewed at 1440 and 390 before handing over
- [ ] Link given on port 3200, with the page's path
- [ ] Preview stopped once the review ends
