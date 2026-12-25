# Statistics service

Serves the npm download history of every published hyperfrontend package, the size report of each published version, and the badges of each package and of the repository. It collects the daily counts and each package's manifest from npm and the repository's stars, licence and contributors from its host on schedules, takes the size reports the pipeline uploads, keeps all of it on a volume, holds it in memory, and answers the routes the documentation site and the READMEs read.

It is a service on [`@hyperfrontend/server`](../../libs/server/README.md), built by the [`service`](../../libs/workspace/src/executors/service/README.md) executor into one file that runs with `node` alone, and deployed to Railway by the pipeline. It collects on the kernel's schedule, checks the shape of npm's answers with [`@hyperfrontend/json-utils`](../../libs/utils/json/README.md), waits between two requests with `sleep` of [`@hyperfrontend/time-utils`](../../libs/utils/time/README.md), and names its log levels after [`@hyperfrontend/logging`](../../libs/logging/README.md).

## What it answers

| Request                                          | Answer                                                                                             |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| `GET /v1/downloads`                              | The whole history: every tracked package npm knows, with one count for each day                    |
| `GET /v1/downloads?since=2026-11-17`             | The same, holding only that day and the days after it; `400` when it is not a real day             |
| `GET /v1/packages`                               | Every tracked package's facts and month of downloads, and the repository's                         |
| `GET /v1/badges/{scope}/{name}/{badge}.svg`      | One package badge: `version`, `downloads`, `license`, `node`, `tree-shaking`, `size` or `unpacked` |
| `GET /v1/repository/badges/{badge}.svg`          | One badge of the repository: `stars`, `contributors` or `license`                                  |
| `GET /v1/sizes/{scope}/{name}`                   | `{ schema: 1, versions }`: every version a report or a failure is held for, newest first           |
| `GET /v1/sizes/{scope}/{name}/{version}`         | The version's report as it was received, once npm's tarball confirms it; `404` before              |
| `PUT /v1/sizes/{scope}/{name}/{version}`         | Stores a size report; only a workload granted `sizes:write`                                        |
| `PUT /v1/sizes/{scope}/{name}/{version}/failure` | Records that the analyser of a format cannot measure the version; the same grant                   |
| `GET /healthz`                                   | `ok`, from the moment the service listens                                                          |
| `GET /readyz`                                    | `200` once its store is open and read, which is before it listens                                  |

On a volume that holds no history yet, the history route answers `503` with a `Retry-After` header until the first collection has finished, which takes a minute or two. An answer may be reused for five minutes. Responses carry the CORS grant for the origins the environment lists and for no other. The history, the package list and a package's size list are counted per client address, an IPv6 address by its first 64 bits; past `STATISTICS_READS_PER_MINUTE` they answer `429` with a `Retry-After` header. A version's report is counted apart, against `STATISTICS_REPORT_READS_PER_MINUTE`.

A badge is drawn from what the service holds, in the flat-square look of [`@hyperfrontend/badges`](../../libs/badges/README.md), and is counted against no one: behind an image proxy every reader shares a few addresses. Its query may be empty or `theme=dark` and nothing else, which answers `400`; a package the settings do not track, or a badge of no such name, answers `404` with no image. An image carries a weak entity tag, `X-Content-Type-Options: nosniff`, a content security policy that runs no script, and may be reused for five minutes, a minute while it shows `pending`. The size badge shows the headline of the package's newest verified report, and `pending` until one is held: what importing one entry costs minified, from its smallest entry that holds code to its largest, such as `size: 715 B–327 kB`, one figure for a package of one such entry, and the packed size, labelled `packed`, for a package with no ESM entry. A report of the analyser's format 1 headed a package with its root entry alone, and still draws one figure until its version is measured again.

```json
{
  "version": 1,
  "frontier": "2026-11-23",
  "collectedAt": "2026-11-24T19:11:51.779Z",
  "revalidationDays": 7,
  "packages": [
    {
      "package": "@hyperfrontend/features",
      "created": "2026-06-28",
      "total": 8697,
      "days": [{ "day": "2026-11-23", "downloads": 257 }]
    }
  ]
}
```

`frontier` is the newest day npm has finished counting. `total` sums every day the package has, whatever `since` asked for: a reader that holds older days of its own compares it with its own sum, and asks for the whole history when the two differ. `revalidationDays` tells a reader that keeps older days of its own how many of the most recent ones to replace.

## How it collects

