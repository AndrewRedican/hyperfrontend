# Feedback service

Takes the ratings and problem reports visitors choose to send about the website and its pages, keeps them for a bounded time, and answers only the operator. A visitor needs no account, no cookie and no consent to analytics. Nothing that says who sent a record is kept with it. Writing is public, through the gateway; reading is the operator's alone, through a command run beside the service.

It is a service on [`@hyperfrontend/server`](../../libs/server/README.md), built by the [`service`](../../libs/workspace/src/executors/service/README.md) executor into one file that runs with `node` alone. It keeps everything in one SQLite file on a volume, which puts its floor at Node.js 24. The contract its clients hold to is [`contract/v1/fixtures.json`](contract/v1/fixtures.json), which the specs check against the service's own readers.

## What a visitor sends

| Request              | Body                                                                                                                   | Answer                                                             |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `POST /v1/ratings`   | `{ "schema": 1, "question": "usefulness", "surface": "/docs/...", "stars": 1-5 }`, or `"satisfaction"` with no surface | `201 { "schema": 1 }`                                              |
| `POST /v1/reports`   | `{ "schema": 1, "kind": "problem" \| "suggestion", "surface"?, "text", "contact"? }`                                   | `201 { "schema": 1, "reference": "fb-…", "deletionCode": "fb-…" }` |
| `POST /v1/deletions` | `{ "schema": 1, "code": "fb-…" }`                                                                                      | `204`, or `404 { "code": "report-unknown" }`                       |

Each body is bounded in bytes by `RATING_BYTES`, `REPORT_BYTES` and `DELETION_BYTES` in [`submissions.ts`](src/contract/submissions.ts).

- **Two questions, never one score.** `usefulness` rates one page and names it. `satisfaction` rates the website as a whole and names no page. The operator's command tallies them apart.
- **A surface** is a page's canonical path: lower-case, without its trailing slash, query or fragment. Examples are `/`, `/docs/libraries/server`, `/demos/koi-pond` and `/solutions/forge`. It must lie under one of the sections of [`service.config.ts`](service.config.ts). A product page's surface ends in its `ProductId`, and a demo's in its manifest slug, so feedback and analytics name the same page the same way.
- **A report** carries text of at most `LONGEST_TEXT` characters, declared in [`submissions.ts`](src/contract/submissions.ts). Line ends become `\n`, other control characters are removed, and the text is composed to one Unicode form. It names a page, or none for the website as a whole.
- **No personal information is asked for.** There is no name member, and a body with any member the schema lacks is refused.
- **A contact address** is optional, and only what the visitor chose to give so they can be answered. A client leaves the member out when the field is blank; an empty string is refused.
- **A reference** names a report. It holds no personal data: the time and fifty random bits.
- **A deletion code** is the reference, a hyphen and 26 random letters, given only to the visitor who sent the report. The service keeps the SHA-256 digest of those letters and never the letters themselves, so only the holder of the code can delete the report. A wrong code and a report already gone get the same `404`. A rating holds nothing about who sent it, so it has no code.

A refusal of the content answers `400` with `{ "schema": 1, "code": "body-invalid" | "member-unknown" | "member-invalid", "member": "…" | null }`. Every other refusal answers in plain text:

| Status | When                                                                                     |
| ------ | ---------------------------------------------------------------------------------------- |
| `400`  | The body is not JSON                                                                     |
| `403`  | The request did not come through the gateway, or the shield excludes the client          |
| `405`  | Any method but `POST`: nothing a visitor sent is read back                               |
| `413`  | The body is over its bound                                                               |
| `415`  | The body is not `application/json`, which also makes every browser ask a preflight first |
| `429`  | A count is spent; `Retry-After` says when to try again                                   |
| `507`  | The service holds its capacity of that kind; JSON `{ "code": "feedback-full" }`          |

Every answer carries `Cache-Control: no-store`. A client treats any answer to a submission but `201`, and to a deletion but `204`, as not done. It offers the repository's issue form as the other way, and sends nothing to analytics.

