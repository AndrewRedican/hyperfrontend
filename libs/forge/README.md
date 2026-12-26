# @hyperfrontend/forge

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project=lib-forge" alt="Build">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/coverage.svg?project=lib-forge" alt="Coverage">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/forge">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/forge/version.svg" alt="npm version">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/sizes/forge/">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/forge/size.svg" alt="Size">
  </a>
</p>
<p align="center">
  <!-- ALL-CONTRIBUTORS-BADGE:START - Do not remove or modify this section -->
  <a href="#contributors">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/contributors.svg" alt="All Contributors">
  </a>
  <!-- ALL-CONTRIBUTORS-BADGE:END -->
  <a href="https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/forge/license.svg" alt="License">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/forge">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/forge/downloads.svg" alt="npm downloads">
  </a>
  <a href="https://github.com/AndrewRedican/hyperfrontend">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/stars.svg" alt="GitHub stars">
  </a>
  <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/forge/node.svg" alt="Node Version">
  <a href="https://www.hyperfrontend.dev/docs/sizes/forge/#exports">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/forge/tree-shaking.svg" alt="Tree Shakeable">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/sizes/forge/">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/forge/unpacked.svg" alt="Unpacked size">
  </a>
</p>

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/libraries/forge/">
    <img width="640" height="360" src="https://www.hyperfrontend.dev/media/forge-mirror/hero.gif" alt="A laptop, a tall panel over the forge serve chip and a smaller panel over github.com stand on one floor, joined by two wires; a commit leaves the laptop, lands at the top of the branching history in the tall panel, and a copy of it goes on to the small one; then github.com goes dark, its panel an empty dashed outline and the wire to it cut, while two more commits are pushed and land in the tall panel as before and their copies wait at the break; github.com comes back, the copies cross, and both panels hold the same history">
  </a>
</p>

Host your own Git repositories, control who has access, and mirror them to GitHub or any other host.

