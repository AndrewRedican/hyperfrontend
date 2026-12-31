---
name: docs-site-preview
description: Serve apps/docs-site locally for a person to review in a browser with its live parts working — the pipeline page's runs, the downloads and size figures, the embedded demos — which a plain `npm run start` or `next dev` draws empty; as the dev server, or as a production-like static export built for the review. Use when asked to run, load, preview or show the docs site, to review the built site as production serves it, to let someone inspect a docs-site change before it is committed, to run several reviews side by side, or when a local page says the run state or statistics could not be read, or a demo never connects.
---

# Docs Site Preview

## Paths

| Role                          | Where                                                                               |
| ----------------------------- | ----------------------------------------------------------------------------------- |
| Review command                | `apps/docs-site/scripts/preview.ts` (`npm run preview`)                             |
| Its servers                   | `apps/docs-site/scripts/preview-servers.ts`                                         |
| Ports, relays, site variables | `apps/docs-site/src/lib/site-preview/review-plan.ts`                                |
| Service origins               | `apps/docs-site/src/lib/site.ts`                                                    |
| Demo origins and local ports  | `apps/docs-site/src/lib/demo-origins.ts` (the demo manifest reads it)               |
| Edge headers served           | `apps/docs-site/src/lib/edge-headers.ts`, read back by `site-preview/edge-rules.ts` |
| Exports and running records   | `tmp/docs-preview/<name>/out/`, `tmp/docs-preview/running/<name>.json`              |

## What a plain local server cannot load

| Page                               | Why                                                           | A review does                                                              |
| ---------------------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `/docs/contributing/pipeline/`     | run state answers browsers on the deployed site's origin only | relays it same-origin under `/__runs`                                      |
| `/docs/downloads/`, `/docs/sizes/` | statistics service, same rule                                 | relays it same-origin under `/__stats`                                     |
| `/demos/`, landing showcase        | deployed demos let only the deployed site frame them          | `--demos` relays each on a port of the review's                            |
| Feedback controls on every page    | submissions are writes, never sent to production              | relays `/__feedback`; a send fails with 405 unless `--upstream=feedback=…` |

## Run

From `apps/docs-site`, in the background:

```bash
npm run preview                                   # dev server, live reload: http://localhost:3200/
npm run preview -- --demos                        # + every deployed demo relayed
npm run preview -- --built --demos                # production-like: a static export built and served as the edge serves it
npm run preview -- --built --demos --reuse        # serve that export again without rebuilding
npm run preview -- list                           # the reviews running: name, mode, URL, ports, process
npm run preview -- stop <name>                    # stop one review, by its name
```

| Option                     | Effect                                                                                                                                                                                                                                                                                                           |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--port=N`                 | The port a reviewer opens; `PREVIEW_PORT` does the same. Default 3200                                                                                                                                                                                                                                            |
| `--name=<name>`            | What `list` shows and `stop` takes. Default: the port                                                                                                                                                                                                                                                            |
| `--built`                  | `next build` to `tmp/docs-preview/<name>/out/` with the review's variables, then serve that export                                                                                                                                                                                                               |
| `--demos`                  | Relay the deployed demos; without it, each demo is embedded from its `localPort` in `demo-origins.ts`                                                                                                                                                                                                            |
| `--reuse`                  | With `--built`: serve the export built before, refused unless it was built for the same ports and demos                                                                                                                                                                                                          |
| `--upstream=<svc>=<url>`   | Relay `runs`, `stats` or `feedback` from a service on this machine (`http://127.0.0.1:…` only), writes included                                                                                                                                                                                                  |
| `--analytics-test-id=<id>` | With `--built`: build GA in with a `G-HFTEST…` test ID (`/^G-HFTEST[0-9A-Z]{0,8}$/`, anything else refused), for consent checks in a browser whose harness aborts collection. Ads and verification stay silenced; `list` shows the review as `test-measured`; `--reuse` never mixes it with an unmeasured export |

- Ready when the log prints `Review <name> at …`. A dev review compiles a page on its first load, which is slow once. A built review builds first, which takes minutes.
- Hand over `http://localhost:<port>/<path>`. **Never `<port>+1`**: that is the dev server alone, with no services.
- Stop your own review with `stop <name>` (or by stopping the background task) once the review ends. **Never stop a review you did not start**: `list` shows whose is whose by name.

## Ports

| Port        | Serves                                                       |
| ----------- | ------------------------------------------------------------ |
| N           | the site and the `/__runs`, `/__stats`, `/__feedback` relays |
| N+1         | `next dev` behind it (dev review only)                       |
| N+2, N+3, … | one per live demo, in `DEMO_ORIGINS` order, with `--demos`   |