Once an hour it asks npm which day it has most recently counted: one request. When that day is new, it reads every package's history again, whole, one request at a time with a second between them. It reads the whole history and not only the new day because npm reports a day it has not processed yet as zero and fills it in later, sometimes more than a week later. A collection is given thirty minutes. One that fails, or runs out of that time, is logged and leaves the held history as it was; the next turn tries again.

The packages it tracks are the `immutable.packages` list of [`service.config.ts`](service.config.ts), which the `workspace/statistics-packages` lint rule holds to the workspace's publishable libraries. A package npm does not know yet is reported as pending and asked about again on the next turn.

Once an hour it also reads, one request at a time with the same gap, each package's newest manifest from npm, and the package's whole document once for each version npm publishes, for the time each version was published; a package npm does not know keeps no facts and its badges show `pending`. And once an hour it asks the repository's host, through the adapter of that host, for the repository's stars and licence and for the contributors `.all-contributorsrc` lists, with the entity tags of the previous answers. With `STATISTICS_REPOSITORY_TOKEN` an unchanged answer costs nothing of the host's allowance; without it every request spends one of the allowance the service's address shares, and a refusal for the rate is written as `kind=rate-limited` and keeps the values held. The repository is `immutable.repository` of the settings, and `immutable.upstream` says where npm and the host answer.

## How it takes size reports

The pipeline measures each published version with its analyser and uploads the report, `{ schema: 1, subject, measuredWith, headline, files, entries, unfollowed }` as `@hyperfrontend/badges/size-report` defines it. A write needs a workload token of an issuer the `issuers` of the settings name, of the repository they name, whose ref and pipeline definition equal a grant's pins exactly; without one it answers `401` or `403` before a byte of its body is read. A report is read up to 8 MiB (`413` past it), checked against its shape, its bounds and the analyser's format the service knows (`422`, `422 format-unknown` above it), and held to the package and version its path names. Against what is held for the version it answers:

| Held for the version                                                             | A report of the format |
| -------------------------------------------------------------------------------- | ---------------------- |
| nothing, a failure of the format or an older one, or a report of an older format | `201`, stored          |
| an unverified or refused report of the format that measured another tarball      | `201`, replaces it     |
| the same bytes                                                                   | `200`, nothing changes |
| other bytes of the format, otherwise                                             | `409 report-differs`   |
| anything of a newer format                                                       | `409 report-older`     |

A stored report is kept as a blob under its SHA-256, and the service then asks npm once for the version: the same integrity verifies it, another refuses it, and a version npm does not know yet leaves it unverified until the hourly facts turn asks again. Only a verified report is served, and the newest verified one draws the size badge. A failure record, `{ schema: 1, format, reason, detail }`, is stored only for a version npm knows (`409 version-unknown`, `503 npm-unreachable` when npm does not answer), over anything but a verified report of its format or anything of a newer format. A replaced report's blob is removed, and every write and verification is in the audit log.

## What it keeps

Everything it collects is kept in one SQLite file, `statistics.db` in the data directory, which is a volume that outlives every deploy; the store needs the SQLite engine Node.js ships from version 24. Each package's history is one document of its own, written after a collection that changed it and holding at most the package's newest 3,650 days, about half of what one document may weigh. Each package's facts are a document, and the repository's are one more. Each version's size entry is a document, its report a blob in `blobs/` beside the store; the hourly facts turn writes how many bytes the blobs take as `blobs=`. At boot the service reads every document into memory before it listens, so it answers the history it held at once and asks nothing outside to become ready.

## Environment

