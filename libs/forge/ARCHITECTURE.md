# Architecture

How [`@hyperfrontend/forge`](https://www.hyperfrontend.dev/docs/libraries/forge/) keeps a tool from naming a repository host, by cutting what it asks of a host into small capability contracts. The capabilities are the addresses of a repository's pages, its change requests, the CI job a process runs in, its releases and the state of a pipeline run. Code that implements a contract over one host's API is called an adapter here, and the package has adapters for GitHub, GitLab and Forgejo. Running Forge itself, the Git host in [`/service`](https://www.hyperfrontend.dev/docs/libraries/forge/service/), is covered by its own manual.

## System Overview

```mermaid
---
config:
  theme: base
  themeVariables:
    fontSize: 12px
---
flowchart TB
    Composition["composition root<br/><i>the one place that names a host</i>"]
    AnyHost["/any-host<br/><i>the adapter a value or a CI job names</i>"]
    Adapters["/github, /gitlab, /forgejo, /forge, /runs/client<br/><i>one host's API each</i>"]
    Consumer["consumer<br/><i>a tool, a pipeline, a site</i>"]
    Contracts["contracts: root entry, /address, /hosts, /runs<br/><i>no Node.js built-in, no network</i>"]
    Composition -->|"imports"| AnyHost
    Composition -->|"or imports"| Adapters
    AnyHost -->|"dispatches to"| Adapters
    Composition -->|"hands capabilities to"| Consumer
    Adapters -->|"implement"| Contracts
    Consumer -->|"is typed against"| Contracts
```

Every entry but [`/forge`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/) and [`/service`](https://www.hyperfrontend.dev/docs/libraries/forge/service/) runs wherever JavaScript does. None of them imports a Node.js built-in, and only the adapters open a connection, when a member is called. Verifying a webhook needs `crypto.subtle`, which a browser gives only to a secure context. [`/forge`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/) also checks a signature with `node:crypto`, and [`/service`](https://www.hyperfrontend.dev/docs/libraries/forge/service/) is a server that starts `git`, so both need Node.js.

## Design Principles

### 1. One contract per capability, composed per capability

No type in the package is "the host". A tool that needs change requests takes [`ChangeRequests`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ChangeRequests); one that writes run state takes [`RunStatus`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-RunStatus). A composition root asks one factory per capability, and the factories need not belong to the same host: addresses can come from one host and change requests from another, and only the root changes when one of them moves.

```typescript
// ✅ a consumer takes the one capability it uses
import type { ChangeRequests } from '@hyperfrontend/forge'

export async function labelsOf(changeRequests: ChangeRequests, id: string): Promise<readonly string[]> {
  return (await changeRequests.get(id))?.labels ?? []
}
```

```typescript
// ❌ a consumer that takes a whole provider can never be given two
interface Provider {
  changeRequests: unknown
  releases: unknown
  runs: unknown
}

export declare function labelsOf(provider: Provider, id: string): Promise<readonly string[]>
```

### 2. A capability a host lacks is null with a reason, never a stub

A factory answers a [`Capability`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-Capability): the real thing, or `null` and one sentence a composition root prints once. A consumer that holds a value holds something that works. Inside a capability that is present, a member some host cannot do is typed as nullable, and its documentation says what `null` means.

```typescript
// ✅ the absence is in the answer, and the consumer decides what it costs
import type { Capability, Releases } from '@hyperfrontend/forge'
import { absent } from '@hyperfrontend/forge'

export function releases(): Capability<Releases> {
  return absent('This host has no release pages.')
}
```

```typescript
// ❌ a stand-in that resolves as if it had worked hides the gap from every caller
import type { Releases } from '@hyperfrontend/forge'

export const releases: Releases = {
  find: async () => null,
  create: async (release) => ({ tag: release.tag, url: '' }),
  attach: null,
}
```

### 3. Not there resolves null; a failed call rejects with one kind of error

A read of a thing that does not exist resolves `null`, and a write to one is refused. Everything else rejects with an error [`isForgeError`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-isForgeError) recognises. It is recognised by a mark under a registered symbol, not by a class: a published build of a consumer carries its own copy of this package, and `instanceof` across two copies is false.

Its [`kind`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ForgeError-prop-kind) is one of three: the other side refused and a retry changes nothing, it was unavailable, or it asked the caller to wait, for [`retryAfterMs`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ForgeError-prop-retryAfterMs) when it said how long.

### 4. No host's word in a contract

The contracts say change request, run, attempt, leg, phase and outcome. An id is text, and a repository is an origin and a path. No contract carries one host's limit: an adapter shortens what its host cannot hold, or passes the host's refusal on where shortening would change what the text says, as with a release's notes. A point in history carries its kind ([`Revision`](https://www.hyperfrontend.dev/docs/libraries/forge/address/#api-Revision)), because some hosts write a branch, a tag and a commit into an address differently.

### 5. An address a host has no page for is a null answer

Every member of [`WebAddresses`](https://www.hyperfrontend.dev/docs/libraries/forge/address/#api-WebAddresses) that writes an address answers `string | null`. A scheme writes the addresses somebody has confirmed and answers `null` for the rest, so a caller never links to a page that may not exist.

### 6. Only a composition root names a host

A consumer imports the contracts anywhere, and an adapter or [`/any-host`](https://www.hyperfrontend.dev/docs/libraries/forge/any-host/) only at its composition root. [`/hosts`](https://www.hyperfrontend.dev/docs/libraries/forge/hosts/) names every host because it is the list of them, but it writes addresses and reaches no API. The imports keep to that order, as [Module Composition](#module-composition) shows: no contract imports an adapter, and no adapter imports another host's.

### 7. A host's difference is said, never smoothed over

Each member of a contract means the same on every host: the same arguments, a `null` for the same absence, the same three kinds of failure. Where a host answers differently, its adapter keeps the host's behaviour and its page says so. No adapter waits, retries or widens a rule to look like another host, because a caller cannot reason about a delay or a borrowed permission it cannot see. The differences a caller meets:

| Change requests                | GitHub                                                                                            | GitLab                       | Forgejo                                                |
| ------------------------------ | ------------------------------------------------------------------------------------------------- | ---------------------------- | ------------------------------------------------------ |
| The token                      | Reads and writes pull requests                                                                    | The scope named api          | Writes repositories and issues, and reads its own user |
| The server, when none is named | github.com                                                                                        | gitlab.com                   | None: FORGEJO_SERVER_URL is required                   |
| A commit's change request      | May answer `null` for a few seconds after the merge, and does for one squashed or rebased by hand | Also finds a squashed commit | The one whose merge made the commit                    |
| Whose note a call replaces     | An app's bot, or an owner, a member or a collaborator of the repository                           | The token's own user         | The token's own user                                   |

| The CI job                            | GitHub                 | GitLab                                                                                                     | Forgejo                                  |
| ------------------------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| The attempt                           | The run's attempt      | The job's retries and one, from GitLab 19.3                                                                | The run's attempt                        |
| What a change run checks out          | The merge              | The merge or the head, by the pipeline's event type                                                        | The head                                 |
| A summary                             | Yes                    | None                                                                                                       | From Forgejo 17 with Forgejo Runner 13.2 |
| Annotations                           | Yes                    | None                                                                                                       | None                                     |
| The jobs, and starting a run          | Yes                    | None                                                                                                       | Yes                                      |
| A workload token                      | Requested per audience | Declared per audience                                                                                      | Requested per audience                   |
| The repository on a fork's change run | The base repository    | The target project, though the pipeline runs in the fork and sees the fork's variables, its token included | The base repository                      |

| A webhook delivery | GitHub                                                             | GitLab                                                        | Forgejo                                                                                                                  | Forge                                                             |
| ------------------ | ------------------------------------------------------------------ | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| Ref events         | `'push'`                                                           | `'Push Hook'`, `'Tag Push Hook'`                              | `'push'`                                                                                                                 | `'push'`, `'tag'`                                                 |
| Run events         | `'workflow_run'`                                                   | `'Pipeline Hook'`                                             | Two families, the workflow run events and the deprecated action run events, each completed run in both: subscribe to one | None                                                              |
| Its key            | The SHA-256 of the body, which identical bodies share              | `webhook-id`, else `Idempotency-Key`, else the body's SHA-256 | The SHA-256 of the body, which identical bodies share                                                                    | The body's own delivery id; for another event, the body's SHA-256 |
| A run's ref name   | The head branch, a fork's on a pull request's run, or a tag's name | The branch or the tag                                         | The branch's or the tag's short name, or `#<number>` on a pull request's run                                             | None                                                              |

| Releases               | GitHub                                  | GitLab                                           | Forgejo                                                          |
| ---------------------- | --------------------------------------- | ------------------------------------------------ | ---------------------------------------------------------------- |
| A prerelease           | Marked                                  | Not marked: GitLab has no such mark              | Marked                                                           |
| A file                 | Attached to the release, below 2 GiB    | Published to the package registry, and linked    | Attached to the release, within the operator's bound             |
| Replacing a file       | Removes the old one, then sends the new | Publishes beside the old one; the link stays     | Sends the new one, then removes the old                          |
| What stands in the way | An immutable release takes no file      | A protected tag needs a token that may create it | One release per tag, a draft or another case of the tag included |

## Module Composition

| Entry                                                                                                                                                                                                                       | Holds                                                                                                                                           | Imports of the package                                                                                                                                                                   |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| root                                                                                                                                                                                                                        | The capability rule, the error, and the contracts of change requests, a CI host, releases and a webhook's event                                 | The type of a repository's address, which it also exports, so a consumer that takes a capability and its repository imports from one place                                               |
| [`/address`](https://www.hyperfrontend.dev/docs/libraries/forge/address/)                                                                                                                                                   | A repository's address, the parser of a Git remote, and the contract a host's address scheme meets                                              | None                                                                                                                                                                                     |
| [`/hosts`](https://www.hyperfrontend.dev/docs/libraries/forge/hosts/)                                                                                                                                                       | The address scheme of every known host, and finding the host and repository of a remote or a page                                               | [`/address`](https://www.hyperfrontend.dev/docs/libraries/forge/address/)                                                                                                                |
| [`/runs`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/)                                                                                                                                                         | The run model, its contracts, and the documents of a run-state service with their checks and paths                                              | None. It repeats one union of the root entry's, the trigger of a run, rather than import it                                                                                              |
| [`/runs/client`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/client/)                                                                                                                                           | The run contracts over a run-state service's HTTP interface                                                                                     | [`/runs`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/), and the root entry for the error and the type of a CI host                                                          |
| [`/github`](https://www.hyperfrontend.dev/docs/libraries/forge/github/), [`/gitlab`](https://www.hyperfrontend.dev/docs/libraries/forge/gitlab/), [`/forgejo`](https://www.hyperfrontend.dev/docs/libraries/forge/forgejo/) | One host's change requests, releases, webhooks and CI job, and the variables its token is read from                                             | The root entry, [`/address`](https://www.hyperfrontend.dev/docs/libraries/forge/address/), [`/runs`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/), and the calls they share |
| [`/forge`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/)                                                                                                                                                       | Forge's push event and its webhooks, and a factory per capability Forge lacks, each absent with its reason                                      | The root entry, [`/runs`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/) for the contracts' types, and the signature calls the adapters share                                 |
| [`/any-host`](https://www.hyperfrontend.dev/docs/libraries/forge/any-host/)                                                                                                                                                 | A webhook from whichever host sent it, the CI host a job runs on, and its repository's change requests and releases through that host's adapter | The root entry and every adapter, Forge's through the files that need no built-in. No entry imports it                                                                                   |
| [`/service`](https://www.hyperfrontend.dev/docs/libraries/forge/service/)                                                                                                                                                   | Forge as a Git host to run: the definition and its runner, the settings, backups, restore and owner tokens                                      | None                                                                                                                                                                                     |

## Data Flow

Writing an address asks no network. [`/hosts`](https://www.hyperfrontend.dev/docs/libraries/forge/hosts/) finds the host of a remote by a fixed order, and that host's scheme reads the repository and writes its addresses, `null` where the host has no such page.

A run's state goes the other way. A writer checks a document with [`checkWire`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-checkWire) and sends it to the path [`runStatePaths`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-runStatePaths) answers, and the service runs the same check before it stores anything. Two documents are the same content when [`canonicalJson`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-canonicalJson) writes the same text for both, which makes a write safe to send twice.

A call on a host goes the same way for the three adapters, and only the first and the last step know which host it is:

1. The factory reads its [`HostEnvironment`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-HostEnvironment) and answers the capability or why there is none. It asks the host nothing: a token over plain HTTP, or a path that is no repository's, is found here.
2. The shared calls send the request.
3. An answer that is a failure becomes the one error. A wait is told from a refusal by what the host says about its limit, since one host answers both with the same status.
4. The host's dialect reads the record. A host is asked to filter, and every record is checked again here: a fork's branch may have the name of one of this repository's.

### What every adapter keeps

Since the three adapters send every call through the same shared calls, these hold on GitHub, GitLab and Forgejo alike. Each host's page says only where its host adds to them.

- **The token goes to one origin.** A redirect is followed on the same origin only, which is what a renamed repository answers. An address a host writes in its answer, for a next page or an upload, is never requested.
- **An incomplete answer is an error.** A list is read to its end, and one of more than 10,000 records rejects. So does an answer of more than 32 MiB, or a request that takes longer than 30 seconds.
- **A failure quotes the host**, in one line, with the token cut out.
- **A note is found by its first line**, the HTML comment `<!-- forge-note:preview -->` for the key preview. A key is lower-case words joined by hyphens. A tool that keeps its own notes passes its own prefix as [`notePrefix`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ChangeRequestOptions-prop-notePrefix), so the notes of two tools never meet. Two calls at the same moment may post two notes, and the next call for the key keeps one.
- **A tag is held to Git's rule for the name of a ref.** A tag the rule refuses cannot be on any host, so [`find`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-Releases-method-find) answers `null` for it, and [`create`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-Releases-method-create) and [`attach`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-Releases-prop-attach) refuse it.
- **A release's file is checked before any call**, by one rule, so one script attaches the same file on every host. Its name is at most 255 ASCII letters, digits, `.`, `-` and `_`, neither starting nor ending with `.`. Its media type is a `type/subtype`. Its size is a whole number of bytes, within the host's own bound.
- **A file is sent as a stream** of the bytes [`content`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ReleaseAsset-prop-content) gives, with its size as the length. Content that gives more bytes or fewer is refused. Without a [`fetch`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-HostEnvironment-prop-fetch) of your own, [`attach`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-Releases-prop-attach) is `null` where the global one sends no stream, as in most browsers; a `fetch` of your own must send the stream with its length.
- **An upload is bounded by its progress**: it fails after 30 seconds without the next part of the file, and 30 seconds from the last part to the end of the answer.

## Core Interfaces

A [`Capability`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-Capability), as a factory answers it:

```typescript
interface Present<C> {
  readonly value: C
  readonly reason: null
}

interface Absent {
  readonly value: null
  readonly reason: string
}

type Capability<C> = Present<C> | Absent
```

What a host's address scheme exports, an [`AddressScheme`](https://www.hyperfrontend.dev/docs/libraries/forge/address/#api-AddressScheme):

```typescript
import type { ParsedRemote, RepositoryAddress, WebAddresses } from '@hyperfrontend/forge/address'

interface AddressScheme {
  readonly kind: string
  claims(hostname: string): 'exact' | 'likely' | null
  repository(remote: ParsedRemote, origin: string): RepositoryAddress | null
  repositoryOfPage(page: URL): RepositoryAddress | null
  addresses(repository: RepositoryAddress): WebAddresses
}
```

## Links

- [Package overview](./README.md): what the package is and a first example
- [Make a tool work with any Git host](https://www.hyperfrontend.dev/docs/guides/make-a-tool-work-with-any-git-host/): the contracts applied from a composition root
- [Receive your Git host's webhooks safely](https://www.hyperfrontend.dev/docs/guides/receive-your-git-hosts-webhooks-safely/): a receiver for any host's webhooks
- [`/service`](./src/service/README.md): the manual of a Forge instance
