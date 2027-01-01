# Gateway

The one public door of the run-state, statistics and feedback services. It tells them apart by the host a request names, since their paths overlap under `/v1/`, and forwards each request to its service over the private network, with the gateway's key and the client's address as the gateway read it. It consults the shield as the services do, counts every client's requests whichever service they are for, and holds each service to a budget of answer bytes an hour.

It is a service on [`@hyperfrontend/server`](../../libs/server/README.md), built by the [`service`](../../libs/workspace/src/executors/service/README.md) executor into one file that runs with `node` alone. The forwarding is the kernel's [`forward`](../../libs/server/src/forward/README.md) entry: bodies stream both ways, and nothing is cached or retried. It keeps nothing on disk.

## What it does with a request

The steps run in this order:

| Step           | What it does                                                                                                                       |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `GET /healthz` | Answers the platform, on any host                                                                                                  |
| `GET /readyz`  | Answers ready once it listens: it asks nothing of the services behind it                                                           |
| Exclusions     | Refuses with 403 a client the shield excludes                                                                                      |
| Count          | Refuses with 429 and `Retry-After` an address past its requests a minute, 1,200 by default, and reports each refusal to the shield |
| Host           | Forwards a request for each service's host to that service, within its budget                                                      |
| Tripwire       | Reports a scanner's path, on a host the gateway does not know, to the shield, and answers 404                                      |
| Unknown host   | Reports any other request for a host the gateway does not know to the shield as `scan.unknown-host`, and answers 404               |

A request for a host the gateway knows is the service's to judge, its own tripwire included. The host matches in any letter case and with a port; an address, or no host at all, matches nothing. A known host spelled with a trailing dot is answered 404 and not reported: it names the same service. Neither wire reports a request a browser marks `Sec-Fetch-Site: cross-site` or `same-site`, which a page of another site started. `scan.unknown-host` is dubious, so it excludes for a day, doubled on a repeat: a request to the gateway's platform address by hand excludes its sender too.

## The budget

Response bytes are the one cost a flood can raise past the compute ceiling, so the gateway counts the body of every answer each service sends, as the bytes pass, over a sliding hour kept a minute at a time. Once the last sixty minutes hold a service's budget, 128 MiB by default and 16 MiB for feedback, every request for it is refused with 503 `egress-budget` and a `Retry-After` of the seconds until enough bytes have left the window. A write that carries a credential, any method but `GET` and `HEAD` with `X-Api-Key`, `Authorization` or the CI host's `X-Hub-Signature-256`, is never refused, so the pipeline's records land through a flood; its answer is counted like any other. The gateway cannot check a credential, and a forged one gets only the service's refusal, a few bytes. The probes answer before the budget is consulted.

The first refusal after a service was last under its budget writes one line, `failure code=egress-budget-` and the service's name, such as `egress-budget-statistics`, which reaches the log store; each refused request's own line carries `failure=egress-budget`. The count lives in the process, so a deploy forgives it.

Each service receives the method and the target as the client sent them, its own origin as the host, one `X-Forwarded-For` entry with the client's address, and, once it is set, the key it knows the gateway by under `x-gateway-key`. A body of up to 8 MiB is passed on, after the service has asked for it; a larger one is refused with 413 before the service is asked. A service that cannot be reached is a 502, and one that does not answer within a minute a 504. A connection to a service is kept for the next request for 3 seconds, under the 5 a kernel service announces.

Each request's line carries the client's address and the host it was for, ahead of what the forward noted: `client=203.0.113.7 host=stats.hyperfrontend.dev upstream=statistics upstream-status=200`.

## Environment