| Variable                             | Default  | What it sets                                                                                                                                                                                                                |
| ------------------------------------ | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `STATISTICS_ALLOWED_ORIGINS`         | required | The origins a browser may read the service from, separated by commas; an entry such as `https://docs-site-*-hyperfrontend.vercel.app` grants every origin whose first label the `*` completes                               |
| `STATISTICS_DATA_DIR`                | required | The directory its store lives in, an absolute path: a volume the deployment mounts                                                                                                                                          |
| `PORT`                               | `8080`   | The port it listens on                                                                                                                                                                                                      |
| `HOST`                               | `::`     | The interface it listens on; `::` takes IPv6 and IPv4                                                                                                                                                                       |
| `STATISTICS_TRUSTED_PROXY_HOPS`      | `0`      | How many forwarded entries of a request it believes when it takes the client's address; `2` behind Railway's edge                                                                                                           |
| `STATISTICS_GATEWAY_KEY`             | unset    | The key the gateway in front of it sends under `X-Gateway-Key`, 32 to 512 visible characters: a request that presents it is read one forwarded entry back, any other at `STATISTICS_TRUSTED_PROXY_HOPS` and served the same |
| `STATISTICS_READS_PER_MINUTE`        | `600`    | How many reads of the history, the package list and the size lists one address may make a minute                                                                                                                            |
| `STATISTICS_REPORT_READS_PER_MINUTE` | `60`     | How many size reports one address may read a minute                                                                                                                                                                         |
| `STATISTICS_REPOSITORY_TOKEN`        | none     | A token that reads public repositories, asked with by the repository's adapter                                                                                                                                              |
| `STATISTICS_COLLECT_EVERY`           | `1h`     | The time between two turns of each schedule, such as `30m`                                                                                                                                                                  |
| `STATISTICS_REQUEST_GAP`             | `1s`     | The pause between two requests to npm or to the host, a courtesy to a public API, `1h` at most; keep it in production                                                                                                       |
| `STATISTICS_LOG_LEVEL`               | `log`    | How much it writes of its own: `log` writes a collection that brought something new and one that failed; `info` adds the turns that found nothing new                                                                       |

Started without a variable it requires, or with a malformed one, the service names the variable, starts nothing and exits with code 78.

## Running it

```bash
mkdir -p tmp/statistics
STATISTICS_ALLOWED_ORIGINS=http://localhost:3000 STATISTICS_DATA_DIR="$PWD/tmp/statistics" npx hf run service-statistics:dev
```

That runs it from its sources and collects from npm and GitHub for real. To build it and run the build:

```bash
npx hf run service-statistics:build
STATISTICS_ALLOWED_ORIGINS=http://localhost:3000 STATISTICS_DATA_DIR="$PWD/tmp/statistics" node dist/apps/statistics/main.cjs
```

Beside the runner's own lines it writes one line for each turn of its schedules, `collect`, `facts` and `repository`, on standard output, as the event of the turn: one for each that brought something new, one for each that failed, which reads `outcome=failed` with its `kind`, and one for a turn a stop cut short, which reads `outcome=stopped`. With `STATISTICS_LOG_LEVEL=info` it also writes the hourly turns that found nothing new:

```text
started port=8080 release=6e600618...
turn schedule=collect outcome=completed ms=52318 failures=0 result=collected frontier=2026-11-23 packages=23 pending=0 requests=48
turn schedule=collect outcome=completed ms=184 failures=0 since=3652321 result=unchanged frontier=2026-11-23 packages=23 pending=0 requests=1
turn schedule=facts outcome=completed ms=24711 failures=0 requests=26 result=changed packages=24 unknown=0 verified=1 blobs=48574
turn schedule=repository outcome=completed ms=402 failures=0 requests=1 result=rate-limited kind=rate-limited
```

To point a local documentation site at it, set `NEXT_PUBLIC_STATISTICS_ORIGIN=http://localhost:8080` for the site. The specs never reach npm or GitHub: they drive the whole service through the runner against fakes of both, on stores in memory.

```bash
npx hf run service-statistics:test
CI=1 npx hf run service-statistics:e2e
```

The second builds the service sealed with a stand-in issuer and fakes of npm and GitHub on the loopback interface, runs the build under plain Node.js on a data directory of its own, uploads a report and reads every route and badge back, stops it with `SIGTERM` and starts it again on the same directory.

## Deployment

The service is declared in [`.railway/railway.ts`](../../.railway/railway.ts) and named by `metadata.deploy` in [`project.json`](project.json). On `main` the pipeline deploys it after its own tasks have passed, whenever a change can alter its build. Railway's edge stands two forwarded hops in front of it, so `STATISTICS_TRUSTED_PROXY_HOPS` is 2 there; the gateway reaches it on the private network at `statistics.railway.internal` and writes one forwarded entry, the client it read, so `STATISTICS_GATEWAY_KEY` is the gateway's `GATEWAY_KEY_STATISTICS`, referenced. Railway starts it with `node dist/apps/statistics/main.cjs`, so a terminate signal reaches the process: it ends the turns in flight, then finishes the requests in flight for up to 10 seconds, closes its store, and exits. That is inside the 15 seconds the runner gives a stop while the turns unwind in under 5. Its data directory is a volume, which Railway mounts on one deployment at a time: each deploy stops the old process before the new one starts, so the service has no origin from the moment the old one leaves rotation until the new one answers its readiness probe, which waits on the store alone. A badge whose cached copy expires inside that gap is broken until it is asked for again.
