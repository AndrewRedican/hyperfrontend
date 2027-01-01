# Log service

Keeps every service's lines in one place for 7 days. Each service sends what it writes to its standard output here as well, and an operator asks one question across all of them, whichever deployment wrote the answer. The service is private: it has no public domain, the other services reach it over the private network, and its lines are read on the machine it runs on.

It is a service on [`@hyperfrontend/server`](../../libs/server/README.md), built by the [`service`](../../libs/workspace/src/executors/service/README.md) executor into one file that runs with `node` alone. It keeps the lines in one SQLite file on a volume, which puts its floor at Node.js 24. Nothing depends on it: a service that cannot deliver its lines drops them and goes on.

## Who writes and who reads

Every caller has a key of its own, sent as `X-Api-Key`, and the callers are the `immutable` section of [`service.config.ts`](service.config.ts), fixed when the service is built. A writer's lines are kept under the name its key has there; nothing in the body says whose they are. A caller whose key is not set is refused, and the service starts all the same, so it can be deployed before its keys exist.

| Request           | Who      | What it does                                                                                    |
| ----------------- | -------- | ----------------------------------------------------------------------------------------------- |
| `POST /v1/lines`  | writer   | Keeps 1 to 500 lines, at most 256 KiB: `{ "schema": 1, "lines": [{ "at": ..., "line": ... }] }` |
| `GET /v1/lines`   | operator | The newest lines that match `since`, `until`, `service`, `contains` and `limit`, oldest first   |
| `GET /v1/sources` | operator | How many lines are held of each writer, and from when to when                                   |

A writer may call 120 times a minute. A line is cut at 8,192 characters, and one from a clock ahead of the service's is taken as written now. The two operator routes answer a caller on the machine itself and nobody else, whatever key it holds. `GET /healthz` and `GET /readyz` answer the platform.

A line is removed after 7 days. The store also has a limit of lines in all, and each writer an equal share of it: past the limit, a writer keeps its newest lines up to its share, so a service that floods the store loses its own history and no other's. Both bounds are the `retention` of [`service.config.ts`](service.config.ts), and the writers that share the limit are its callers. The service's own lines go to its standard output alone.

## Reading the lines

The operator's command runs beside the service, from the same build:

```bash
railway ssh --service logs -- node dist/apps/logs/main.cjs \
  operator query --since 1h --service run-state --contains "status=5"
railway ssh --service logs -- node dist/apps/logs/main.cjs operator sources
```

| Option       | What it asks for                                                        |
| ------------ | ----------------------------------------------------------------------- |
| `--since`    | Lines written since this long ago: a number and `m`, `h` or `d`         |
| `--until`    | Lines written before this long ago                                      |
| `--service`  | Lines of one service                                                    |
| `--contains` | Lines that hold this text, in this case                                 |
| `--limit`    | How many lines at most, up to 2,000; the newest 200 when it is left out |

`sources` also names each service nothing is held of, which is one whose key is not set or which is not connected yet. A character of a stored line that would act on the terminal is printed as its code point, `\u{1b}` for an escape.

## Environment

| Variable                 | Default  | What it sets                                                                       |
| ------------------------ | -------- | ---------------------------------------------------------------------------------- |
| `LOGS_DATA_DIR`          | required | The absolute path of the directory that holds `logs.db`: a volume, in a deployment |
| `PORT`                   | `8080`   | The port it listens on                                                             |
| `HOST`                   | `::`     | The interface it listens on; `::` takes IPv6 and IPv4                              |
| `LOGS_KEY_STATISTICS`    | unset    | The key of the statistics service                                                  |
| `LOGS_KEY_RUN_STATE`     | unset    | The key of the run-state service                                                   |
| `LOGS_KEY_ARTIFACT_HOST` | unset    | The key of the artifact host                                                       |
| `LOGS_KEY_SHIELD`        | unset    | The key of the shield                                                              |
| `LOGS_KEY_FORGE`         | unset    | The key of Forge                                                                   |
| `LOGS_KEY_GATEWAY`       | unset    | The key of the gateway                                                             |
| `LOGS_KEY_FEEDBACK`      | unset    | The key of the feedback service                                                    |
| `LOGS_KEY_OPERATOR`      | unset    | The operator's key                                                                 |

A key has at least 32 characters. Started without a variable it requires, or with a malformed one, the service names the variable, starts nothing and exits with code 78.

## Connecting a service

A service sends its lines when it has both `LOGS_ORIGIN`, this service's address, and `LOGS_KEY`, its key here. To connect one more:

1. Name it among the callers of [`service.config.ts`](service.config.ts), with the variable of its key.
2. Keep that variable on this service in [`.railway/railway.ts`](../../.railway/railway.ts), and give the new service the two variables by reference, as the others have them.
3. After the deploy, generate a key with `openssl rand -base64 48` and set it on this service alone. The new service reads it at its next deploy.

## Running it

```bash
mkdir -p /tmp/logs
export LOGS_DATA_DIR=/tmp/logs
export LOGS_KEY_STATISTICS="$(openssl rand -base64 48)"
export LOGS_KEY_OPERATOR="$(openssl rand -base64 48)"
npx hf run service-logs:dev
```

The specs drive the whole service through the runner on a store in memory, and the end-to-end suite builds it, runs the build under Node.js, sends it lines as a service does, reads them with the operator's command, and starts it again on the same data:

```bash
npx hf run service-logs:test
npx hf run service-logs:e2e
```

## Deployment

The service is declared in [`.railway/railway.ts`](../../.railway/railway.ts), with a volume mounted at `/data` that `LOGS_DATA_DIR` names, and named by `metadata.deploy` in [`project.json`](project.json). On `main` the pipeline deploys it after its own tasks have passed, whenever a change can alter its build. Railway starts it with `node dist/apps/logs/main.cjs`, so a terminate signal reaches the process, which finishes the requests in flight and closes its store before it exits.
