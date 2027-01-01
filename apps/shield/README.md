# Shield

Holds one list of excluded clients for every service. A service that catches a scanner, or a client that keeps going past a rate limit, reports the offence here; the shield decides by one policy, records every decision with its reason codes, and serves the list back to every service. The IPv4 exclusions also go to the edge of the public services, so an excluded client is refused before it reaches one. The service is private: it has no public domain, and the other services reach it over the private network.

It is a service on [`@hyperfrontend/server`](../../libs/server/README.md), built by the [`service`](../../libs/workspace/src/executors/service/README.md) executor into one file that runs with `node` alone. It keeps its decisions in one SQLite file on a volume, which puts its floor at Node.js 24. A service that cannot reach it keeps the last list it read, so the shield being down never takes a service down.

## Who calls it

Every caller has a key of its own, sent as `X-Api-Key`, and the callers are the `immutable` section of [`service.config.ts`](service.config.ts), fixed when the service is built. A consumer is a service that reads the list and reports offences: statistics, run-state, the artifact host, Forge, the gateway and feedback. Its offences are recorded under the name its key has there; nothing in the body says whose they are. The operator decides by hand. A caller whose key is not set is refused, and the service starts all the same, so it can be deployed before its keys exist.

A consumer connects with [`connectShield`](../../libs/server/src/shield/README.md), given `SHIELD_ORIGIN` and `SHIELD_KEY`: it asks for the list every 30 seconds with its ETag and sends each offence within a second.

| Request                                | Who      | What it does                                                                   |
| -------------------------------------- | -------- | ------------------------------------------------------------------------------ |
| `GET /v1/exclusions`                   | any      | The exclusions in force, with an ETag; 304 to a caller that holds them already |
| `GET /v1/reasons`                      | any      | Every reason code: the kernel's and the shield's own                           |
| `POST /v1/offences`                    | consumer | Decides on 1 to 100 offences: `{ "offences": [{ address, code, evidence }] }`  |
| `GET /v1/exclusions/<range>`           | operator | One range: its exclusion explained, its allowance and its history              |
| `PUT`, `DELETE /v1/exclusions/<range>` | operator | Excludes a range with reason codes, or lifts its exclusion                     |
| `GET /v1/allowances`                   | operator | Every allowance                                                                |
| `PUT`, `DELETE /v1/allowances/<range>` | operator | Allows a range, so that no offence excludes it, or withdraws the allowance     |
| `GET /v1/decisions`                    | operator | The record of every decision, newest first, 50 at a time                       |

A consumer may report 120 times a minute. The operator names a public range no wider than a /16 of IPv4 or a /32 of IPv6. `GET /healthz` and `GET /readyz` answer the platform.

## How it decides

The policy is the kernel's, described with the reason codes in the [shield module](../../libs/server/src/shield/README.md#reasons-and-the-policy): a scanner's request that nothing of ours could send excludes indefinitely, anything less certain gets a window that doubles on a repeat, and an exclusion never shrinks. Beside the kernel's codes, the shield knows the gateway's `scan.unknown-host`, a request for a host the gateway does not forward: dubious, so a window of a day. An address in a kin range, one our own traffic may come from, only ever gets a window. The kin ranges are the ones `kin` lists and GitHub's published ranges for its runners, hooks, API, web and git, read once a day and kept in the store between restarts. An exclusion whose window has ended is removed within a minute.

## The edge

Every minute, given a Railway token, the shield writes the IPv4 exclusions in force into the edge rules of each service `edge.targets` names in [`service.config.ts`](service.config.ts), the gateway, Forge, the artifact host and the demos, which are the services with a public address, through Railway's API. It takes at most two of a service's three rules, whose names begin with `shield:`, and leaves every other rule as it stands. When the exclusions do not all fit, the newest go first. A service whose rules already say the same is not written, and Railway is asked about a service only when the exclusions have changed or its rules were last read a quarter of an hour ago, so a rule changed by hand may stand that long. The shield makes at most `edge.callsPerHour` calls an hour, which is kept under the allowance of the token: a service the hour does not cover waits for a later turn, the one that waited longest first, and the turn's line fails and names it under `deferred`. A service whose rules cannot be written does not stop the others: the turn's line reads `turn schedule=edge outcome=failed` and names each such service under `failed` with the reason, as `failed="gateway:429,forge:ECONNRESET"`: the status Railway answered, Railway's own error, or the code of the connection's fault. Beside it the line carries the token's allowance as Railway's last answer stated it, under `rate-policy`, `rate-limit`, `rate-remaining`, `rate-reset` and `retry-after`. Without a token it writes no rules, and the services refuse the excluded clients themselves.

