# service

Run Forge as your own Git host: bare repositories served over Git's smart HTTP transport, with tokens, sign-in, read-only pages, webhooks, mirrors and backups.

Clone, fetch and push take personal access tokens. A registry holds each repository's visibility and collaborators, people sign in through OpenID Connect providers, read-only pages show trees, files, commits and diffs, each push sends a signed webhook, a repository mirrors from or to another host, backups run on a schedule, and the owner has an API for everything that changes. It is one process on one volume, built on [`@hyperfrontend/server`](https://www.hyperfrontend.dev/docs/libraries/server/), with its records in SQLite beside the repositories.

It needs Git 2.32.0 or later. The entry loads on Node.js 22.24.0, the package's floor, and an instance that brings stores of its own runs there. The default stores, [`restoreForge`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-restoreForge) and [`issueOwnerToken`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-issueOwnerToken) use `node:sqlite` and need Node.js 24: below it they fail when they are opened, which is at start and not at install.

## Usage

A main that is also its own README render worker, as `forge.mjs`:

```typescript
import { isReadmeWorker, runForge, serveReadmeWorker } from '@hyperfrontend/forge/service'
import { parseMarkdown } from '@hyperfrontend/linter/helpers'

const acme = {
  name: 'acme',
  label: 'Acme',
  issuer: 'https://id.acme.example',
  clientId: 'forge',
  scopes: ['openid', 'profile'],
  variable: 'FORGE_ACME_CLIENT_SECRET',
}

if (isReadmeWorker()) {
  serveReadmeWorker(parseMarkdown)
} else {
  void runForge({
    readmeWorker: new URL(import.meta.url),
    settings: {
      schema: 1,
      site: { name: 'Acme Git' },
      owners: [],
      namespaces: ['acme'],
      signIn: [acme],
      outbound: ['https://ci.acme.example'],
      credentials: [],
      hookSecrets: [{ name: 'ci', variable: 'FORGE_CI_HOOK_SECRET' }],
    },
  })
}
```

```bash
export HOST=127.0.0.1 PORT=8080 FORGE_ORIGIN=https://git.acme.example FORGE_DATA_DIR=/var/lib/forge
export FORGE_SESSION_KEYS="k1:<43 base64url characters>"
export FORGE_ACME_CLIENT_SECRET=... FORGE_CI_HOOK_SECRET=...
umask 077 && node forge.mjs
```

A variable the settings name is the consumer's to choose within one rule: FORGE, an underscore, and 1 to 64 upper-case letters, digits and underscores; each named once, and none that Forge [reads itself](#environment). The secret goes in the environment and never in the settings.

[`runForge`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-runForge) is the whole of a process. [`defineForge`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-defineForge) answers the same instance as a definition for the kernel's runner, for a consumer who builds a service with it. Both refuse an option that is not valid with a `TypeError` where they are called. Settings are judged when the instance starts, which then prints every problem it found and ends with exit code 1; [`settingsProblems`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-settingsProblems) lists the same problems before that. An entry with a missing or an unknown member is named for that alone.

[`owners`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeSettings) may start empty, since an owner is an issuer and the subject that provider gives a person, which is not known before they sign in. Sign in once, read the subject on `/-/profile`, name it in the settings and start again. Until then the owner's API answers 403 to everyone who signs in. A person who signs in gets a profile and nothing else: they see public repositories and those an owner added them to.

Without [`readmeWorker`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeOptions-prop-readmeWorker) every README is shown as plain text. With it, a README is parsed on a worker thread by the parser the module serves, which is the consumer's to bring: the one of [`@hyperfrontend/linter`](https://www.hyperfrontend.dev/docs/libraries/linter/) above, or any function that answers a tree of [`ReadmeNode`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ReadmeNode). The worker has 2 seconds and a heap of 64 MiB for a README; one that passes either, or is larger than 65,536 bytes, is shown as text.

## The command

An instance that needs nothing but settings needs no main: the package's command runs one on a JSON file, which holds a [`ForgeSettings`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeSettings) and nothing else.

```json
{
  "schema": 1,
  "site": { "name": "Acme Git" },
  "owners": [],
  "namespaces": ["acme"],
  "signIn": [
    {
      "name": "acme",
      "label": "Acme",
      "issuer": "https://id.acme.example",
      "clientId": "forge",
      "scopes": ["openid", "profile"],
      "variable": "FORGE_ACME_CLIENT_SECRET"
    }
  ],
  "outbound": [],
  "credentials": [],
  "hookSecrets": []
}
```

```bash
npm install @hyperfrontend/forge @hyperfrontend/linter
mkdir -p /var/lib/forge # serve uses a directory that exists and never makes one
export PORT=8080 FORGE_ORIGIN=https://git.acme.example FORGE_DATA_DIR=/var/lib/forge
export FORGE_SESSION_KEYS="k1:<43 base64url characters>" FORGE_ACME_CLIENT_SECRET=...
npx --no-install forge serve --settings forge.json
```

Keep `--no-install`: another package on npm is named forge, and without a local install a bare `npx forge` would fetch and run that one. To run without installing, name the package: `npx --package @hyperfrontend/forge forge serve --settings forge.json`.