## Abuse and its bounds

- **The gateway.** The service answers only the [gateway](../gateway/README.md), by its key under `X-Gateway-Key`. It believes the one forwarded address the gateway writes, and no forwarded address from anyone else.
- **CORS is not authentication.** The allowed origins only decide which pages a browser lets submit. Requiring JSON forces the preflight. Anything outside a browser is held by the counts.
- **The counts.** Three counts hold every submission, each declared in `limits` of [`service.config.ts`](service.config.ts): one for all submissions of one address (an IPv6 address counts by its /64), a tighter one for the reports of one address, and one for everyone together.
  - A refusal by address is reported to the [shield](../shield/README.md), which excludes a client that keeps going.
  - The counts live in the process's memory, so a deploy forgives them. The service runs as one replica.
- **Capacity.** The most ratings and reports held is the `capacity` of [`service.config.ts`](service.config.ts). Past it a submission is refused rather than any record dropped, so a flood never pushes out what came before it.
- **Anonymous ratings have limits.** One visitor may rate a page more than once, and those who rate are self-selected, not a sample of visitors. The service keeps no visitor identifier to prevent it, by design. The operator's command prints that caveat under every tally.

## What is kept, and for how long

| What                                            | Kept                                                                 |
| ----------------------------------------------- | -------------------------------------------------------------------- |
| A rating: question, page, stars, time           | `retention.ratingsDays`                                              |
| A report: kind, page, text, time, review status | `retention.reportsDays`                                              |
| A report's contact address                      | `retention.contactDays`, then removed; the report stays              |
| The client's address                            | Never written; counted in the process's memory while a count refills |
| A report's deletion key                         | Its digest only, for as long as the report                           |

The days are the `retention` of [`service.config.ts`](service.config.ts), the published policy, applied every hour by a schedule. A contact is kept no longer than its report, which the service checks at start. Each turn's log line counts what it removed and holds no content. Free text and a contact address may be personal data. The request log records the route, the status and the kind of submission, never a body. Deleting a report removes it from the store at once. The store is not copied, so nothing deleted lives on in a backup. Losing the volume loses the feedback, which is accepted for a service nobody depends on.

## Reading the feedback

The operator's command runs beside the service, from the same build, with the operator's key in the service's own environment:

```bash
railway ssh --service feedback -- \
  node dist/apps/feedback/main.cjs operator summary --since 7d
```

| Command                                    | What it prints                                                                                                               |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `summary [--since 7d] [--surface /docs]`   | Website satisfaction and page usefulness, each a mean and a distribution; reports by kind and review; the lowest-rated pages |
| `surfaces [--order lowest\|highest\|most]` | Every page rated in the window, ranked, with its counts of each star                                                         |
| `reports [--status new] [--kind problem]`  | The newest reports, their text escaped and cut to one line, `[contact]` where one was given                                  |
| `show <reference>`                         | One report whole, its contact address included                                                                               |
| `review <reference> --status reviewed`     | Sets a report to `new`, `reviewed` or `dismissed`                                                                            |
| `delete <reference>`                       | Removes a report, as a visitor who lost the deletion code may ask                                                            |
| `export [--kind ratings\|reports]`         | Every record of the window, one JSON object a line, contact addresses included                                               |

- **Time options.** `--since` and `--until` take how long ago, a number and `m`, `h` or `d`, or a day in UTC such as `2026-12-31`. `--least` sets the fewest ratings a page needs to be ranked. `--limit` sets how many rows are shown, up to `MOST_LISTED` in [`operator.ts`](src/routes/operator.ts).
- **Escaping.** A character a visitor sent that would act on the terminal is printed as its code point, such as `\u{202e}`. An exported record keeps such characters as JSON escapes, so it stays valid JSON.
- **Exit codes.** The command exits 0 when it did what it says, 1 when the service refused or could not be reached, and 64 for a mistake in the command.