Give each concurrent review its own hundred (3200, 3300, 3400). A review refuses a name or a port another running review holds, and names that review.

## Built review: what it is, what it is not

- Static export, the same `output: 'export'` a deployment builds, served with the export's `_headers` applied as the edge applies them. A page answers at both its addresses; anything else gets `404.html` with status 404. `NEXT_PUBLIC_SITE_URL` is the review's origin, so canonical links, the sitemap and `llms.txt` name the review instead of production. External links stay as written.
- Only `next build` runs. The docs generation writes shared outputs (`.generated/`, `public/`), so a review consumes what was last generated and never regenerates. Run `npm run generate` (and `copy-media`, `generate-article-cards`) first when the content changed; the build refuses with the missing path if one was never generated.
- Not a deployment build: no download refresh, no launch-film encode, no release-limit check. The `next build` itself is the deployment's.
- Build intermediates live in the shared `.next/`, and `next build` gives up at once when another build holds it. Reviews take turns (`tmp/docs-preview/build.lock`): a second review's build waits for the first. A build started outside a review (`npm run build`) is not in the turn, so a review then fails with `Another next build process is already running`; start it again once that build ends.
- One **dev** review per checkout: `next dev` locks `.next/dev/`. Built reviews run beside it and beside each other; a build leaves `.next/dev/` alone.

## Check before handing over

```bash
curl -s -o /dev/null -w '%{http_code}\n' "http://localhost:$PORT/__runs/v1/hyperfrontend/runs?limit=1"   # 200
curl -s -o /dev/null -w '%{http_code}\n' "http://localhost:$PORT/__stats/v1/packages"                    # 200
# built review, against what production must answer:
NEXT_PUBLIC_SITE_URL=http://localhost:$PORT npm run check-deployment -- http://localhost:$PORT
```

`check-deployment` against a built review fails only its plain-HTTP redirect check: a review is plain HTTP, and production redirects it to HTTPS. `--shots=<dir>` takes pictures at 1440 and 390 through `tool-media:shot`. Otherwise drive headless Chromium with the root `playwright-core` (`createRequire('/workspaces/hyperfrontend/package.json')('playwright-core')`) at widths 1440 and 390.

With `--analytics-test-id`, GA4 holds hits for about five seconds before it sends them. A check that reads the network sooner sees hits as missing.

## Safety rules

- Relays listen on loopback only. A deployed origin is sent `GET`/`HEAD` only. Upstreams come from `site.ts` and `demo-origins.ts`; the shell's `NEXT_PUBLIC_*` origins are cleared before they are read. A request never picks the upstream.
- Writes reach only an `--upstream` on this machine. Test feedback or other submissions against a local service or fixture, **never production**.
- Every review clears `NEXT_PUBLIC_GA_MEASUREMENT_ID`, `NEXT_PUBLIC_GOOGLE_ADS_ID` and `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION`. The variables a review uses win over any `.env*` file, so no review build carries measurement, except a `G-HFTEST` test ID asked for with `--analytics-test-id`.
- **Never widen a production allowlist** (`RUN_STATE_ALLOWED_ORIGINS`, a demo's `frame-ancestors`) to make a local page work.
- Codespace: forward the review's ports. A browser-tab Codespace gives each forwarded port its own origin, so demos stay blank; use VS Code desktop. **Never make a forwarded port public** for this.

## A demo's or a service's local changes

Omit `--demos`, then serve the demo on its `localPort`:

```bash
npx hf run-many -t dev -p demo-clock             # 4280
npx hf run-many -t dev -p demo-heartbeat         # 4281
npx hf run-many -t dev-hosted -p demo-koi-pond   # 4282
```

Run `apps/run-state` or `apps/statistics` locally (their READMEs) and pass `--upstream=runs=http://127.0.0.1:<port>` or `--upstream=stats=…`.

`apps/feedback` answers only its gateway, by `X-Gateway-Key`, so `--upstream=feedback=…` names a local gateway that routes to it, not the service itself. `next dev` alone keeps feedback off: `.env.development` blanks `NEXT_PUBLIC_FEEDBACK_ORIGIN`.

A new browser-read service is one row in `SERVICE_ROUTES` of `scripts/preview.ts`, and its origin constant in `site.ts`. A new live demo is one entry in `demo-origins.ts`; the review derives its relay from there.

## Checklist

- [ ] Review running in the background under a name, both `curl` checks 200
- [ ] Built review for anything production-shaped: export, headers, canonical links, 404, demos
- [ ] Changed page viewed at 1440 and 390 before handing over
- [ ] Link given on the review's port, with the page's path
- [ ] Own review stopped by name once the review ends; nobody else's touched
