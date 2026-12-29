# Artifact host service

Holds released packages by the digest of their manifests. A release is one upload of an npm package tarball whose `hf-release.json` lists every file it carries: a CI workload publishes it, the host verifies it as npm would install it, stores every file, the manifest and the tarball by their SHA-256, and serves them by the release's digest, by name and version, and by range. Nothing is deleted; a version is withdrawn by a reviewed change of the settings.

It is a service on [`@hyperfrontend/server`](../../libs/server/README.md), built by the [`service`](../../libs/workspace/src/executors/service/README.md) executor into one file that runs with `node` alone. It keeps its documents in one SQLite file and its blobs in a directory beside it, on a volume, which puts its floor at Node.js 24. It selects by range with `@hyperfrontend/versioning/semver`, held to the ranges on which that code and npm choose the same version.

## Who may publish and read

A publisher is a job of a CI host, proved by a workload token of the host's issuer whose claims equal every pin of a grant, or a service key. A name exists only in the settings, under its tenant, with the package its releases must carry, who may publish it, who may read its private releases and which versions are withdrawn: the `immutable` section of [`service.config.ts`](service.config.ts), fixed when the service is built. A workload token publishes one release. Every check of a publish but the body's runs before a byte of the body is read.

A public release is read by anyone. A private one is read by a caller of its tenant that its name lists. Every read answers one `404` for what is missing, what is hidden and a caller who may not see it. A refused request answers `{ "schema": 1, "code": ..., "member": ... }`, whose member names a part of the request and never a value from it.

## At the edge

The service stands at the platform's edge with no gateway in front, so it carries a gateway's defences itself. A client the shield excludes is refused with 403. An address past its requests a minute is refused with 429 and reported to the shield. A scanner's path trips the wire. And the body of every answer is counted twice. One address that has been sent its budget for the UTC day is refused with 429 `bandwidth-exhausted` until the day ends, and reported to the shield. Once the last sixty minutes of the whole service hold its budget, every request is refused with 503 `egress-budget`, and the first refusal writes one line, `failure code=egress-budget`. Both refusals carry a `Retry-After`, and neither meets the probes or a publish that carries a credential. Both counts are kept in the service's store, so a deploy does not forgive them.

Each request writes one line, which names the client's address, the release a read or a publish was for, and the publisher of a publish. The log store keeps those lines for a week; the record of every publish, accepted or refused, stays in the service's own database.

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

| Variable                              | Default     | What it sets                                                                                |
| ------------------------------------- | ----------- | ------------------------------------------------------------------------------------------- |
| `ARTIFACT_HOST_DATA_DIR`              | required    | The absolute path of the directory that holds `artifact-host.db` and `blobs/`: a volume     |
| `PORT`                                | `8080`      | The port it listens on                                                                      |
| `HOST`                                | `::`        | The interface it listens on; `::` takes IPv6 and IPv4                                       |
| `ARTIFACT_HOST_TRUSTED_PROXY_HOPS`    | `0`         | How many proxies stand in front of it; requests are counted by the client address it yields |
| `ARTIFACT_HOST_REQUESTS_PER_MINUTE`   | `600`       | How many requests one address may make a minute                                             |
| `ARTIFACT_HOST_BYTES_PER_HOUR`        | `134217728` | How many bytes of answers it may send in any sixty minutes, up to 999,999,999               |
| `ARTIFACT_HOST_ADDRESS_BYTES_PER_DAY` | `33554432`  | How many bytes of answers one address may be sent in a UTC day, up to 999,999,999           |
| `SHIELD_ORIGIN`, `SHIELD_KEY`         | none        | The shield it reports refusals and tripped wires to and reads exclusions from; set together |
| `LOGS_ORIGIN`, `LOGS_KEY`             | none        | The log store its lines are sent to, beside standard output; set together                   |

A service key of the settings adds one required variable, the one the key names, for its secret of at least 32 characters; the deployed settings hold none. Started without a variable it requires, or with a malformed one, the service names the variable, starts nothing and exits with code 78.

## Running it

The specs drive the whole service through the runner, on memory stores and with a stand-in issuer:

```bash
npx hf run service-artifact-host:test
```

A built service starts with `node dist/apps/artifact-host/main.cjs`. The end-to-end suite packs the demo shells first, builds the same sources sealed with a stand-in issuer whose key set it serves on the loopback interface, publishes the shells, reads them back by digest, by name and version and by range, stops the service with `SIGTERM` and starts it again on the same data:

```bash
npx hf run-many -t e2e -p service-artifact-host
```

It also runs the two scripts described under [Publishing the shells](#publishing-the-shells): the one that publishes against the built service and against a stand-in for the host, and the one that gathers the packed tarballs on temporary directories.

## Deployment

The service is declared in [`.railway/railway.ts`](../../.railway/railway.ts), with a volume mounted at `/data` that `ARTIFACT_HOST_DATA_DIR` names, and named by `metadata.deploy` in [`project.json`](project.json). On `main` the pipeline deploys it after its own tasks have passed, whenever a change can alter its build. Railway starts it with `node dist/apps/artifact-host/main.cjs`, so a terminate signal reaches the process, which finishes the requests in flight and closes its stores before it exits. It runs as one replica, since its SQLite file, its blob directory and its one publish at a time belong to one process. It holds its public name itself, added on Railway by hand since a custom domain cannot be declared in the file, and Railway's edge stands two forwarded hops in front of it, so `ARTIFACT_HOST_TRUSTED_PROXY_HOPS` is 2 there. The shield writes its IPv4 exclusions into the service's edge rules.

## Publishing the shells

The docs site installs the shell of each demo it embeds by its URL on the host, and its lock pins each one's integrity. The [main workflow](../../.github/workflows/README.md) releases them in two jobs. `shells` packs each demo's shell from the pushed commit and gathers the tarballs, with no permission to ask a token:

```bash
npx hf run-many -t pack-shells -p service-artifact-host
```

`artifact-host` then runs [`scripts/publish-shells.mjs`](scripts/publish-shells.mjs) on those tarballs once every leg has passed, and runs nothing else. It declares the GitHub environment `artifact-host`, which the one grant of the settings pins, so no other job's token publishes. The script reads each release as anyone does. A version the host holds is left as it is, and the line says whether the run packed the same bytes; a version it lacks is uploaded under a workload token of its own, sent again after a reset or a 502, 503 or 504, and read back through the public name to compare it byte for byte with the one sent. A run that releases nothing asks no token. What the script reads from the disk leaves the machine only checked: it sends to the host's own origin or a loopback address and to no other, and only a tarball whose `package.json` names the package and the version its file name spells and which carries the release's manifest.

A release keeps the first tarball it was uploaded with, so a shell reaches the docs site in two merges:

1. Raise the `version` in the demo's `feature.config.ts`. Once that is merged, the main run publishes the release.
2. With the release on the host, name it in `apps/docs-site`, which writes the URL and its integrity into the manifest and the lock:

   ```bash
   npm install https://artifacts.hyperfrontend.dev/v1/hyperfrontend/releases/demo-clock-shell/0.4.0/tarball
   ```

A demo whose sources change without a raised version releases nothing: the job says the host holds the version with another tarball, and the docs site keeps the one it pinned. The host's volume holds the only copy of a release's tarball.
