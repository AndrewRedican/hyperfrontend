# service

Run Forge as your own Git host: bare repositories served over Git's smart HTTP transport, with tokens, sign-in, read-only pages, webhooks, mirrors and backups.

It is one process on one volume, built on [`@hyperfrontend/server`](https://www.hyperfrontend.dev/docs/libraries/server/), with its records in SQLite beside the repositories.

It needs Git 2.32.0 or later and, with its default stores, Node.js 24: [`restoreForge`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-restoreForge), [`issueOwnerToken`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-issueOwnerToken) and the stores use `node:sqlite`, and fail at start below it, not at install. An instance that brings stores of its own runs on the package's floor, Node.js 22.24.0.

## Usage

The package's command runs an instance from a JSON file that holds a [`ForgeSettings`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeSettings) and nothing else:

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

Keep `--no-install`: another package on npm is named forge, and a bare `npx forge` would fetch and run it. A supervisor starts the installed file itself, `node node_modules/@hyperfrontend/forge/bin/forge.mjs serve --settings forge.json`, so that its stop signal reaches the process and not npx. The command sets its own umask of 077.

**Secrets live only in the environment.** The settings name the variable that holds each one: FORGE, an underscore, and 1 to 64 upper-case letters, digits and underscores, none of them a name Forge [reads itself](#environment). The file's problems are listed together, each by its place and never by its value.

**[`owners`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeSettings) may start empty**, since an owner is named by the subject their sign-in provider gives them, which is not known before they sign in. Sign in once, read the subject on `/-/profile`, name it in the settings and start again. Until then the owner's API answers 403 to everyone. A person who signs in sees public repositories and those an owner added them to.

**READMEs are rendered** by [`@hyperfrontend/linter`](https://www.hyperfrontend.dev/docs/libraries/linter/) when it is installed beside the command, and otherwise shown as text. A linter installed elsewhere is named with `--linter`; the working directory is never searched, since what is found there is run.

| Command         | Options                                                                                                | What it does                                                                                                                                                    |
| --------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `forge serve`   | `--settings <file>`, `--linter <directory>`                                                            | Runs an instance until it is told to stop                                                                                                                       |
| `forge token`   | `--settings <file>`, `--scopes <scope,...>`, `--days <number>`, `--name <text>`                        | Prints a token of the first owner the settings list, and on standard error whose it is, for the instance in [`FORGE_DATA_DIR`](#environment)                    |
| `forge restore` | `--settings <file>`, `--from <directory>`, `--to <directory>`, `--set <id>`, `--tokens <keep or drop>` | Writes a set of a backup directory into a new data directory, the newest complete one when no set is named, with its access tokens kept unless they are dropped |

| Exit code | When                                                                                                                                                                                                                                                                                          |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0         | The instance stopped as it was asked to, or the command did its work                                                                                                                                                                                                                          |
| 1         | The instance found at its start that it cannot run, met a fault or was forced to stop; or a token or a restore was refused, with the reason. Among them are a data directory that does not exist, variables that do not go together, and a secret the settings name and the environment lacks |
| 64        | The command line cannot be run: an option is unknown, missing, or has a value no run could take                                                                                                                                                                                               |
| 78        | The settings file cannot be used, a variable is missing or malformed, or `--linter` names no directory or one without a linter that can render                                                                                                                                                |

## From code

A main is needed for anything beyond settings: stores, a shield or a look of your own. [`runForge`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-runForge) is the whole of a process, and [`defineForge`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-defineForge) answers the same instance as a definition for [`runService`](https://www.hyperfrontend.dev/docs/libraries/server/#api-runService), for a consumer who builds a service with it. This main, saved as `forge.mjs`, is also its own README render worker:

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

Both refuse an option that is not valid with a `TypeError` where they are called. [`settingsProblems`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-settingsProblems) lists the problems the instance would print at its start, where it ends with exit code 1.

Without [`readmeWorker`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeOptions-prop-readmeWorker) every README is shown as plain text. With it, a README is parsed on a worker thread by the parser the module serves: the one of [`@hyperfrontend/linter`](https://www.hyperfrontend.dev/docs/libraries/linter/) above, or any function that answers a tree of [`ReadmeNode`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ReadmeNode). A README that takes over 2 seconds, needs over 64 MiB or is larger than 65,536 bytes is shown as text.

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

[Host your Git repositories on your own server](https://www.hyperfrontend.dev/docs/guides/host-your-git-repositories-on-your-own-server/) sets an instance up on a Linux server under systemd, behind Caddy. Wherever it runs, these follow from the table above:

- **Only the proxy reaches the port.** [`HOST`](#environment) and [`FORGE_TRUSTED_PROXY_HOPS`](#environment) belong together: whoever reaches the port beside the proxy writes the `X-Forwarded-For` that Forge believes, and so passes every limit kept per address. On a server, set [`HOST`](#environment) to `127.0.0.1`. In a container, leave it unset, since a container's loopback is reached from nowhere else, and publish the port to the proxy alone: on a network the two share, or to the host's loopback with `-p 127.0.0.1:8080:8080`. A plain `-p 8080:8080` opens it to every interface of the host. On Kubernetes, set the hops together with a NetworkPolicy that admits the ingress controller alone, and give the service no node port or load balancer of its own.
- **A stop signals the main process alone.** Git children ended with it cut the pushes a stop would have finished. systemd signals every process of a unit at once unless `KillMode=mixed` tells it otherwise, and `TimeoutStopSec=35` gives the stop its time; on Kubernetes that is `terminationGracePeriodSeconds: 35`.
- **A container runs the main under an init**: `tini -- node <main>`, or the runtime's own with `docker run --init`. A clone or a push cut mid-transfer orphans a Git process to process 1, and Node.js as process 1 never reaps it. Each one left dead counts against the container's process limit, and at the limit no Git child starts until the container is replaced. The image needs Git beside Node.js, which an image built only for Node.js lacks, a user of its own, and `umask 077` set by the entry point.
- **One instance on the data at a time.** On Kubernetes that is a StatefulSet of one replica with a ReadWriteOnce volume at [`FORGE_DATA_DIR`](#environment). The lease refuses a second pod on the same data, so an update that starts the new pod before the old one stopped fails its first start and is retried: stop the old pod first.
- **The proxy streams.** Caddy streams by default and needs only the address. nginx needs these in the server block, with the body size at least the largest push limit and the two timeouts at least the push timeout:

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

Without `proxy_request_buffering off` nginx holds a whole push on its disk before Forge sees a byte, so Forge's bounds judge a push the host has already paid for. On ingress-nginx the same settings are the annotations `proxy-body-size`, `proxy-request-buffering: "off"` and `proxy-read-timeout`.

## Settings

The settings are the part of an instance that is fixed when it is built or started: [`ForgeSettings`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeSettings), whose members' documentation states each shape and bound, each limit's range and default among them. A member the type does not name is refused at every depth, so a misspelt limit is a problem and never a silent default. [`tenant`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeSettings) and [`tokenPrefix`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeSettings) are fixed for the life of the instance's data.

## Options

Beside the settings, [`ForgeOptions`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeOptions) takes the boundaries a consumer may bring: the stores, the shield, outbound HTTP, a backup store, how Git is started, and how the pages look, each documented on its member. Those that change the pages are described under [Pages](#pages).

Omitted, [`shield`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeOptions-prop-shield) is a central one when the two shield variables name it, and otherwise one in the process, which forgets what it caught at a restart. A request for a path only a scanner asks for is reported to it, unless a browser marks it with `Sec-Fetch-Site`, as one does over HTTPS when a link leads a reader there. Any client may send that header, but such a request is still held by the rate limit.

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

A Git client sends a token as the password of Basic authentication, and the user name is ignored. A token carries one or more of the scopes `git:read`, `git:write` and [`admin`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-OwnerTokenScope), lives at most [`tokenDays`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeLimits), and is shown once: only its SHA-256 is stored. `git:write` includes reading, and [`admin`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-OwnerTokenScope) gives nothing over Git. A refused Git request is answered 403 with one line saying why, which Git prints after `remote:`.

Public repositories are read without a credential, within the three budgets for anonymous bytes. The budgets count only answers to nobody: anyone signed in at a listed provider leaves them, so with a provider anyone can hold an account at, up to [`profiles`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeLimits) people can. What still holds such a person is the size of each answer, at most 4 MiB a page and [`FORGE_MAX_OBJECT_BYTES`](#environment) a file, and the rate limits per address (an IPv6 /64 counts as one) and per caller. A signed-in person may also take every Git child of the pools.

The owner's API holds `/status`, `/repositories` with each one's `/collaborators`, `/hooks` and `/mirror`, `/profiles`, `/tokens`, `/audit` and `/backups`, for an owner's session or a token with the [`admin`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-OwnerTokenScope) scope. It answers JSON with `"schema": 1`, and a refusal of its own as `{ "schema": 1, "code", "member" }`. A refusal before the request is read, and most answers of 500 and above, are plain text, their code in the log alone. A request that finds no free Git child in time is answered 503, logged as `"busy"`.

**Deleting a profile**, through `DELETE /-/api/v0/profiles/<id>` or by its person, ends their sessions, revokes their tokens, removes their collaborations and then the profile with its name and email, auditing each step. A deletion cut short is finished by repeating it. An owner the settings list is refused. What stays is the audit log with each actor's issuer and subject, the names Git wrote into commits, deliveries and mirror pushes already sent or still queued, and backup sets until retention deletes them; a restore from one brings the profile back.

**An instance serves before its repositories are prepared.** Its boot pass walks them in the order of their paths, and until it reaches one, Git and the pages answer 503 with `Retry-After: 10` for it, logged as `repository-preparing`. `/readyz` does not wait for the pass, so a clone right after a start or a restore may be told to come back.

## Pages

The pages are HTML written by the server, with one stylesheet and one script of Forge's own, served at addresses that hold a hash of their content. The policy sent with every page allows no inline style or script and nothing from another origin. Without the script every page still reads and every row is a link.

A reader picks one of three stances at the top of a repository's page:

| Stance  | For                      | What a repository's page shows                                                     |
| ------- | ------------------------ | ---------------------------------------------------------------------------------- |
| Read    | Understanding what it is | The README, a few files to start with, and the rest grouped by what each is for    |
| Inspect | Finding a file           | The tree, directories first, with sizes, beside the README or the file being read  |
| Trace   | Following what changed   | The latest changesets of the branch, then the files in the order they last changed |

A changeset is one step of a branch: a merge with everything it brought, or a single commit. The stance and the light or dark scheme are kept in cookies, so neither needs an account. A file's text is coloured for TypeScript, JavaScript, JSON, YAML, TOML and Markdown up to 262,144 bytes, and a Markdown file is shown rendered.

### Look

[`theme`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeOptions-prop-theme) is a [`ForgeTheme`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeTheme): a colour pair for each part of a page and each kind of piece in a file's text, one for the light scheme and one for the dark, and two font stacks. [`DEFAULT_THEME`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-DEFAULT_THEME) is the starting point for a theme that changes a few.

[`marks`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeOptions-prop-marks) is a [`ForgeMarks`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeMarks): the mark at the top of every page and the tab's icon, each an SVG of at most 16,384 bytes. A shape drawn in the current colour, as SVG names it, takes the colour of the text, so one drawing serves both schemes.

The settings' [`site`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeSite) sets the title, the line under it on the home page, the footer, and who runs the instance, named on `/-/about`.

### History

[`conventions`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeOptions-prop-conventions) is a [`ForgeConventions`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeConventions). With [`classify`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeConventions), a change carries its class, such as a feature or a fix, and the changes page filters by it. With [`compareVersions`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeConventions), the tags page lists versions newest first. Without either, subjects show as they are and tags by date.

### People

Beside a person's name stands a small mark drawn from the SHA-256 of their sign-in provider and their subject there. It needs no picture from anywhere, and neither value can be read back from it.

### Mirrors

A mirror's page shows the other host's name, when the two last agreed, and whether the mirror is steady, waiting, stale, failing, diverged or paused. Its address, credential and error are for the owner's API alone.

### Search engines

Listings, a repository's page, its refs, and its files at a branch or a tag carry a canonical address when read without a session. Every other page, everything read while signed in among them, tells search engines not to index it. The settings' [`site.robots`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeSite) replaces the robots file, which by default keeps crawlers out of history, comparisons, raw files and Git's transport.

### Bounds

- A file page shows up to 1 MiB of text and 10,000 lines; a larger file is offered as its bytes. A diff shows 10,000 lines.
- A page is at most 4,194,304 bytes, and is charged to the anonymous budgets like any other answer, as is a request for its headers alone.
- A fragment is judged and charged as the page it belongs to.

## Webhooks and mirrors

A hook posts a signed event for each changed branch or tag; the delivery contract is the page of the [`/forge`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/) entry. A mirror is a repository's one remote, pulled on a schedule or pushed to after each push. [Mirror a repository with GitHub](https://www.hyperfrontend.dev/docs/guides/mirror-a-repository-with-github/) sets up either direction. A hook and a mirror reach only the origins the settings list in [`outbound`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeSettings):

- A hook's URL is an absolute URL of at most 2,048 characters, with no user or password, whose origin is listed. A listed origin is `https:`, or `http:` on a loopback host.
- A mirror's URL follows the same rule, written exactly as a URL parser writes it back. Its credential is one of the settings, sent as Basic to that credential's one origin.
- The rule compares origins as text and resolves no name. Where a listed name points is the operator's to know.
- No redirect is followed, by a delivery or by a mirror's Git call.

A delivery that fails is tried again, eight attempts in all, then given up, audited as `"hook.dead"` and reported as `hook-dead`. A mirror's `"lastError"` in the API holds the end of what the remote's Git said, with credentials removed: text the remote chose, to be escaped by any page that shows it.

## Backups

A backup target is a directory ([`FORGE_BACKUP_DIR`](#environment)), an S3-compatible store (the variables that start [`FORGE_BACKUP_S3_`](#environment)), or a [`BackupStore`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-BackupStore) of your own in the [`backupStore`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeOptions-prop-backupStore) option, which wins over the environment's. Pass one yourself, built with [`s3BackupStore`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-s3BackupStore), for an S3 store with a role's temporary keys. A directory store links each object into place, so its file system must make hard links, which FAT does not.

Every [`FORGE_BACKUP_EVERY`](#environment) a turn writes one set: a marker, a bundle of every ref of each repository, a consistent copy of the database, and last a manifest that names each object with its size and SHA-256. A set is complete when its manifest exists, and only then.

**A set holds neither the settings nor any secret of the environment**, so keep both elsewhere: a restore needs them. **A set is not encrypted.** Whoever reads the store reads every private repository, the people's names and addresses and the audit log, so guard it, and encrypt it at rest, as you do the volume.

| Key                                   | Holds                      |
| ------------------------------------- | -------------------------- |
| `started/<set>`                       | The marker, written first  |
| `sets/<set>/repositories/<id>.bundle` | One repository's bundle    |
| `sets/<set>/forge.db`                 | The database's copy        |
| `manifests/<set>.json`                | The manifest, written last |

A set's id is the UTC time its turn started, 17 digits to the millisecond. After a complete set, retention keeps the newest set of each of the last [`backupDays`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeLimits) days and the oldest of each of the last [`backupMonths`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeLimits) months, always keeps the newest, and deletes the rest. An incomplete set is deleted once it is older than 48 hours.

- **One failing bundle fails the turn**, since a set that skipped a repository would read as a backup of it. A repository with no ref is recorded without a bundle, and one deleted during the turn is left out.
- **A failed turn is tried again** up to twice, the first time after about 10 minutes. Why the last turn of this process ended is the `"error"` of `"lastBackup"` in `GET /-/api/v0/status`, such as `volume-full` or `backup-bundle-failed`, or the store's own failure.
- **What follows a complete set never fails it.** An audit record or a retention the store refuses is reported, and the set stays complete.
- **Stores that cannot copy themselves** (an [`openStores`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeOptions-prop-openStores) whose stores have no [`backup`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeStores)) give a set without a database, reported `database-not-backed-up`; that database is the consumer's to back up.
- **The volume stages one bundle at a time**, then the database's copy, and a turn needs free space for the largest repository beside [`FORGE_MIN_FREE_BYTES`](#environment).

`GET /-/api/v0/backups` lists the sets and names the target, and `POST /-/api/v0/backups` runs a backup now, answering 202 with the set's id, or 409 while a turn runs or without a target.

[`s3BackupStore`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-s3BackupStore) has the provider check every object against its length and SHA-256. Each turn first aborts the multipart uploads a crashed turn left under the prefix, which without a prefix means every such upload in the bucket: give a shared bucket a prefix of its own. [`addressing`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-S3BackupStoreOptions-prop-addressing) is `'path'` for MinIO, Ceph and most others, and `'virtual'` where the bucket is part of the host name.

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
- A restore that fails part way leaves the target empty. One whose process is ended part way leaves a file named `restore-incomplete`, and while it is there no instance starts on the directory, no token is written into it and no restore goes into it: empty the directory and restore again.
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

[`issueOwnerToken`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-issueOwnerToken) writes a token of an owner straight into an instance's stores: how an operator who holds the host gets a credential back, and how a test gets one without a browser. Whoever can run it can already write the data directory, so it grants nothing new. It runs beside a live instance, which accepts the token at once, the token works before that owner has ever signed in, and the limit of [`tokens`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeLimits) a person may hold does not apply, so that lost tokens never lock an owner out. `forge token` is the same call from a shell.

## Maintenance and Git children

Every six hours, and once after each start, the instance walks its repositories under each one's lock: it removes what a cut push or fetch left behind, records any ref that changed without a push, packs with `git gc --auto` and measures the size the API shows. Then it empties the trash of repositories deleted more than [`trashDays`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeLimits) ago, removes profiles idle for [`profileIdleDays`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-ForgeLimits) of people who are no owner, hold no live token and collaborate on nothing, and deletes tokens that expired more than 30 days ago.

Git runs as child processes in three pools: [`FORGE_GIT_CHILDREN`](#environment) for the transport, [`FORGE_BROWSE_CHILDREN`](#environment) for the pages, and one for mirrors, backups and maintenance, which take turns. A child that passes its time bound is ended with everything it started. Each child leads a process group of its own, so a terminal's Ctrl-C does not reach Git: Forge ends its children when it stops, and a supervisor that kills Forge outright should end the whole service, as a container's stop does.

## Reports

What an instance reports goes where [`runService`](https://www.hyperfrontend.dev/docs/libraries/server/#api-runService) writes its lines, which is inside [`runForge`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-runForge) and the command. The codes this entry adds for an operator to act on:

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
