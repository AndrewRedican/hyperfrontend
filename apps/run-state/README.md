# Run-state service

Holds the state of the pipeline's runs. A run writes its own state as it goes (that it opened, what it planned, each leg, task and phase as it starts and ends, and how the attempt ended), and the pipeline, the documentation site and the build badges read it back. Every write is safe to send twice, a thing holds at most one end, and an end that differs from the one held is kept as a conflict that reads as a failure.

It is a service on [`@hyperfrontend/server`](../../libs/server/README.md), built by the [`service`](../../libs/workspace/src/executors/service/README.md) executor into one file that runs with `node` alone. It takes its documents, their checks and their bounds from `@hyperfrontend/forge/runs`, so the writer, the readers and the service hold one definition. It keeps everything in one SQLite file on a volume, which puts its floor at Node.js 24.

## Who may write

A writer is a job of a CI host, proved by a workload token of the host's issuer. The token's claims decide which repository, which run and which try it may write, and whether it writes main runs or change runs; nothing of that is read from a body. The issuers, the repositories, the grants and the write limits are the `immutable` section of [`service.config.ts`](service.config.ts), fixed when the service is built. A write outside its token's run answers `403` with the code `scope`, and a header that contradicts the token answers `403` with `binding`. A refused write answers `{ "schema": 1, "code": ..., "member": ... }`, and a taken one `{ "schema": 1, "applied": ..., "conflicts": [...] }`.

## Routes

Every path in the table follows `/v1/{tenant}`, where the tenant is the service's name for a repository; `{attempt}` stands for `/runs/{host}/{run}/attempts/{attempt}`.

| Request                                         | What it does                                                         |
| ----------------------------------------------- | -------------------------------------------------------------------- |
| `PUT {attempt}`                                 | Opens the attempt: `201` the first time, `200` for the same header   |
| `PUT {attempt}/plan`                            | Writes its plan                                                      |
| `PUT {attempt}/legs/{leg}`                      | Reports a leg that started or ended                                  |
| `POST {attempt}/legs/{leg}/tasks`               | Reports 1 to 500 tasks of the leg                                    |
| `PUT {attempt}/phases/{phase}`                  | Reports a phase that started or ended                                |
| `PUT {attempt}/end`                             | Ends the attempt                                                     |
| `PUT /graph?host=&run=&attempt=`                | Writes the project graph a main run planned from                     |
| `GET {attempt}`                                 | The attempt: its legs, tasks and phases, its status and its outcome  |
| `GET {attempt}/plan`                            | Its plan                                                             |
| `GET {attempt}/legs`                            | Its legs, its own and those carried from an earlier attempt          |
| `GET {attempt}/legs/{leg}/results`              | The results of a leg that ended                                      |
| `GET /runs/{host}/{run}`                        | One run: its newest attempt and a line for each attempt              |
| `GET /runs?commit=&change=&kind=&after=&limit=` | A page of runs, newest first                                         |
| `GET /planned?commit=`                          | Which of 1 to 64 commits a main run planned                          |
| `GET /status?project=`                          | A project's status: `passing`, `failing` or `unknown`, and coverage  |
| `GET /badge.svg?project=&theme=`                | The project's build badge                                            |
| `GET /coverage.svg?project=&theme=`             | The project's line coverage on the coverage leg                      |
| `GET /badge.svg?theme=`                         | The repository's build: its newest main attempt that ended           |
| `GET /coverage.svg?theme=`                      | The repository's lines, summed over the projects of the newest graph |
| `GET /graph`                                    | The newest graph                                                     |
| `GET /queued`                                   | The runs the host has queued that have not opened an attempt yet     |
| `POST /hosts/github/events`                     | Takes a signed `workflow_run` delivery of the host's webhook         |

Reads need no credential, and a tenant the settings do not mark public answers `404` to every read. Every read carries a weak entity tag and answers `304` to a reader that holds it. `GET /healthz` and `GET /readyz` answer the platform.

A badge's query takes `project` and `theme` (`dark`, for the root README's look) at most once each, and nothing else; any other query answers `400` with no image. The service keeps in memory the names of the projects it holds a status or a coverage of, and answers any other name with an image made at boot, without reading its store. A held name's image is drawn again at most every 30 seconds, and at most 4,096 images are kept. A test task of a main run carries its coverage in its ended report; the leg whose coverage a tenant's badges read is the repository's `coverageLeg` in the settings. No badge read is counted against a client's address.

## Queued runs

Only the host knows of a run before its first job writes, so the host tells the service through a webhook of its own: GitHub's `workflow_run` event, signed with the webhook's secret. A repository in the settings with a `webhook` names the variable that secret is read from, which no other repository names, and the workflow files whose runs are listed; this repository's lists `ci-pr.yml` and `ci-main.yml`. Make the webhook on the host with the content type `application/json`, the `Workflow runs` event alone, the address `https://<service>/v1/<tenant>/hosts/github/events`, and the secret of the variable.

A delivery takes no workload token. It is checked in this order, and each answer ends it:

