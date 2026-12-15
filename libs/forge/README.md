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
</p>

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/libraries/forge/">
    <img width="640" height="360" src="https://www.hyperfrontend.dev/media/forge-anvil/hero.gif" alt="An anvil drawn in the package's mark stands on a floor over the repositoryAt chip, a hammer raised beside it; three hollow pieces cut in unlike shapes, a jagged shard over github.com, a stepped block over gitlab.com and a round pebble over codeberg.org, are each thrown in from the left and up onto the anvil, where the hammer swings down, sparks fly and the host's name goes out; what lies on the anvil each time is the same solid bar, glowing white, then amber and violet as it cools to blue, and the three identical bars come to rest in an even row over the RepositoryAddress chip">
  </a>
</p>

Host your own Git repositories, control who has access, and mirror them to GitHub or any other host.

• 👉 See [**documentation**](https://www.hyperfrontend.dev/docs/libraries/forge/)

• 👉 See [**guides & tutorials**](https://www.hyperfrontend.dev/docs/guides/?package=%40hyperfrontend%2Fforge)

## What is @hyperfrontend/forge?

[`@hyperfrontend/forge`](https://www.hyperfrontend.dev/docs/libraries/forge/) is becoming a Git host of your own: one that holds your repositories, decides who may read and push them, and keeps a mirror on GitHub or any other host. It starts with what such a host and every tool around it have to agree on, so a tool works with whichever host a repository lives on, be it GitHub, GitLab, Bitbucket, Azure DevOps, Codeberg or a server you run yourself, without its code naming any of them.

Today it does one job in full: links. Give it a Git remote and it tells you which repository that is, then writes the correct link to a commit, a comparison of two versions, a file at a line, an issue or a pull request, in the form that host uses.

For everything else a host does (pull requests, pipeline runs, releases) it defines one TypeScript interface per job, so the same code can run against any host that has an implementation of it. Two of them have an implementation here: pull requests, on GitHub, GitLab and Forgejo, and the state of pipeline runs, through the client of a run-state service. It does not replace `git`, a host's own SDK or a CI system.

### Key Features

- **Correct links on any host** - From a Git remote to the link for a commit, a comparison, a file at a line, an issue or a pull request, written the way that host writes it
- **Five kinds of host, and your own** - GitHub, GitLab, Bitbucket, Azure DevOps and Forgejo servers such as Codeberg are known by hostname, a self-hosted server by its name or by declaring it, and any other host by the formats you pass
- **Every spelling of a remote** - HTTPS, SSH and the shorthand a package manifest uses, with nested groups and ports read for what they mean
- **One interface per job a host does** - Pull requests, the machine that runs a pipeline, the state of a pipeline run and releases, each a small TypeScript contract that a host-specific implementation fulfils
- **No pretend support** - A job a host cannot do is null with a one-sentence reason, so nothing calls a stand-in that quietly does nothing
- **One error for every host** - A failed call rejects as refused, unavailable or told to wait, recognised across copies of the package without a class
- **Run state as data** - The model of a pipeline run, its plan, legs and tasks, with the check, the bounds and the paths a writer, a reader and a service share
- **Runs anywhere JavaScript does** - No Node.js built-in outside the [`/forge`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/) and [`/service`](https://www.hyperfrontend.dev/docs/libraries/forge/service/) entries, no network outside the run-state client and the pull request entries, and browser bundles of the main entry

### Architecture Highlights

- **No type is "the host"**: each capability is a contract of its own, and a composition root may take addresses from one host and change requests from another.
- **An address a host has no page for is a null answer**: a scheme writes the addresses somebody has confirmed and answers null for the rest, so a caller never links to a page that may not exist.
- **Not there is null, failed is an error**: every asynchronous member resolves null for a thing that does not exist and rejects for everything else.
- **No entry re-exports another**: a consumer that imports the address model loads nothing of the run model.

The [architecture guide](https://www.hyperfrontend.dev/docs/libraries/forge/architecture/) covers the tiers and what each may import, how a hostname is resolved, and why the contracts are cut per capability.

## Why Use @hyperfrontend/forge?

Most tools are written for one Git host: a link template here, an API call there. Supporting a second host, or moving to another, then means finding and changing every one of those places. A host's SDK does not help, because it speaks to that host alone. This package gives a tool one model for all of them, so the host becomes a value the tool is handed and not something its code spells out. What it calls a host for is small in turn: it opens and finds a pull request and keeps a note on one, and it will not review, merge or publish a release for you.

### A changelog or a manifest that links correctly on any host

A compare link is three dots on one host, two dots in reverse order on another, and a query on a third. A file link needs the kind of revision on one host and not on the others. The address model takes a revision with its kind and writes what the host expects.

### A missing capability you can see

When a host cannot do something, the factory's answer says so in a sentence the tool prints once. The alternative, a stand-in that resolves as if it had worked, hides the gap until someone wonders why nothing happened.

### One definition of a run's state

A pipeline that writes its state, a page that reads it and a service that stores it check a document with the same function against the same bounds, and write a resource's path with the same function. The client reads and writes that state on the global `fetch`, and sends a write again by the service's rule for each answer.

## Installation

```bash
npm install @hyperfrontend/forge
```

Requires Node.js 22.24 or later. The published package installs no other package.

## Quick Start

Read the repository a remote names, then write addresses for it. The same code serves every known host:

```typescript
import { addressesOf, repositoryAt } from '@hyperfrontend/forge/hosts'

const repository = repositoryAt('git@github.com:acme/app.git')

if (repository !== null) {
  const addresses = addressesOf(repository)

  addresses.commit('4f2a9c1')
  // => 'https://github.com/acme/app/commit/4f2a9c1'

  addresses.compare({ kind: 'tag', name: 'v1.1.0' }, { kind: 'tag', name: 'v1.2.0' })
  // => 'https://github.com/acme/app/compare/v1.1.0...v1.2.0'

  addresses.file({
    revision: { kind: 'branch', name: 'main' },
    path: 'src/index.ts',
    lines: { from: 12, to: null },
  })
  // => 'https://github.com/acme/app/blob/main/src/index.ts#L12'

  addresses.changeRequest('42')
  // => 'https://github.com/acme/app/pull/42'
}
```

With `git@gitlab.com:acme/app.git` the same calls answer GitLab's addresses, the last one `https://gitlab.com/acme/app/-/merge_requests/42`. A member answers `null` where the host has no such page.

A capability that needs a host's API is taken from a factory, which answers the capability or the reason it is missing:

```typescript
import type { Capability, Releases } from '@hyperfrontend/forge'
import { absent, isForgeError } from '@hyperfrontend/forge'

// A factory for a host that has no release pages. One for a host that has them answers present(...).
const releases: Capability<Releases> = absent('This host has no release pages.')

if (releases.value === null) {
  console.log(releases.reason)
} else {
  try {
    await releases.value.create({
      tag: 'v1.2.0',
      title: 'v1.2.0',
      notes: 'Fixes.',
      prerelease: false,
    })
  } catch (error) {
    if (isForgeError(error) && error.kind === 'limited') console.log(`Told to wait ${error.retryAfterMs} ms.`)
    else throw error
  }
}
```

## API Overview

| Entry                                                                                                 | Holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`@hyperfrontend/forge`](https://www.hyperfrontend.dev/docs/libraries/forge/)                         | [`present`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-present) and [`absent`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-absent), [`forgeError`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-forgeError) and [`isForgeError`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-isForgeError), and the contract types [`ChangeRequests`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ChangeRequests), [`CiHost`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-CiHost) and [`Releases`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-Releases)                                                                                                     |
| [`@hyperfrontend/forge/address`](https://www.hyperfrontend.dev/docs/libraries/forge/address/)         | The address model, [`parseRemote`](https://www.hyperfrontend.dev/docs/libraries/forge/address/#api-parseRemote), [`originOf`](https://www.hyperfrontend.dev/docs/libraries/forge/address/#api-originOf), [`baseOf`](https://www.hyperfrontend.dev/docs/libraries/forge/address/#api-baseOf) and [`customAddresses`](https://www.hyperfrontend.dev/docs/libraries/forge/address/#api-customAddresses). It names no host                                                                                                                                                                                                                                                                                                           |
| [`@hyperfrontend/forge/hosts`](https://www.hyperfrontend.dev/docs/libraries/forge/hosts/)             | The known hosts: [`hostOf`](https://www.hyperfrontend.dev/docs/libraries/forge/hosts/#api-hostOf), [`repositoryAt`](https://www.hyperfrontend.dev/docs/libraries/forge/hosts/#api-repositoryAt), [`repositoryOfPage`](https://www.hyperfrontend.dev/docs/libraries/forge/hosts/#api-repositoryOfPage), [`addressesOf`](https://www.hyperfrontend.dev/docs/libraries/forge/hosts/#api-addressesOf) and [`fromPackageShorthand`](https://www.hyperfrontend.dev/docs/libraries/forge/hosts/#api-fromPackageShorthand)                                                                                                                                                                                                               |
| [`@hyperfrontend/forge/github`](https://www.hyperfrontend.dev/docs/libraries/forge/github/)           | [`githubChangeRequests`](https://www.hyperfrontend.dev/docs/libraries/forge/github/#api-githubChangeRequests): the pull requests of a repository on GitHub as [`ChangeRequests`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ChangeRequests) over the REST API, on the global `fetch`, and [`githubEnvironment`](https://www.hyperfrontend.dev/docs/libraries/forge/github/#api-githubEnvironment), which reads the token from environment variables                                                                                                                                                                                                                                                                 |
| [`@hyperfrontend/forge/gitlab`](https://www.hyperfrontend.dev/docs/libraries/forge/gitlab/)           | [`gitlabChangeRequests`](https://www.hyperfrontend.dev/docs/libraries/forge/gitlab/#api-gitlabChangeRequests): the merge requests of a project on GitLab as [`ChangeRequests`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ChangeRequests) over the REST API, on the global `fetch`, and [`gitlabEnvironment`](https://www.hyperfrontend.dev/docs/libraries/forge/gitlab/#api-gitlabEnvironment), which reads the token from environment variables                                                                                                                                                                                                                                                                   |
| [`@hyperfrontend/forge/forgejo`](https://www.hyperfrontend.dev/docs/libraries/forge/forgejo/)         | [`forgejoChangeRequests`](https://www.hyperfrontend.dev/docs/libraries/forge/forgejo/#api-forgejoChangeRequests): the pull requests of a repository on Forgejo, Codeberg among its instances as [`ChangeRequests`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ChangeRequests) over the REST API, on the global `fetch`, and [`forgejoEnvironment`](https://www.hyperfrontend.dev/docs/libraries/forge/forgejo/#api-forgejoEnvironment), which reads the token from environment variables                                                                                                                                                                                                                            |
| [`@hyperfrontend/forge/runs`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/)               | The run model, [`RunStatus`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-RunStatus), [`RunRecords`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-RunRecords) and [`RunSink`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-RunSink), with [`checkWire`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-checkWire), [`canonicalJson`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-canonicalJson), [`runStatePaths`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-runStatePaths) and [`badgeAddress`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-badgeAddress)                                                    |
| [`@hyperfrontend/forge/runs/client`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/client/) | [`runStateClient`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/client/#api-runStateClient): [`RunStatus`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-RunStatus) and [`RunRecords`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-RunRecords) over a run-state service's HTTP interface, on the global `fetch`                                                                                                                                                                                                                                                                                                                                                                       |
| [`@hyperfrontend/forge/forge`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/)             | What a webhook receiver of a Forge instance needs: [`checkPushEvent`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/#api-checkPushEvent) and [`verifyPushSignature`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/#api-verifyPushSignature) for the push event, and the capabilities Forge lacks, each absent with its reason. Node.js only                                                                                                                                                                                                                                                                                                                                                               |
| [`@hyperfrontend/forge/service`](https://www.hyperfrontend.dev/docs/libraries/forge/service/)         | Forge as a service that hosts Git repositories: [`runForge`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-runForge) and [`defineForge`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-defineForge), the backup stores [`directoryBackupStore`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-directoryBackupStore) and [`s3BackupStore`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-s3BackupStore), and the commands [`restoreForge`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-restoreForge) and [`issueOwnerToken`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#api-issueOwnerToken). Node.js only, with Git |

Each entry's page lists every export. The package's command, [`forge serve --settings forge.json`](https://www.hyperfrontend.dev/docs/libraries/forge/service/#the-command), runs the service entry without code. Which addresses each host writes is a table on the page of the hosts entry.

## Limitations

- **Most jobs of a host are contracts only.** Change requests have an implementation for GitHub, GitLab and Forgejo. The CI host, a host's display of run state and releases have none here: something else must implement them against a host's API.
- **Not every host has every address.** Bitbucket and Azure DevOps write few, Forgejo writes none for the default branch, and Forge has no issues or change requests. Each gap is a `null` answer.
- **A self-managed host is found by its name or by being declared.** A hostname that carries no host's word resolves to nothing until the caller declares it.
- **An address read back takes the revision for one segment.** A file on a branch whose name holds a slash reads back with a wrong path, and only the addresses of GitHub, GitLab and Forge are read back at all.

## Compatibility

Support is per entry point. The root entry and the [`/address`](https://www.hyperfrontend.dev/docs/libraries/forge/address/), [`/hosts`](https://www.hyperfrontend.dev/docs/libraries/forge/hosts/), [`/github`](https://www.hyperfrontend.dev/docs/libraries/forge/github/), [`/gitlab`](https://www.hyperfrontend.dev/docs/libraries/forge/gitlab/), [`/forgejo`](https://www.hyperfrontend.dev/docs/libraries/forge/forgejo/), [`/runs`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/) and [`/runs/client`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/client/) entries run on Node.js, in a browser and in a web worker, and import no Node.js built-in; the run-state client and the three hosts' entries need the global `fetch`, which each of them has. The [`/forge`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/) entry runs on Node.js only, and the [`/service`](https://www.hyperfrontend.dev/docs/libraries/forge/service/) entry on Node.js only, with Git: it loads on the package's floor, and its default stores need Node.js 24. The main entry also ships as IIFE and UMD bundles under the global [`HyperfrontendForge`](https://www.hyperfrontend.dev/docs/libraries/forge/).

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