Every operator route sits under `/v1/operator/`. Each needs the operator's key under `X-Api-Key` and answers a caller on the machine itself only. A request carrying `X-Forwarded-For`, `Forwarded`, `X-Real-IP` or the gateway's key is refused with 403, whatever key it holds. No browser ever holds the operator's key.

## Deleting a report

A visitor deletes their own report with the deletion code they were given, through `POST /v1/deletions`. The website offers that from its privacy page and from the thanks shown after a report is sent. No account, name or address is needed.

A visitor who lost the code may ask the support address instead, giving the reference or what they remember. The operator runs `show <reference>` to confirm it is that report, then `delete <reference>`. A request with no reference is answered by searching `reports --surface` around the time the visitor names. The service holds nothing that ties a record to a person, so a request to delete "everything I sent" is satisfied by the reports the visitor can identify.

## Environment

| Variable                      | Default  | What it sets                                                                                              |
| ----------------------------- | -------- | --------------------------------------------------------------------------------------------------------- |
| `FEEDBACK_DATA_DIR`           | required | The absolute path of the directory that holds `feedback.db`: a volume, in a deployment                    |
| `FEEDBACK_ALLOWED_ORIGINS`    | required | The origins a browser may submit from, separated by commas                                                |
| `FEEDBACK_GATEWAY_KEY`        | required | The key the gateway sends under `X-Gateway-Key`, 32 to 512 visible characters                             |
| `FEEDBACK_OPERATOR_KEY`       | unset    | The operator's key, at least 32 characters; until it is set nobody reads, and submissions are still taken |
| `PORT`                        | `8080`   | The port it listens on                                                                                    |
| `HOST`                        | `::`     | The interface it listens on; `::` takes IPv6 and IPv4                                                     |
| `SHIELD_ORIGIN`, `SHIELD_KEY` | unset    | The shield and the service's key there; without both it keeps its exclusions in the process               |
| `LOGS_ORIGIN`, `LOGS_KEY`     | unset    | The log store and the service's key there; without both it writes to its standard output alone            |

Started without a variable it requires, or with a malformed one, the service names the variable, starts nothing and exits with code 78.

## Running it

```bash
mkdir -p /tmp/feedback
export FEEDBACK_DATA_DIR=/tmp/feedback FEEDBACK_ALLOWED_ORIGINS=http://localhost:3000
export FEEDBACK_GATEWAY_KEY="$(openssl rand -base64 48)"
export FEEDBACK_OPERATOR_KEY="$(openssl rand -base64 48)"
npx hf run service-feedback:dev
curl -H "X-Gateway-Key: $FEEDBACK_GATEWAY_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"schema":1,"question":"satisfaction","stars":5}' \
  http://127.0.0.1:8080/v1/ratings
```

A browser submits through a [gateway run in front of it](../gateway/README.md#running-it). The specs drive the whole service through the runner, on memory stores. The end-to-end suite builds it, runs the build under Node.js on a SQLite file, submits as the gateway forwards, reads with the operator's command, deletes a report with its code, and starts it again on the same data:

```bash
npx hf run service-feedback:test
npx hf run service-feedback:e2e
```

## Deployment

The service is declared in [`.railway/railway.ts`](../../.railway/railway.ts), with its volume at `/data`, and named by `metadata.deploy` in [`project.json`](project.json). On `main` the pipeline deploys it after its own tasks have passed, whenever a change can alter its build. Railway starts it with `node dist/apps/feedback/main.cjs`, so a terminate signal reaches the process, which finishes the requests in flight before it exits. It runs as one replica, since one SQLite file belongs to one process. It has no public domain: its public name, `feedback.hyperfrontend.dev`, is the [gateway's](../gateway/README.md#deployment), which forwards to it over the private network.

Its gateway key is the gateway's `GATEWAY_KEY_FEEDBACK`, read by reference, and the service does not start until it is set. The operator's key is set by hand on the service. The shield and log store know it by `SHIELD_KEY_FEEDBACK` and `LOGS_KEY_FEEDBACK`, set on each of them. Every key is made with `openssl rand -base64 48`.