The [environment](#environment) is the one a main reads, and the only place for a secret: the file names the variable that holds it. The file's problems are listed together, each by its place and never by its value, and an address with a user name or a password in it is one of them; what is inside a member of the wrong shape is judged once the shape is right. The file is a regular file of at most 1 MiB, not a pipe.

| Command         | Options                                                                                                | What it does                                                                                                                                                    |
| --------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `forge serve`   | `--settings <file>`, `--linter <directory>`                                                            | Runs an instance until it is told to stop                                                                                                                       |
| `forge token`   | `--settings <file>`, `--scopes <scope,...>`, `--days <number>`, `--name <text>`                        | Prints a token of the first owner the settings list, and on standard error whose it is, for the instance in [`FORGE_DATA_DIR`](#environment)                    |
| `forge restore` | `--settings <file>`, `--from <directory>`, `--to <directory>`, `--set <id>`, `--tokens <keep or drop>` | Writes a set of a backup directory into a new data directory, the newest complete one when no set is named, with its access tokens kept unless they are dropped |

READMEs are rendered by the parser of [`@hyperfrontend/linter`](https://www.hyperfrontend.dev/docs/libraries/linter/) when it is installed beside the command, as above. Without it they are shown as text, which the command says at its start. An install that keeps packages apart, or a linter installed elsewhere, is named with `--linter`, a directory that exists; the working directory is not searched unasked, since what is found there is run.

| Exit code | When                                                                                                                                                                                                                                                                                          |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0         | The instance stopped as it was asked to, or the command did its work                                                                                                                                                                                                                          |
| 1         | The instance found at its start that it cannot run, met a fault or was forced to stop; or a token or a restore was refused, with the reason. Among them are a data directory that does not exist, variables that do not go together, and a secret the settings name and the environment lacks |
| 64        | The command line cannot be run: an option is unknown, missing, or has a value no run could take                                                                                                                                                                                               |
| 78        | The settings file cannot be used, a variable is missing or malformed, or `--linter` names no directory or one without a linter that can render                                                                                                                                                |

A supervisor starts the installed file itself, `node node_modules/@hyperfrontend/forge/bin/forge.mjs serve --settings forge.json`, so that its stop signal reaches the process and not npx. The command sets its own umask of 077. An instance with a store, a shield or a look of its own is a main: [`forgeCommand`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-forgeCommand) takes no options of [`ForgeOptions`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeOptions) but the settings.

## What a host provides

| Need              | Value                                                                                                                                                                                                                                                                                                                                                                    |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Operating system  | Linux, x64 or arm64                                                                                                                                                                                                                                                                                                                                                      |
| Node.js           | 24 with the default stores; 22.24.0 with stores of the consumer's own                                                                                                                                                                                                                                                                                                    |
| Git               | 2.32.0 or later, found by [`FORGE_GIT`](#environment) or the search path and checked at start                                                                                                                                                                                                                                                                            |
| Volume            | Persistent, attached to one instance, at [`FORGE_DATA_DIR`](#environment), with free space of about three times the repositories' size: the repositories, one bundle being staged, and pushes in flight                                                                                                                                                                  |
| Memory and CPU    | 3 GB and 1 vCPU at the defaults; less by the sizing rule below                                                                                                                                                                                                                                                                                                           |
| Replicas          | One. A lease on the data makes a second process wait at its start, up to 45 seconds, and then fail                                                                                                                                                                                                                                                                       |
| Process           | Nothing between the platform's signal and the process but an init that passes it on, a umask of 077, and at least 35 seconds between the terminate signal and the kill                                                                                                                                                                                                   |
| TLS and proxy     | A TLS terminator that speaks HTTP/1.1 upstream, streams request and response bodies without holding them whole, and allows a body of the largest push and a request of [`FORGE_PUSH_TIMEOUT`](#environment)                                                                                                                                                              |
| Forwarded address | [`FORGE_TRUSTED_PROXY_HOPS`](#environment) set to the number of proxies that add to `X-Forwarded-For`, so limits and budgets count the client and not the proxy; the port then reachable through them alone                                                                                                                                                              |
| Outbound          | HTTPS to each sign-in provider, each mirror's host, each hook's origin and the backup store, directly or through a proxy ([`FORGE_GIT_PROXY`](#environment) for a mirror's Git calls, the `fetch` option for webhooks and the S3 store, the [`identity`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeOptions-prop-identity) option for sign-in) |
| Probes            | Readiness on `/readyz`, liveness on `/healthz`                                                                                                                                                                                                                                                                                                                           |

**Sizing.** Plan about 634 MiB for the service, the README worker and the one background Git child, plus 50 MiB and three objects of [`FORGE_MAX_OBJECT_BYTES`](#environment) for each transport and each page child. The defaults, four and four children at a bound of 50 MiB, come to about 2.2 GB, hence 3 GB. Two and two children at the default bound come to about 1.4 GB, a host of 2 GB. A pull mirror's objects are its source's and are not held to the bound.

**In a container.** An image with Node.js and Git (a Debian or Alpine base with `git` from its packages), the main and the installed package, the volume at [`FORGE_DATA_DIR`](#environment), a user of its own, and `umask 077` set by the entry point. Git is the one thing an image built only for Node.js lacks. [`HOST`](#environment) stays unset, since a container's loopback is reached from nowhere else, so the port is published to the proxy alone: on a network the two share, or to the host's loopback with `-p 127.0.0.1:8080:8080`. A plain `-p 8080:8080` opens it to every interface of the host.

**Under an init.** In a container the main runs under an init: `tini -- node <main>`, or the runtime's own with `docker run --init`. A clone or a push cut mid-transfer orphans a Git process to process 1, and Node.js as process 1 never reaps it. Each one left dead counts against the container's process limit, and at the limit no Git child starts until the container is replaced. An init reaps them and passes the terminate signal on.

**On a VPS behind a proxy.** [Host your Git repositories on your own server](https://www.hyperfrontend.dev/docs/guides/host-your-git-repositories-on-your-own-server/) has each step. A systemd unit that runs the main with `UMask=0077`, `KillMode=mixed`, `TimeoutStopSec=35`, and `HOST=127.0.0.1` and `FORGE_TRUSTED_PROXY_HOPS=1` in its environment. systemd signals every process of a unit at once unless `KillMode=mixed` tells it to signal the main one alone, and Git children ended that way cut the pushes a stop would have finished. [`HOST`](#environment) and the hops belong together: without [`HOST`](#environment) the port is open on every interface, and whoever reaches it beside the proxy writes the `X-Forwarded-For` that Forge believes, so passes every limit kept per address.

Caddy streams by default and needs only the address. nginx needs these in the server block, with the body size at least the largest push limit and the two timeouts at least the push timeout:

```nginx
location / {
  proxy_pass http://127.0.0.1:8080;
  proxy_http_version 1.1;
  proxy_request_buffering off;
  proxy_buffering off;
  client_max_body_size 2g;
  proxy_read_timeout 900s;
  proxy_send_timeout 900s;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}
```

Without `proxy_request_buffering off` nginx holds a whole push on its disk before Forge sees a byte, so Forge's bounds judge a push the host has already paid for.

**On Kubernetes.** A StatefulSet of one replica with a ReadWriteOnce volume at [`FORGE_DATA_DIR`](#environment), `terminationGracePeriodSeconds: 35`, the two probes, memory by the sizing rule, and an ingress that streams as above (ingress-nginx: `proxy-body-size`, `proxy-request-buffering: "off"`, `proxy-read-timeout`). The lease refuses a second pod on the same data, so an update that starts the new pod before the old one stopped fails its first start and is retried: stop the old pod first.

[`HOST`](#environment) stays unset there, since the ingress and the probes reach the pod by its address, and so does every other pod. Set [`FORGE_TRUSTED_PROXY_HOPS`](#environment) together with a NetworkPolicy that admits the ingress controller alone, and give the service no node port or load balancer of its own.

## Settings

The settings are the part of an instance that is fixed when it is built or started: [`ForgeSettings`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeSettings), whose members' documentation states each shape and bound. A member the type does not name is refused at every depth, so a misspelt limit is a problem and never a silent default. [`tenant`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeSettings) and [`tokenPrefix`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeSettings) are fixed for the life of the instance's data.

| Limit                                                                                            | Range                         | Default |
| ------------------------------------------------------------------------------------------------ | ----------------------------- | ------- |
| [`repositories`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeLimits)    | 1 to 100,000                  | 1,000   |
| [`profiles`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeLimits)        | 1 to 100,000, owners excepted | 10,000  |
| [`collaborators`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeLimits)   | 1 to 10,000, per repository   | 100     |
| [`hooks`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeLimits)           | 1 to 100, per repository      | 10      |
| [`tokens`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeLimits)          | 1 to 1,000 live, per person   | 20      |
| [`tokenDays`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeLimits)       | 1 to 3,660                    | 366     |
| [`profileIdleDays`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeLimits) | 30 to 3,660                   | 180     |
| [`trashDays`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeLimits)       | 1 to 3,660                    | 30      |
| [`backupDays`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeLimits)      | 1 to 3,660 daily sets         | 30      |
| [`backupMonths`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeLimits)    | 0 to 1,200 monthly sets       | 12      |

## Options

Beside the settings, [`ForgeOptions`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeOptions) takes the boundaries a consumer may bring, each documented on its member:

- **Stores.** [`openStores`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeOptions-prop-openStores) answers any implementation of the kernel's four store interfaces that takes documents of 4 MiB and job payloads of 64 KiB, in place of SQLite in the data directory.
- **The shield.** [`shield`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeOptions-prop-shield) answers the consumer's own, or is `null` for none. Omitted, the two shield variables name a central one, and without them one runs in the process, which forgets what it caught at a restart. A request for a path only a scanner asks for, under a namespace the settings do not list or on no route at all, is reported to it, unless the request is marked `Sec-Fetch-Site` `same-origin`, `same-site` or `cross-site`. Browsers send that header over HTTPS when a link in a README or on another site leads a reader there, and the reader is no scanner. Any client may send it too: such a request is answered as any unknown path and held by the rate limit, never reported. Over plain HTTP a browser sends no such header, and its reader is reported.
- **Outbound HTTP.** [`fetch`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeOptions-prop-fetch) carries webhooks and the S3 store the environment describes, and [`identity`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeOptions-prop-identity) the calls to the sign-in providers, for an instance behind an outbound proxy.
- **Backups and Git.** [`backupStore`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeOptions-prop-backupStore), and [`git`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeOptions-prop-git), the command Git is started with.
- **Pages.** [`theme`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeOptions-prop-theme) and [`marks`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeOptions-prop-marks) set how the pages look, [`conventions`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeOptions-prop-conventions) how they read a repository's history, and [`readmeWorker`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeOptions-prop-readmeWorker) names the module READMEs are rendered on. Each is described under [Pages](#pages).

## Environment

The names are fixed, and each is set in the process's environment. A duration is written `250ms`, `30s`, `5m` or `1h`; a count is a decimal integer. A value that is missing or malformed stops the start with every problem named and no value echoed.

| Variable                                                                 | Value                                                                                                                                                               | Default            |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| PORT                                                                     | The port to listen on                                                                                                                                               | required           |
| HOST                                                                     | The interface to listen on; `127.0.0.1` behind a proxy on the same host                                                                                             | every interface    |
| FORGE_ORIGIN                                                             | The instance's public origin, as clone addresses and sign-in redirects write it                                                                                     | required           |
| FORGE_DATA_DIR                                                           | The data directory, an absolute path                                                                                                                                | required           |
| FORGE_TRUSTED_PROXY_HOPS                                                 | How many entries of `X-Forwarded-For` are believed, 0 to 8                                                                                                          | 0                  |
| FORGE_SESSION_KEYS                                                       | The keys sessions are sealed under, `k2:<key>,k1:<key>`: one to four, each key 32 to 64 random bytes in base64url                                                   | required           |
| FORGE_SESSION_IDLE, FORGE_SESSION_LIFETIME                               | A session's life without a request, and at most: 10 minutes to 30 days, idle at most life                                                                           | `1h`, `12h`        |
| FORGE_SIGN_INS_PER_HOUR                                                  | Sign-ins one address may begin in an hour, 10 to 100,000                                                                                                            | 120                |
| Each sign-in provider's variable                                         | The client's secret at that provider, 8 characters or more                                                                                                          | required if named  |
| SHIELD_ORIGIN, SHIELD_KEY                                                | A central shield service; read only when the [`shield`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeOptions-prop-shield) option is omitted | one in the process |
| FORGE_GIT                                                                | The Git command                                                                                                                                                     | `git`              |
| FORGE_GIT_CHILDREN, FORGE_BROWSE_CHILDREN                                | Git children at once for the transport and for the pages, 2 to 64 each                                                                                              | 4, 4               |
| FORGE_GIT_PROXY                                                          | The proxy a mirror's Git calls go through: an origin, without credentials                                                                                           | none               |
| FORGE_GIT_CA_FILE                                                        | Certificate authorities a mirror's Git calls trust beside the system's: an absolute path                                                                            | none               |
| FORGE_REQUESTS_PER_MINUTE, FORGE_CALLER_REQUESTS_PER_MINUTE              | Requests a minute from one address, and from one signed-in caller, 10 to 100,000                                                                                    | 240, 1,200         |
| FORGE_ANONYMOUS_BYTES_PER_DAY                                            | Bytes a day answered to one address without a credential, 1 MiB to 1 TiB, or off                                                                                    | 1 GiB              |
| FORGE_REPOSITORY_ANONYMOUS_BYTES_PER_HOUR                                | Bytes an hour answered of one repository without a credential, or off                                                                                               | 1 GiB              |
| FORGE_ANONYMOUS_BYTES_PER_HOUR                                           | Bytes an hour answered without a credential by the whole instance, or off                                                                                           | 4 GiB              |
| FORGE_TRANSFER_CEILING                                                   | The longest any transfer may take, 1 minute to 24 hours                                                                                                             | `1h`               |
| FORGE_PUSH_TIMEOUT                                                       | The longest a push may take, 1 minute to 4 hours, at most the ceiling                                                                                               | `15m`              |
| FORGE_BACKGROUND_TIMEOUT                                                 | The longest one mirror call or one maintenance call may take, 1 minute to 4 hours                                                                                   | `10m`              |
| FORGE_BUNDLE_TIMEOUT                                                     | The longest one repository's bundle may take in a backup, 1 minute to 24 hours                                                                                      | `30m`              |
| FORGE_MIN_FREE_BYTES                                                     | Free space on the volume below which a push, a new repository, a mirror pull and a backup are refused                                                               | 2 GiB              |
| FORGE_MAX_OBJECT_BYTES                                                   | The largest object a push may hold, 1 MiB to 256 MiB                                                                                                                | 50 MiB             |
| FORGE_MIRROR_PULL_EVERY                                                  | How often pull mirrors are fetched, 10 seconds to 24 hours                                                                                                          | `60s`              |
| FORGE_HOOK_RETRY_BASE                                                    | The first wait before a failed delivery is tried again, 1 second to 1 hour                                                                                          | `30s`              |
| FORGE_BACKUP_EVERY                                                       | How often a backup runs, 1 hour to 7 days                                                                                                                           | `24h`              |
| FORGE_BACKUP_DIR                                                         | A directory to back up to, an absolute path                                                                                                                         | none               |
| FORGE_BACKUP_S3_ENDPOINT, FORGE_BACKUP_S3_REGION, FORGE_BACKUP_S3_BUCKET | An S3-compatible store to back up to: all three with the two keys, or none                                                                                          | none               |
| FORGE_BACKUP_S3_ACCESS_KEY_ID, FORGE_BACKUP_S3_SECRET_ACCESS_KEY         | Its keys; the secret key 8 characters or more                                                                                                                       | none               |
| FORGE_BACKUP_S3_PREFIX                                                   | What every key starts with inside the bucket                                                                                                                        | nothing            |
| FORGE_BACKUP_S3_CONDITIONAL_PUT                                          | Set to on to send `If-None-Match: *` with every write, for a provider that honours it                                                                               | off                |
| FORGE_BACKUP_S3_ADDRESSING                                               | Either path, for `<endpoint>/<bucket>/<key>`, or virtual, for `<bucket>.<endpoint host>/<key>`                                                                      | path               |
| FORGE_OUTBOUND                                                           | Set to off for a drill or a restored copy: no webhook, mirror or backup runs                                                                                        | on                 |
| Each credential's and each hook secret's variable                        | The secret, 16 characters or more; required while outbound work is on                                                                                               | required if named  |
| Each hook secret's previous variable                                     | The secret before a rotation; sent while it is set and never required                                                                                               | none               |

## What it serves

| Path                                                                       | What                                                                    |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `/<namespace>/<name>/info/refs`, `…/git-upload-pack`, `…/git-receive-pack` | Git's smart HTTP transport: `git clone <origin>/<namespace>/<name>.git` |
| `/`, `/<namespace>`, `/<namespace>/<name>`                                 | The listings and a repository's page                                    |
| `/<namespace>/<name>/tree/…`, `…/blob/…`, `…/raw/…`                        | A directory, a file as a page, a file's bytes                           |
| `…/changes/…`, `…/commits/…`, `…/commit/<id>`, `…/compare/…`               | A branch step by step, every commit, one commit, two revisions compared |
| `…/branches`, `…/tags`                                                     | The refs                                                                |
| `…/fold/<commit>/…`, `…/peek/<commit>/…`                                   | A directory's rows and a file's first lines, as parts of a page         |
| `/-/auth/…`, `/-/profile`, `/-/tokens`                                     | Sign-in, a person's profile, and the tokens they make and revoke        |
| `/-/api/v0/…`                                                              | The owner's API, for an owner's session or an owner's Bearer token      |
| `/-/about`, `/-/prefer`                                                    | Who runs the instance, and a reader's choice of scheme and stance       |
| `/-/assets/<hash>/<name>`, `/robots.txt`                                   | The stylesheet, the script and the icon, and the robots file            |
| `/healthz`, `/readyz`                                                      | The probes                                                              |

A Git client sends a token as the password of Basic authentication; the user name is ignored. A token carries one or more of the scopes `git:read`, `git:write` and [`admin`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-OwnerTokenScope), lives at most [`tokenDays`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeLimits), and is shown once: only its SHA-256 is stored. `git:write` takes in reading, so a token with it alone clones and fetches too; [`admin`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-OwnerTokenScope) gives nothing over Git. Public repositories are read without a credential, within the three budgets for anonymous bytes above. A request refused for a token with no Git scope, a push by a caller who may only read, or a push to a repository its mirror pulls is answered 403 with one line saying why, which Git prints after `remote:`.

The budgets count only answers to nobody. A person signed in at a provider the settings list is counted by none of them, whether or not they collaborate on anything. With a provider anyone can hold an account at, up to [`profiles`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeLimits) people can leave the budgets by signing in. What holds such a person:

- The size of each answer: no page is longer than 4 MiB (see [Bounds](#bounds)), and a file's bytes are at most [`FORGE_MAX_OBJECT_BYTES`](#environment).
- The number of answers: [`FORGE_REQUESTS_PER_MINUTE`](#environment) from one address (an IPv6 /64 counts as one) and [`FORGE_CALLER_REQUESTS_PER_MINUTE`](#environment) for the person from every address. At the defaults that is 240 pages of up to 4 MiB a minute from one address.

Unlike nobody, a signed-in person may also take every Git child of the pages' and the transport's pools. A file's bytes over 1 MiB hold a transport child for as long as the client takes to read them, up to [`FORGE_TRANSFER_CEILING`](#environment).

The owner's API holds `/status`, `/repositories` with each one's `/collaborators`, `/hooks` and `/mirror`, `/profiles` with `DELETE /profiles/<id>`, `/tokens`, `/audit` and `/backups`; a token needs the [`admin`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-OwnerTokenScope) scope for it. It answers JSON with `"schema": 1`, and a refusal of its own as `{ "schema": 1, "code", "member" }`. A refusal before the request is read, such as a missing credential, and most answers of 500 and above are plain text: their code is in the instance's log alone. A request that finds no free Git child in time is answered 503, logged as `"busy"`, on any route that runs Git.

Deleting a profile, through `DELETE /-/api/v0/profiles/<id>` or by its person from the profile page, ends their sessions, revokes their tokens, removes their collaborations and then the profile with its name and any email its provider gave, and audits each step. A deletion cut before the profile went is done again by repeating it; one cut after is finished by repeating it or by the next maintenance turn, so its `"profile.delete"` record is always written. An owner the settings list is refused until the settings no longer list them.

What stays: the audit log, whose records keep each actor's issuer and subject; the names Git wrote into commits; deliveries and mirror pushes already sent, and the person's name in deliveries still queued until they are delivered or given up; and backup sets made before, until retention deletes them, from which a restore brings the profile back (see [Restoring](#restoring)). Signing in again makes a new, empty profile.

An instance serves as soon as it has started, before its boot's pass has prepared the repositories it found. The pass walks them in the order of their paths, and until it reaches one, Git and the pages answer 503 for that repository with `Retry-After: 10`, logged as `repository-preparing`; one whose directory is missing answers 503, logged as `repository-missing`. `/readyz` does not wait for the pass, so a client that clones at once after a start, as after a restore, comes back as the header says.

## Pages

The pages are HTML written by the server, with one stylesheet and one script of Forge's own. Both are served under `/-/assets/` at an address that holds a hash of their content, so a browser keeps them for a year and a new version is a new address. The policy sent with every page allows no inline style or script and nothing from another origin.

A page of a repository is read in one of three stances, which the reader picks at the top of it:

| Stance  | For                      | What a repository's page shows                                                     |
| ------- | ------------------------ | ---------------------------------------------------------------------------------- |
| Read    | Understanding what it is | The README, a few files to start with, and the rest grouped by what each is for    |
| Inspect | Finding a file           | The tree, directories first, with sizes, beside the README or the file being read  |
| Trace   | Following what changed   | The latest changesets of the branch, then the files in the order they last changed |

A changeset is one step of a branch: a merge with everything it brought, or a single commit. A file or a directory the latest one touched carries a mark beside its name, stronger the more lines changed. The stance and the scheme (light, dark or the system's) are kept in the cookies `forge-stance` and `forge-look` for a year, so neither needs an account, and `?as=read`, `?as=inspect` or `?as=trace` on an address sets the stance for that address alone.

With the script, a directory unfolds in place, a file's first lines show on a row's button or under a pointer that rests on its name, and the scheme changes without a reload. Without it every page still reads and every row is a link.

A file's text is coloured for TypeScript, JavaScript, JSON, YAML, TOML and Markdown, up to 262,144 bytes; other text is shown plain. A Markdown file is shown rendered, with its source one link away.

### Look

[`theme`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeOptions-prop-theme) is a [`ForgeTheme`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeTheme): twelve colours, six more for a file's text, and two font stacks. Each colour is a pair, one for the light scheme and one for the dark, written as hexadecimal digits; the rules of the stylesheet name no colour of their own. [`DEFAULT_THEME`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-DEFAULT_THEME) is the theme of an instance that gives none, and a starting point for one that changes a few.

[`marks`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeOptions-prop-marks) is a [`ForgeMarks`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeMarks): the mark at the top of every page and the icon of a browser's tab, each an SVG of at most 16,384 bytes. The mark is written into the page, so a shape drawn in the current colour, as SVG names it, takes the colour of the text and one drawing serves both schemes.

The settings' [`site.name`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeSite), [`site.intro`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeSite) and [`site.links`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeSite) set the title, the line under it on the home page and the footer; [`site.operator`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeSite) names who runs the instance on `/-/about`, which also names the software and links to this documentation.

### History

[`conventions`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeOptions-prop-conventions) is a [`ForgeConventions`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeConventions), two functions about how a repository's history is written. With [`classify`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeConventions), a change carries its class (a feature, a fix, and so on) and the changes page filters by one. With [`compareVersions`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeConventions), the tags page lists versions from the newest down, and tags that are no version after them by date. An instance that brings neither shows subjects as they are and tags by date.

### People

Beside a person's name stands a small mark drawn from the SHA-256 of their sign-in provider and their subject there. It is the same wherever that person signs in with that provider, it needs no picture from anywhere, and neither value can be read back from it. A commit's author, who is only a name in Git, gets an outline of a mark drawn from the name.

### Mirrors

A repository's page says where it comes from: hosted here, a mirror that follows another host, or one that is pushed to another. For a mirror a visitor sees the other host's name, when the two last agreed, and whether the mirror is steady, waiting, stale, failing, diverged or paused. The address, the credential and the error are the owner's API's to show.

### Search engines

Read without a session, a listing, a repository's page, its branches and tags, and a directory or a file at a branch or a tag carry a canonical address, and a description where the page has one. Every other page, including every page read while signed in and every fragment, tells a search engine not to index it, in the document and in the `X-Robots-Tag` header. The settings' [`site.robots`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeSite) replaces the robots file, which by default keeps crawlers out of `/-/`, history, comparisons, fragments, raw files and Git's transport.

### Bounds

- A file page shows up to 1 MiB of text and 10,000 lines; a larger file is offered as its bytes. A diff shows 10,000 lines.
- A page is at most 4,194,304 bytes, and is charged to the anonymous budgets like any other answer, as is a request for its headers alone.
- A fragment is judged and charged as the page it belongs to.

## Webhooks and mirrors

A hook posts a signed event for each changed branch or tag; the delivery contract is the page of the [`/forge`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/) entry. A mirror is a repository's one remote, pulled on a schedule or pushed to after each push. [Mirror a repository with GitHub](https://www.hyperfrontend.dev/docs/guides/mirror-a-repository-with-github/) sets up either direction. A hook and a mirror reach only the origins the settings list in [`outbound`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeSettings):

- A hook's URL is an absolute URL of at most 2,048 characters, with no user or password, whose origin is listed. A listed origin is `https:`, or `http:` on a loopback host.
- A mirror's URL is the same, and is written exactly as a URL parser writes it back, since Git reads a URL by its own rules and the two agree only on that form. Its credential is one of the settings, sent as Basic to that credential's one origin.
- The rule compares origins as text and resolves no name. Where a listed name points is the operator's to know.
- No redirect is followed, by a delivery or by a mirror's Git call.

A delivery that fails is tried again, eight attempts in all, then given up: the queue marks the job dead, and after that an audit entry of the action `"hook.dead"` is written and `hook-dead` reported. A mirror's `"lastError"`, which the API answers, holds the end of what the remote's Git said, with credentials removed, and control, format, invisible and separator characters replaced by spaces: text the remote chose, to be escaped by any page that shows it.

## Backups

A backup target is one of three: a directory ([`FORGE_BACKUP_DIR`](#environment)), an S3-compatible store (the variables that start [`FORGE_BACKUP_S3_`](#environment)), or a store of the consumer's own (the [`backupStore`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeOptions-prop-backupStore) option, a [`BackupStore`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-BackupStore)), which wins over the environment's. [`directoryBackupStore`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-directoryBackupStore) and [`s3BackupStore`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-s3BackupStore) build the first two for a consumer who passes one itself, as an S3 store with a role's temporary keys must be, since the environment cannot hold them. A directory store links each object into place, so its file system must make hard links, as every disk Linux, macOS and Windows format does and FAT does not.

Every [`FORGE_BACKUP_EVERY`](#environment) a turn writes one set: a marker, a bundle of every ref of each repository, a consistent copy of the database, and last a manifest that names each object with its size and SHA-256. A set is complete when its manifest exists, and only then.

A set holds neither the settings nor any secret of the environment, so keep both elsewhere: a restore needs them and cannot bring them back. It is not encrypted. Whoever reads the store reads every private repository, the people's names and addresses and the audit log, so it is guarded, and encrypted at rest, as the volume is.

| Key                                   | Holds                      |
| ------------------------------------- | -------------------------- |
| `started/<set>`                       | The marker, written first  |
| `sets/<set>/repositories/<id>.bundle` | One repository's bundle    |
| `sets/<set>/forge.db`                 | The database's copy        |
| `manifests/<set>.json`                | The manifest, written last |

A set's id is the UTC time its turn started, 17 digits to the millisecond, or one millisecond after the newest set the store holds when that is later, as after a clock set back. After a complete set, retention keeps the newest set of each of the last [`backupDays`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeLimits) days that have one and the oldest of each of the last [`backupMonths`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeLimits) months that have one, always keeps the newest, and deletes the rest; an incomplete set is deleted once it is older than 48 hours.

- **One failing bundle fails the turn.** A set that skipped a repository would read as a backup of it. A repository with no ref is recorded without a bundle, and one deleted during the turn is left out; any other failure, a record whose directory is gone among them, leaves the set incomplete until the cause is removed.
- **A failed turn is tried again** up to twice, the first time after about 10 minutes. Why the last turn ended is the `"error"` of `"lastBackup"` in the answer of `GET /-/api/v0/status`: `volume-full` (free space under the largest repository and [`FORGE_MIN_FREE_BYTES`](#environment) together), `backup-bundle-failed`, `backup-bundle-unreadable`, `backup-aborted`, `backup-set-id-exhausted` (the store holds a set of the last millisecond an id can name), or the store's own failure. A turn whose store refuses even its first listing has `"set": null`. `"lastBackup"` is of this process alone: it is `null` from a restart until the next turn ends, and the list of sets is what outlives one.
- **What follows a complete set never fails it.** An audit record or a retention the store refuses is reported, `backup-audit-failed` or `backup-retention-failed`, and the set stays complete; a store that refuses deletions keeps every set until the cause is removed.
- **Stores that cannot copy themselves** (an [`openStores`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeOptions-prop-openStores) whose stores have no [`backup`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeStores)) give a set without a database, reported `database-not-backed-up`; that database is the consumer's to back up.
- **The volume stages one bundle at a time**, then the database's copy. The check before a turn counts the largest repository and [`FORGE_MIN_FREE_BYTES`](#environment), and a repository not measured since it was created counts as nothing, so the floor leaves room for the database's copy.

`GET /-/api/v0/backups` lists the sets a page at a time and names the target (`"own"`, `"directory"`, `"s3"` or `null`), and `POST /-/api/v0/backups` runs a backup now, answering 202 with the set's id, 409 `backup-running` while a turn runs, 409 `backup-off` without a target, and 503 `backup-failed` when the store refuses the turn before its set is named.

[`s3BackupStore`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-s3BackupStore) signs with AWS Signature Version 4 and sends every object with its length and SHA-256, so the provider refuses bytes that differ. An object over [`multipartBytes`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-S3BackupStoreOptions-prop-multipartBytes) (5 GiB, S3's limit for one request) is uploaded in parts of [`partBytes`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-S3BackupStoreOptions-prop-partBytes) (1 GiB); a provider with a smaller limit, or a minimum part size, sets both.

It refuses a key that exists by listing it first, which is enough with one writer, and with [`conditionalPut`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-S3BackupStoreOptions-prop-conditionalPut) also sends `If-None-Match: *`, which some providers refuse. Each backup turn first aborts the multipart uploads a crashed turn left under the prefix, those whose keys have the shape of a backup's; with no prefix that is every such upload in the bucket, so a bucket shared with anything else wants a prefix of its own. [`addressing`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-S3BackupStoreOptions-prop-addressing) is `'path'` for MinIO, Ceph and most others, and `'virtual'` where the bucket is part of the host name, which an endpoint that is an IP address cannot be.

## Restoring

[`restoreForge`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-restoreForge) writes a set into a new data directory, which an instance is then pointed at:

```typescript
import { directoryBackupStore, restoreForge } from '@hyperfrontend/forge/service'

const summary = await restoreForge({
  store: directoryBackupStore('/mnt/backups/forge'),
  set: 'latest',
  target: '/var/lib/forge-restored',
})
// {
//   set: '20261207020000000',
//   repositories: [{ path: 'acme/widgets', refs: 12, heads: 'match' }],
//   database: 'restored',
// }
```

- The target must be absent or an empty directory. The set is named by its id or as `'latest'`, the newest complete set.
- Nothing of the manifest is trusted: every object is checked against its size and SHA-256 before Git or the database reads it, each bundle is verified and its repository checked by `git fsck`, and the restored refs are compared with those the set recorded.
- A restore that fails part way leaves the target empty; one refused for its options, its target or its set writes nothing. Each refusal is an `Error` of one sentence.
- A restore whose process is ended part way leaves a file named `restore-incomplete`, written first and removed last. While it is there no instance starts on the directory, no token is written into it and no restore goes into it: delete what the directory holds and restore again.
- [`tenant`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-RestoreOptions-prop-tenant) names the tenant of an instance whose settings set one; without it a restore looks for the default one, forge, and refuses a database that holds no instance of it.
- Run it as the user the service runs as, since Git refuses a repository another user owns.
- Start a restored copy that runs beside its original with `FORGE_OUTBOUND=off`: its database holds the original's queued deliveries and mirror runs.
- A set without a database restores the repositories alone, and the summary says `database: 'absent'`.

A restored database is the past, so what was taken away after the backup is back, and is taken away again by hand:

- **Tokens.** One revoked after the backup works again. With [`tokens`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-RestoreOptions-prop-tokens) as `'drop'` the restore deletes every token of the set, and each person makes new ones; without it, or with `'keep'`, they are restored, and those revoked since are to be revoked again. An expired token restored with them is deleted by maintenance, as any other.
- **Profiles.** A set brings back every profile deleted since it was made. Before a restored copy serves, read the `"profile.delete"` records newer than the set from the old instance's audit and delete each again; when the old instance is gone, its deletions since the set are lost with it.
- **Sessions.** The restore ends the sessions of everyone the set has a profile of, who sign in again. Someone who first signed in after the backup has no profile in it, and an owner among them is an owner still: replace the key in [`FORGE_SESSION_KEYS`](#environment), dropping the old one, before the instance starts, which ends every session there is.
- **Access and reach.** A collaborator removed since has their access again, a repository made private is public, a deleted one is there, and so are a hook and a mirror that were removed, with the deliveries and mirror runs that were queued. Start with `FORGE_OUTBOUND=off`, put these right through the owner's API, and then start with it on.

With `FORGE_OUTBOUND=off` an instance opens no backup store either, and reports `outbound-off` at every start as a failure: in a drill's log that line is the setting at work, not a fault.

## A token without a sign-in

[`issueOwnerToken`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-issueOwnerToken) writes a token of an owner straight into an instance's stores: how an operator who holds the host gets a credential back, and how a test gets one without a browser. Whoever can run it can already write the data directory, so it grants nothing new.

```typescript
import { issueOwnerToken } from '@hyperfrontend/forge/service'

const token = await issueOwnerToken({
  dataDir: '/var/lib/forge',
  settings,
  scopes: ['admin'],
  days: 1,
  name: 'recovery',
})
```

It takes the settings the instance runs with, runs beside a live instance, which accepts the token at once, and audits the action `"token.create"` with the owner's profile id and no actor. An instance that runs on stores of its own is given the same [`openStores`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-OwnerTokenOptions-prop-openStores) here as in its options. The limit of [`tokens`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeLimits) a person does not hold it back, so that lost tokens never lock an owner out.

The owner is the first the settings list unless [`owner`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-OwnerTokenOptions-prop-owner) names another, and needs no profile: the token works before that owner has ever signed in.

It refuses:

- settings without an owner, or an owner they do not list;
- scopes other than one or more of `git:read`, `git:write` and [`admin`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-OwnerTokenScope);
- days outside 1 to [`tokenDays`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeLimits), and a name that is not 1 to 64 characters;
- a data directory that holds no instance, the instance of another tenant, or an unfinished restore: one an instance has started on, or a backup with its database was restored into, serves;
- a data directory without a database when it is given no stores, and stores that hold another instance than the directory's: it never makes a database.

## Maintenance and Git children

Every six hours, and once after each start, the instance walks its repositories: under each repository's lock it removes what a cut push or a cut fetch left behind and records any ref that changed without a push, then packs with `git gc --auto` on one thread, then measures the size the API shows. A repository whose call fails is reported `maintenance-failed` and met again at the next turn.

After the walk it empties the trash of repositories deleted more than [`trashDays`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeLimits) ago, finishes any profile's deletion that was cut after the profile went, and removes profiles idle for [`profileIdleDays`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeLimits) that are no owner's, are not being deleted, hold no live token and collaborate on nothing, with the tokens they held. Last, it deletes every token that expired more than 30 days ago, and audits each as `"token.prune"` with its name.

Git runs as child processes in three pools: [`FORGE_GIT_CHILDREN`](#environment) for the transport, [`FORGE_BROWSE_CHILDREN`](#environment) for the pages, and one for mirrors, backups and maintenance, which therefore take turns. Each child is bounded in time, and one that passes its bound is ended with everything it started: off Windows each child leads a process group of its own and the group is signalled, to terminate and then, 2 seconds later, to be killed, unless no process of it is left by then; on Windows its tree is killed, and a child that outlives that is reported `child-unkillable`.

Since each child leads a group of its own, a signal sent to Forge's group, as a terminal's Ctrl-C is, does not reach Git: Forge ends its children when it stops, and a supervisor that kills Forge outright should end the whole service, as systemd's default `KillMode=control-group` and a container's stop do.

## Reports

What an instance reports goes where the kernel's runner writes its lines. The codes this entry adds for an operator to act on:

| Code                                                     | Means                                                                                                                                                                                      |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `backup-off`                                             | No backup target is set; reported once at start                                                                                                                                            |
| `backup-store-option`                                    | The [`backupStore`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeOptions-prop-backupStore) option and a target of the environment are both set; the option is used |
| `backup-failed`                                          | A backup started through the API failed; the reason is in the status                                                                                                                       |
| `database-not-backed-up`                                 | The stores cannot copy themselves, so the set holds no database                                                                                                                            |
| `backup-manifest-invalid`                                | Retention met a manifest it cannot read, and left that set alone                                                                                                                           |
| `maintenance-failed`                                     | One repository's maintenance failed in this turn                                                                                                                                           |
| `instance-lease-lost`                                    | The process no longer holds the lease on its data: writes are refused and background work waits until it has it back                                                                       |
| `repository-missing`, `repository-orphan`                | Found at start: a repository whose directory is gone, or a directory no repository names. Neither is repaired                                                                              |
| `push-record-failed`, `too-many-refs`, `event-too-large` | A push was stored, but not all of its webhooks were queued                                                                                                                                 |
| `hook-secret-missing`, `hook-url-not-allowed`            | A delivery was dropped: the settings no longer hold the hook's secret, or no longer list its origin                                                                                        |
| `mirror-push-failed`, `mirror-pull-failed`               | A mirror run failed; the reason is the mirror's `"lastError"`                                                                                                                              |
| `mirror-push-dead`                                       | A mirror push was given up after its last attempt                                                                                                                                          |
| `mirror-diverged`                                        | The remote of a push mirror holds a change Forge will not overwrite; the mirror's state names the refs                                                                                     |
| `readme-worker-failed`                                   | The README worker does not start, so READMEs are shown as text                                                                                                                             |
| `hook-dead`                                              | A delivery was given up after its last attempt                                                                                                                                             |
| `outbound-off`                                           | `FORGE_OUTBOUND=off`; reported at every such start                                                                                                                                         |
| `child-unkillable`                                       | On Windows, a Git child outlived every way of ending it                                                                                                                                    |