The token is a project token of the services' environment, in `SHIELD_RAILWAY_PROJECT_TOKEN`. It is sent as `Project-Access-Token` and reaches that environment alone.

## Deciding by hand

The operator's command runs beside the service, from the same build, with the operator's key from the service's environment:

```bash
railway ssh --service shield -- node dist/apps/shield/main.cjs operator list
railway ssh --service shield -- node dist/apps/shield/main.cjs \
  operator exclude 203.0.113.7 manual.abuse --for 7d --note "scraping"
```

| Command                                | What it does                                                 |
| -------------------------------------- | ------------------------------------------------------------ |
| `list`                                 | The exclusions in force, each explained                      |
| `show <range>`                         | One range: its exclusion, its allowance and its history      |
| `exclude <range> <code>... [--for 7d]` | Excludes a range; `--indefinite` holds it until it is lifted |
| `lift <range> <lift.code>`             | Lifts an exclusion                                           |
| `allow <range> <allow.code>...`        | Allows a range                                               |
| `disallow <range> <lift.code>`         | Withdraws an allowance                                       |
| `allowances`                           | Every allowance                                              |
| `decisions [--after <cursor>]`         | The record of decisions, newest first                        |
| `reasons`                              | Every reason code                                            |

A range is an address, where an IPv6 address stands for its /64, or a network with its prefix. A length is a number and `m`, `h` or `d`; left out, the policy gives the codes their length. `exclude`, `lift`, `allow` and `disallow` take a `--note` for the record. The command exits with 1 when the shield refuses or cannot be reached, and with 64 for a mistake in the command, which it prints with the usage.

## Environment

| Variable                       | Default  | What it sets                                                                                |
| ------------------------------ | -------- | ------------------------------------------------------------------------------------------- |
| `SHIELD_DATA_DIR`              | required | The absolute path of the directory that holds `shield.db`: a volume, in a deployment        |
| `PORT`                         | `8080`   | The port it listens on                                                                      |
| `HOST`                         | `::`     | The interface it listens on; `::` takes IPv6 and IPv4                                       |
| `SHIELD_RAILWAY_PROJECT_TOKEN` | unset    | A Railway project token of the services' environment, which the edge rules are written with |
| `SHIELD_KEY_STATISTICS`        | unset    | The key of the statistics service                                                           |
| `SHIELD_KEY_RUN_STATE`         | unset    | The key of the run-state service                                                            |
| `SHIELD_KEY_ARTIFACT_HOST`     | unset    | The key of the artifact host                                                                |
| `SHIELD_KEY_FORGE`             | unset    | The key of Forge                                                                            |
| `SHIELD_KEY_GATEWAY`           | unset    | The key of the gateway                                                                      |
| `SHIELD_KEY_FEEDBACK`          | unset    | The key of the feedback service                                                             |
| `SHIELD_KEY_OPERATOR`          | unset    | The operator's key                                                                          |
| `LOGS_ORIGIN`, `LOGS_KEY`      | unset    | The [log service](../logs/README.md) and the shield's key there                             |

A key has at least 32 characters, and a project token is printable ASCII without spaces. Started without a variable it requires, or with a malformed one, the service names the variable, starts nothing and exits with code 78. A consumer asking for a list it already holds is left out of the log service, since every consumer asks every half minute.

## Adding a caller

1. Name it among the callers of [`service.config.ts`](service.config.ts), with the variable of its key and its role. A service whose edge the shield should also write goes among `edge.targets`, under its name in the [Railway configuration](../../.railway/railway.ts) and with its Railway service id.
2. Follow [Adding a private service](../../.railway/README.md#adding-a-private-service) for the key and the caller's two variables.

## Running it

```bash
mkdir -p /tmp/shield
export SHIELD_DATA_DIR=/tmp/shield
export SHIELD_KEY_STATISTICS="$(openssl rand -base64 48)"
export SHIELD_KEY_OPERATOR="$(openssl rand -base64 48)"
npx hf run service-shield:dev
```

The specs drive the whole service through the runner with a stand-in for GitHub and for Railway, and the end-to-end suite builds it without either, runs the build under Node.js, reports to it and reads it as consumers do, decides with the operator's command, and starts it again on the same data:

```bash
npx hf run service-shield:test
npx hf run service-shield:e2e
```

## Deployment

The service is declared in [`.railway/railway.ts`](../../.railway/railway.ts), with a volume mounted at `/data` that `SHIELD_DATA_DIR` names, and named by `metadata.deploy` in [`project.json`](project.json). On `main` the pipeline deploys it after its own tasks have passed, whenever a change can alter its build. Railway starts it with `node dist/apps/shield/main.cjs` and takes a deploy once `/readyz` answers, which it does when the file on the volume is open. A terminate signal reaches the process, which finishes the requests in flight and closes its store before it exits.