| Answer | When                                                                                              |
| ------ | ------------------------------------------------------------------------------------------------- |
| `404`  | No repository of the tenant has a webhook whose secret is set                                     |
| `413`  | The body is over 256 KiB                                                                          |
| `401`  | `X-Hub-Signature-256` is no HMAC-SHA-256 of the body under any such repository's secret           |
| `403`  | A `workflow_run` body names another repository than the one whose secret signed it                |
| `429`  | The repository's webhook made more than 120 deliveries this minute                                |
| `204`  | A `ping`, or any event but `workflow_run`                                                         |
| `204`  | The run is of a workflow that is not listed, or its action is neither `requested` nor `completed` |
| `422`  | The run does not hold to the run model, with the member that fails                                |
| `202`  | `requested` listed the run, or `completed` took it off                                            |
| `204`  | `requested` for a run already listed, whose attempt is open, or that the host already said ended  |
| `204`  | `completed` for a run that was not listed                                                         |

A run stays on the list until its attempt opens, the host says it ended, or six hours pass from when the host queued it. A run the host said ended is held for six hours, so a `requested` that arrives after its `completed` lists nothing. A tenant holds at most 100 queued runs and 200 ended ones, the oldest dropped first. A delivery lost while the service redeploys is not sent again, and leaves its run listed for at most those six hours. Every run listed or taken off writes one log line, `queued=stored` or `queued=removed` with the attempt as `run=<host>/<run>/<attempt>`: the delivery's line, or the line of the open that took the run off. A delivery that changed no list writes neither.

## Environment

| Variable                       | Default  | What it sets                                                                                                                                                                                                               |
| ------------------------------ | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `RUN_STATE_DATA_DIR`           | required | The absolute path of the directory that holds `run-state.db`: a volume, in a deployment                                                                                                                                    |
| `RUN_STATE_ALLOWED_ORIGINS`    | required | The origins a browser may read the service from, separated by commas; an entry such as `https://docs-site-*-hyperfrontend.vercel.app` grants every origin whose first label the `*` completes                              |
| `PORT`                         | `8080`   | The port it listens on                                                                                                                                                                                                     |
| `HOST`                         | `::`     | The interface it listens on; `::` takes IPv6 and IPv4                                                                                                                                                                      |
| `RUN_STATE_TRUSTED_PROXY_HOPS` | `0`      | How many proxies stand in front of it; reads are counted by the client address it yields                                                                                                                                   |
| `RUN_STATE_GATEWAY_KEY`        | unset    | The key the gateway in front of it sends under `X-Gateway-Key`, 32 to 512 visible characters: a request that presents it is read one forwarded entry back, any other at `RUN_STATE_TRUSTED_PROXY_HOPS` and served the same |
| `RUN_STATE_RETAIN_RUNS`        | `500`    | How many runs of each kind a repository keeps                                                                                                                                                                              |
| `RUN_STATE_ABANDONED_AFTER`    | `3h`     | How long an attempt without an end may be silent before it reads as abandoned                                                                                                                                              |
| `RUN_STATE_READS_PER_MINUTE`   | `600`    | How many reads one address may make a minute                                                                                                                                                                               |

A service key of the settings adds one required variable, the one the key names, for its secret of at least 32 characters; none is configured. A repository's webhook adds one optional variable, the one it names, for its secret of at least 32 characters: unset, the service starts and answers every delivery for the tenant `404`. This repository's is `RUN_STATE_GITHUB_WEBHOOK_SECRET`. Started without a variable it requires, or with a malformed one, the service names the variable, starts nothing and exits with code 78.

## Running it

```bash
mkdir -p /tmp/run-state
RUN_STATE_DATA_DIR=/tmp/run-state RUN_STATE_ALLOWED_ORIGINS=http://localhost:3000 npx hf run service-run-state:dev
```

That runs it from its sources on Node.js 24, with its store in `/tmp/run-state`. A local writer needs a workload token of a configured issuer, so locally the service is read rather than written. The specs drive the whole service through the runner, on memory stores and with stand-in issuers:

```bash
npx hf run service-run-state:test
```

A built service starts with `node dist/apps/run-state/main.cjs`. A build seals the issuers it trusts, so the end-to-end suite builds the same sources a second time, sealed with a stand-in issuer whose key set it serves on the loopback interface. It starts that build under Node.js, writes a whole main run through the published client, reads it back and through the badge, delivers one signed queued run and reads the list back, stops the service with `SIGTERM` and starts it again on the same data:

```bash
npx hf run service-run-state:e2e
```

## Deployment

The service is declared in [`.railway/railway.ts`](../../.railway/railway.ts), with a volume mounted at `/data` that `RUN_STATE_DATA_DIR` names, and named by `metadata.deploy` in [`project.json`](project.json). On `main` the pipeline deploys it after its own tasks have passed, whenever a change can alter its build. Railway starts it with `node dist/apps/run-state/main.cjs`, so a terminate signal reaches the process, which finishes the requests in flight and closes its store before it exits. Railway's edge stands two forwarded hops in front of it, so `RUN_STATE_TRUSTED_PROXY_HOPS` is 2 there. The gateway reaches it on the private network at `run-state.railway.internal` and writes one forwarded entry, the client it read, so `RUN_STATE_GATEWAY_KEY` is the gateway's `GATEWAY_KEY_RUN_STATE`, referenced. A service key still reaches its writes under `X-Api-Key`, through the gateway or not.