• 👉 See [**documentation**](https://www.hyperfrontend.dev/docs/libraries/forge/)

• 👉 See [**guides & tutorials**](https://www.hyperfrontend.dev/docs/guides/?package=%40hyperfrontend%2Fforge)

## What is @hyperfrontend/forge?

[`@hyperfrontend/forge`](https://www.hyperfrontend.dev/docs/libraries/forge/) is a Git host you run yourself. Start it with one command and it serves your repositories to ordinary `git`, decides who may read and push each one, shows them as web pages, keeps a mirror on GitHub or elsewhere, and backs itself up. It is one Node.js process and one disk: no database server and no container platform.

It is also the library to reach for when a tool has to work with other people's hosts. Give it a Git remote and it writes the correct link to a commit, a file or a pull request on whichever host that is, and it opens and finds pull requests on GitHub, GitLab and Forgejo through one interface.

The host keeps and shares code. Issues, pull requests of its own, CI and SSH access are not part of it, so a team that reviews on GitHub keeps reviewing there, on the mirror.

### Key Features

- **Your repositories, on your server** - Clone, fetch and push over HTTP with any Git client, with a web page for every file, commit and comparison
- **Access you decide** - Public and private repositories, collaborators who read or write, sign-in through a provider you choose such as Google, and tokens with a scope and an end date
- **Mirrors both ways** - Follow a repository hosted elsewhere, or send yours on to GitHub after every push, tried again while GitHub is down
- **Backups that restore** - Every repository and the database on a schedule, to a directory or any S3-compatible store, each object checked by its digest before a restore uses it
- **A signed webhook for each push** - So your CI or your deployment can follow your own host, with a function that verifies the signature
- **Correct links on any host** - From a Git remote to the address of a commit, a comparison, a file at a line or a pull request on GitHub, GitLab or Forgejo, hosted or your own, and fewer of them on Bitbucket and Azure DevOps
- **Pull requests through one interface** - The same code opens, finds and annotates them on GitHub, GitLab and Forgejo, and a CI job reaches its own repository's with nothing declared
- **Webhooks verified and read on every host** - One call checks a delivery from GitHub, GitLab, Forgejo or Forge in constant time, then reads a push or a CI run into the same event on every host
- **No pretend support** - A thing a host cannot do is null with a one-sentence reason, so nothing quietly does nothing

### Architecture Highlights

- **A restore is whole or it does not start**: an interrupted one leaves a mark that the service and every command refuse.
- **Mirrors and webhooks go where you allow**: each reaches an origin named in the settings, and no redirect is followed.
- **Secrets stay out of the settings**: the file names the variable that holds each one, and a token is stored only as its hash.
- **You load what you import**: the link and pull request entries use no Node.js built-in and bring none of the service with them.

The [service manual](https://www.hyperfrontend.dev/docs/libraries/forge/service/) covers running an instance, and the [architecture guide](https://www.hyperfrontend.dev/docs/libraries/forge/architecture/) how the host contracts are cut.

## Why Use @hyperfrontend/forge?

Your code's only complete copy is often on a host somebody else runs, where an outage, a locked account or a change of terms stops your work. Self-hosting usually means a full platform such as GitLab or Forgejo, with its own database, upgrades and permissions to look after. Forge does the part that protects you, holding and serving the repositories, and leaves out what a platform adds. If you want issues and code review on your own server, use one of those instead.

### Leave a host without rewriting your tools

A changelog generator, a release script or a bot usually spells out one host: a link template here, an API call there. Here the host is a value your tool is handed, so moving a repository changes the remote and not the code.

### Start beside what you have

Nothing has to move on the first day. Let Forge follow a repository on GitHub, and you have a second copy that is served, backed up and current. Make it the one you push to when you are ready.

## Installation

```bash
npm install @hyperfrontend/forge
```

Running the service needs Node.js 24 and Git 2.32 or later. The link and pull request entries need Node.js 22.24 or later. The package installs no other package.

## Quick Start

### Host a repository

Describe the instance in a file. A sign-in provider is required, and the first owner listed is who the next command gives a token to:

```json
{
  "schema": 1,
  "site": { "name": "Acme Git" },
  "owners": [{ "issuer": "https://accounts.google.com", "subject": "your-google-subject" }],
  "namespaces": ["acme"],
  "signIn": [
    {
      "name": "google",
      "label": "Google",
      "issuer": "https://accounts.google.com",
      "clientId": "your-client-id",
      "scopes": ["openid", "email"]
    }
  ],
  "outbound": [],
  "credentials": [],
  "hookSecrets": []
}
```

Save it as `forge.json` and start it. The stand-ins above are enough to try it on your own machine, where nobody signs in:

```bash
mkdir -p data
export HOST=127.0.0.1 PORT=8080 FORGE_ORIGIN=http://127.0.0.1:8080 FORGE_DATA_DIR="$PWD/data"
export FORGE_SESSION_KEYS="k1:$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=')"
npx --no-install forge serve --settings forge.json
```

In a second terminal with the same variables, make a token, then a repository, and push to it:

```bash
TOKEN=$(npx --no-install forge token --settings forge.json \
  --scopes git:write,admin --days 1 --name first)
curl -X PUT "$FORGE_ORIGIN/-/api/v0/repositories/acme/app" \
  -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{ "visibility": "public", "defaultBranch": "main" }'
git push "http://me:$TOKEN@127.0.0.1:8080/acme/app.git" main
```

Open `http://127.0.0.1:8080/acme/app` to read it. [Host your Git repositories on your own server](https://www.hyperfrontend.dev/docs/guides/host-your-git-repositories-on-your-own-server/) goes from here to a server with a name, HTTPS and people who sign in.

### Link to any host

```typescript
import { addressesOf, repositoryAt } from '@hyperfrontend/forge/hosts'

const repository = repositoryAt('git@github.com:acme/app.git')

if (repository !== null) {
  const addresses = addressesOf(repository)

  addresses.commit('4f2a9c1')
  // => 'https://github.com/acme/app/commit/4f2a9c1'

  addresses.changeRequest('42')
  // => 'https://github.com/acme/app/pull/42'
}
```

With `git@gitlab.com:acme/app.git` the same calls answer GitLab's addresses, the last one `https://gitlab.com/acme/app/-/merge_requests/42`. A host without such a page answers `null`.

## API Overview

| Entry                                                                                                                                                                                                                       | Use it to                                                                                                                                                                  |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`/service`](https://www.hyperfrontend.dev/docs/libraries/forge/service/)                                                                                                                                                   | Run a Git host, from its command or from code, with backups, restore and owner tokens                                                                                      |
| [`/forge`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/)                                                                                                                                                       | Receive its webhooks: check a push event, verify its signature and read it                                                                                                 |
| [`/hosts`](https://www.hyperfrontend.dev/docs/libraries/forge/hosts/)                                                                                                                                                       | Turn a remote or a page's address into a repository, and write links for it                                                                                                |
| [`/address`](https://www.hyperfrontend.dev/docs/libraries/forge/address/)                                                                                                                                                   | Describe a host of your own, for links in its formats                                                                                                                      |
| [`/any-host`](https://www.hyperfrontend.dev/docs/libraries/forge/any-host/)                                                                                                                                                 | Verify and read a webhook from whichever host sent it, tell which CI host a job runs on, and reach its repository's change requests and releases, at your composition root |
| [`/github`](https://www.hyperfrontend.dev/docs/libraries/forge/github/), [`/gitlab`](https://www.hyperfrontend.dev/docs/libraries/forge/gitlab/), [`/forgejo`](https://www.hyperfrontend.dev/docs/libraries/forge/forgejo/) | Open, find and annotate pull requests on that host, publish releases with their files, verify and read its webhooks, and read the CI job a process runs in                 |
| [`/runs`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/), [`/runs/client`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/client/)                                                                      | Describe the state of a pipeline run, and read or write it at a run-state service                                                                                          |
| [root](https://www.hyperfrontend.dev/docs/libraries/forge/)                                                                                                                                                                 | The interfaces a host's implementation fulfils, and the one error every host's failure arrives as                                                                          |

Each page lists every export with its types and examples.

## Limitations

- **The host runs on Linux.** Windows and macOS are tested for development, and one instance means one process on one disk: there are no replicas.
- **HTTPS comes from a proxy.** Forge speaks plain HTTP, so a public instance stands behind Caddy, nginx or your platform's edge.
- **A backup is not encrypted.** Whoever reads the store reads every private repository, so guard it as you guard the disk.
- **Pull requests work on three hosts.** Bitbucket, Azure DevOps and Forge itself have none here. Releases are published on the same three. A CI job is read on GitHub Actions, GitLab CI and Forgejo Actions.
- **A self-managed host is known by its name or by declaring it.** A hostname that says nothing of its kind resolves to `null` until you say which it is.

## Compatibility

Support is per entry point. The root entry and the [`/address`](https://www.hyperfrontend.dev/docs/libraries/forge/address/), [`/hosts`](https://www.hyperfrontend.dev/docs/libraries/forge/hosts/), [`/github`](https://www.hyperfrontend.dev/docs/libraries/forge/github/), [`/gitlab`](https://www.hyperfrontend.dev/docs/libraries/forge/gitlab/), [`/forgejo`](https://www.hyperfrontend.dev/docs/libraries/forge/forgejo/), [`/any-host`](https://www.hyperfrontend.dev/docs/libraries/forge/any-host/), [`/runs`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/) and [`/runs/client`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/client/) entries run on Node.js, in a browser and in a web worker, and import no Node.js built-in; verifying a webhook needs `crypto.subtle`, which a browser gives only to a secure context; the run-state client, the three hosts' entries and the CI hosts [`/any-host`](https://www.hyperfrontend.dev/docs/libraries/forge/any-host/) hands back need the global `fetch`, which each of them has. The [`/forge`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/) entry runs on Node.js only, and the [`/service`](https://www.hyperfrontend.dev/docs/libraries/forge/service/) entry on Node.js only, with Git: it loads on the package's floor, and its default stores need Node.js 24. The main entry also ships as IIFE and UMD bundles under the global [`HyperfrontendForge`](https://www.hyperfrontend.dev/docs/libraries/forge/).

<!-- hf:media start id="runtimes" scene="runtimes-forge" asset="runtimes" docs="#compatibility" alt="The runtimes @hyperfrontend/forge supports" -->

| Environment     | Supported |
| --------------- | :-------: |
| Node.js >= 22   |    ✅     |
| Modern Browsers |    ⚠️     |
| Web Workers     |    ⚠️     |

<!-- hf:media end -->

| Operating System | Supported |
| ---------------- | :-------: |
| Linux            |    ✅     |
| macOS            |    ✅     |
| Windows          |    ✅     |

The Node.js floor follows the [Node.js support policy](https://www.hyperfrontend.dev/docs/node-support/).

## Part of hyperfrontend

This library is part of the [hyperfrontend](https://github.com/AndrewRedican/hyperfrontend) monorepo.

**📖 [Full documentation](https://www.hyperfrontend.dev/docs/libraries/forge)**

## License

[MIT](https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md)