| Variable                            | Default     | What it sets                                                                                                                                     |
| ----------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GATEWAY_ORIGIN_RUN_STATE`          | required    | Where run-state is: `https`, or plain `http` on loopback or a name under `.railway.internal`                                                     |
| `GATEWAY_HOST_RUN_STATE`            | required    | The host a request for run-state names, lower-case and without a port                                                                            |
| `GATEWAY_KEY_RUN_STATE`             | unset       | The key run-state knows the gateway by, 32 to 512 visible characters; none is sent while it is unset, and run-state refuses a request without it |
| `GATEWAY_ORIGIN_STATISTICS`         | required    | Where statistics is, under the same rule                                                                                                         |
| `GATEWAY_HOST_STATISTICS`           | required    | The host a request for statistics names, which must differ from run-state's                                                                      |
| `GATEWAY_KEY_STATISTICS`            | unset       | The key statistics knows the gateway by, under the same rule                                                                                     |
| `GATEWAY_ORIGIN_FEEDBACK`           | required    | Where feedback is, under the same rule                                                                                                           |
| `GATEWAY_HOST_FEEDBACK`             | required    | The host a request for feedback names, which must differ from the other two                                                                      |
| `GATEWAY_KEY_FEEDBACK`              | unset       | The key feedback knows the gateway by, under the same rule                                                                                       |
| `GATEWAY_TRUSTED_PROXY_HOPS`        | `2`         | How many entries of `X-Forwarded-For` are believed: Railway's edge hands on the client and its own entry                                         |
| `GATEWAY_REQUESTS_PER_MINUTE`       | `1200`      | How many requests one address, or one IPv6 /64, may make a minute                                                                                |
| `GATEWAY_BYTES_PER_HOUR_RUN_STATE`  | `134217728` | How many bytes of answers run-state may send in any sixty minutes, up to 999,999,999                                                             |
| `GATEWAY_BYTES_PER_HOUR_STATISTICS` | `134217728` | The same for statistics                                                                                                                          |
| `GATEWAY_BYTES_PER_HOUR_FEEDBACK`   | `16777216`  | The same for feedback                                                                                                                            |
| `PORT`                              | `8080`      | The port it listens on                                                                                                                           |
| `HOST`                              | `::`        | The interface it listens on; `::` takes IPv6 and IPv4                                                                                            |
| `SHIELD_ORIGIN`, `SHIELD_KEY`       | unset       | The shield and the gateway's key there; without both it keeps its exclusions in the process                                                      |
| `LOGS_ORIGIN`, `LOGS_KEY`           | unset       | The log store and the gateway's key there; without both it writes to its standard output alone                                                   |

Started without a variable it requires, or with a malformed one, the gateway names the variable, starts nothing and exits with code 78. Started with two services on one host, it exits with code 1.

## Running it

With [run-state](../run-state/README.md#running-it), [statistics](../statistics/README.md#running-it) and [feedback](../feedback/README.md#running-it) each running on a port of its own, started with its key:

```bash
export GATEWAY_ORIGIN_RUN_STATE=http://127.0.0.1:8081 GATEWAY_HOST_RUN_STATE=runs.localhost
export GATEWAY_ORIGIN_STATISTICS=http://127.0.0.1:8082 GATEWAY_HOST_STATISTICS=stats.localhost
export GATEWAY_ORIGIN_FEEDBACK=http://127.0.0.1:8083 GATEWAY_HOST_FEEDBACK=feedback.localhost
export GATEWAY_KEY_RUN_STATE="$RUN_STATE_GATEWAY_KEY" GATEWAY_KEY_STATISTICS="$STATISTICS_GATEWAY_KEY"
export GATEWAY_KEY_FEEDBACK="$FEEDBACK_GATEWAY_KEY"
npx hf run service-gateway:dev
curl -H 'Host: runs.localhost' http://127.0.0.1:8080/v1/hyperfrontend/runs
```

The specs drive the whole gateway through the runner in front of three stand-in services on loopback, and the end-to-end suite builds the gateway and the run-state service, starts both builds under Node.js with the gateway in front, compares what each read answers through the gateway with what the service answers a request that carries the key itself, and reads round the gateway to be refused:

```bash
npx hf run service-gateway:test
npx hf run service-gateway:e2e
```

## Deployment

The gateway is declared in [`.railway/railway.ts`](../../.railway/railway.ts), with no volume, and named by `metadata.deploy` in [`project.json`](project.json). On `main` the pipeline deploys it after its own tasks have passed, whenever a change can alter its build. Railway starts it with `node dist/apps/gateway/main.cjs`, so a terminate signal reaches the process, which finishes the requests in flight before it exits. It runs as one replica, since each address's count is kept in its memory.

Its one public name is `*.hyperfrontend.dev`, added on Railway by hand: a custom domain cannot be declared in the file, and a provision leaves an undeclared one alone. Every name under it reaches the gateway, so a service added behind it needs only its host variable, and no domain of its own on Railway or at the registrar. The keys are set by hand on the gateway, with `openssl rand -base64 48`, and each service reads its own by reference: a service does not start until its key is set.
