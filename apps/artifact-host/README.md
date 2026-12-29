# Artifact host service

Holds released packages by the digest of their manifests. A release is one upload of an npm package tarball whose `hf-release.json` lists every file it carries: a CI workload publishes it, the host verifies it as npm would install it, stores every file, the manifest and the tarball by their SHA-256, and serves them by the release's digest, by name and version, and by range. Nothing is deleted; a version is withdrawn by a reviewed change of the settings.

It is a service on [`@hyperfrontend/server`](../../libs/server/README.md), built by the [`service`](../../libs/workspace/src/executors/service/README.md) executor into one file that runs with `node` alone. It keeps its documents in one SQLite file and its blobs in a directory beside it, on a volume, which puts its floor at Node.js 24. It selects by range with `@hyperfrontend/versioning/semver`, held to the ranges on which that code and npm choose the same version.

## Who may publish and read

A publisher is a job of a CI host, proved by a workload token of the host's issuer whose claims equal every pin of a grant, or a service key. A name exists only in the settings, under its tenant, with the package its releases must carry, who may publish it, who may read its private releases and which versions are withdrawn: the `immutable` section of [`service.config.ts`](service.config.ts), fixed when the service is built. A workload token publishes one release. Every check of a publish but the body's runs before a byte of the body is read.

A public release is read by anyone. A private one is read by a caller of its tenant that its name lists. Every read answers one `404` for what is missing, what is hidden and a caller who may not see it. A refused request answers `{ "schema": 1, "code": ..., "member": ... }`, whose member names a part of the request and never a value from it.

## At the edge

The service stands at the platform's edge with no gateway in front, so it carries a gateway's defences itself. A client the shield excludes is refused with 403. An address past its requests a minute is refused with 429 and reported to the shield. A scanner's path trips the wire. And the body of every answer is counted over a sliding hour: once the last sixty minutes hold the budget, every request is refused with 503 `egress-budget` and a `Retry-After`, the probes and a publish that carries a credential excepted, and the first refusal writes one line, `failure code=egress-budget`. The count lives in the process, so a deploy forgives it.

## Routes

Its public name is `artifacts.hyperfrontend.dev`. Every path in the table follows `/v1/{tenant}`.

| Request                                   | What it does                                                                    |
| ----------------------------------------- | ------------------------------------------------------------------------------- |
| `PUT /releases/{name}/{version}`          | Publishes the tarball in the body: `201` the first time, `200` for the same one |
| `GET /releases/{name}?after=`             | The releases of a name, newest first, 100 a page                                |
| `GET /releases/{name}/{version}/manifest` | The release's `hf-release.json`, its bytes                                      |
| `GET /releases/{name}/{version}/tarball`  | The tarball as it was first uploaded                                            |
| `GET /artifacts/{digest}/{path}`          | One file of the release whose manifest has this digest                          |
| `GET /select/{name}?range=`               | The highest version a range admits; a range naming a prerelease is refused      |

The manifest, the tarball and every file are kept a year, by anyone for a public release and by the caller alone for a private one, with a strong entity tag. A list and a selection are kept a minute. `GET /healthz` and `GET /readyz` answer the platform.

## Environment

| Variable                            | Default     | What it sets                                                                                |
| ----------------------------------- | ----------- | ------------------------------------------------------------------------------------------- |
| `ARTIFACT_HOST_DATA_DIR`            | required    | The absolute path of the directory that holds `artifact-host.db` and `blobs/`: a volume     |
| `PORT`                              | `8080`      | The port it listens on                                                                      |
| `HOST`                              | `::`        | The interface it listens on; `::` takes IPv6 and IPv4                                       |
| `ARTIFACT_HOST_TRUSTED_PROXY_HOPS`  | `0`         | How many proxies stand in front of it; requests are counted by the client address it yields |
| `ARTIFACT_HOST_REQUESTS_PER_MINUTE` | `600`       | How many requests one address may make a minute                                             |
| `ARTIFACT_HOST_BYTES_PER_HOUR`      | `134217728` | How many bytes of answers it may send in any sixty minutes, up to 999,999,999               |

A service key of the settings adds one required variable, the one the key names, for its secret of at least 32 characters; the deployed settings hold none. Started without a variable it requires, or with a malformed one, the service names the variable, starts nothing and exits with code 78.

## Running it

The specs drive the whole service through the runner, on memory stores and with a stand-in issuer:

```bash
npx hf run service-artifact-host:test
```

A built service starts with `node dist/apps/artifact-host/main.cjs`. The end-to-end suite builds the same sources sealed with a stand-in issuer whose key set it serves on the loopback interface, publishes the three shells the docs site vendors, reads them back by digest, by name and version and by range, stops the service with `SIGTERM` and starts it again on the same data:

```bash
npx hf run service-artifact-host:e2e
```

The second spec file of that suite runs the script of the main run's job, described below, against a stand-in for the host.

The `build-ci` target builds it a second time with [`service.ci.config.ts`](service.ci.config.ts), one key and no issuer. The docs site's `shells-through-host` target starts that build on a temporary directory before every build of the site, publishes each vendored shell to it and checks the installed copies against the manifests it serves.

## Deployment

The service is declared in [`.railway/railway.ts`](../../.railway/railway.ts), with a volume mounted at `/data` that `ARTIFACT_HOST_DATA_DIR` names, and named by `metadata.deploy` in [`project.json`](project.json). On `main` the pipeline deploys it after its own tasks have passed, whenever a change can alter its build. Railway starts it with `node dist/apps/artifact-host/main.cjs`, so a terminate signal reaches the process, which finishes the requests in flight and closes its stores before it exits. It runs as one replica, since its SQLite file, its blob directory and its one publish at a time belong to one process. It holds its public name itself, added on Railway by hand since a custom domain cannot be declared in the file, and Railway's edge stands two forwarded hops in front of it, so `ARTIFACT_HOST_TRUSTED_PROXY_HOPS` is 2 there. The shield writes its IPv4 exclusions into the service's edge rules.

## Publishing the shells

The `artifact-host` job of the [main workflow](../../.github/workflows/README.md) runs [`scripts/publish-shells.mjs`](scripts/publish-shells.mjs) once every leg has passed. The job declares the GitHub environment `artifact-host`, which the one grant of the settings pins, so no other job's token publishes. The script sends each shell tarball the docs site vendors under a workload token of its own, sends an upload again after a reset or a 502, 503 or 504, and reads each tarball back through the public name to compare it byte for byte with the one it sent. A release the host already holds answers 200, so a run that publishes nothing new passes.
