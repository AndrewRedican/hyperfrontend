# Architecture

How [`@hyperfrontend/forge`](https://www.hyperfrontend.dev/docs/libraries/forge/) keeps code from naming a repository host, by cutting everything a tool asks of a host into small capability contracts. The capabilities are the addresses of a repository's pages, change requests, the machine that runs a pipeline, the state of a run, releases. Each is one contract, and a host that lacks one says so with a reason instead of a stand-in. The package holds the contracts, the one error they reject with, the address scheme of six hosts, and the documents of a run-state service. Code that speaks to a host's API implements a contract; it is called an adapter here. The package has one adapter per host for change requests and for the CI job a process runs in, on GitHub, GitLab and Forgejo, and one for releases, on GitHub. For installation and a first example, see the [README](./README.md).

## System Overview

```mermaid
---
config:
  theme: base
  themeVariables:
    fontSize: 12px
---
flowchart LR
    subgraph Contracts["contract tier (no Node.js built-in, no network)"]
        Root["root entry<br/><i>capability rule, the error, change requests, CI host, releases</i>"]
        Address["/address<br/><i>remote parser, the scheme contract, addresses from formatters</i>"]
        Runs["/runs<br/><i>run model, status, records and sink contracts, document checks, bounds, paths</i>"]
        Hosts["/hosts<br/><i>the known hosts: detection, repository of a remote or a page, addresses</i>"]
        Schemes["one address scheme per host<br/><i>github, gitlab, forgejo, bitbucket, azure-devops, forge</i>"]
        Hosts -->|"registers"| Schemes
        Hosts -->|"parses remotes with"| Address
        Schemes -->|"implement the contract of"| Address
    end
    Adapter["an adapter<br/><i>speaks to one host's API</i>"] -->|"implements"| Root
    Adapter -->|"implements"| Runs
    Adapter -->|"writes addresses with"| Address
    Composition["composition root<br/><i>the one place that names a host</i>"] -->|"asks one factory per capability"| Adapter
    AnyHost["/any-host<br/><i>what spans every host: a webhook from whichever host sent it, the CI host a job runs on, its change requests</i>"] -->|"dispatches to"| Adapter
    Composition -->|"reads webhooks, its CI job and its change requests with"| AnyHost
    Consumer["consumer<br/><i>a tool, a pipeline, a site</i>"] -->|"types and checks"| Contracts
    Composition -->|"hands capabilities to"| Consumer
```

The package has eleven entries, and none re-exports another but for one type: the root entry also answers the type of a repository's address, so a consumer that takes a capability and its repository imports from one place.

| Entry                                                                                                                                                                                                                       | Holds                                                                                                                                                                                                                                                                                    | Imports of the package                                                                                                                                                                                                         |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| root                                                                                                                                                                                                                        | The capability rule, the error every call rejects with, the contract types of change requests, a CI host, releases and a webhook's event, what an adapter is handed, and the type of a repository's address                                                                              | The type of a repository's address, from [`/address`](https://www.hyperfrontend.dev/docs/libraries/forge/address/)                                                                                                             |
| [`/address`](https://www.hyperfrontend.dev/docs/libraries/forge/address/)                                                                                                                                                   | The model of a repository's address, the parser of a Git remote, the contract a host's address scheme meets, and addresses built from a caller's own formatters                                                                                                                          | None                                                                                                                                                                                                                           |
| [`/any-host`](https://www.hyperfrontend.dev/docs/libraries/forge/any-host/)                                                                                                                                                 | What spans every host, for a consumer's composition root: a webhook from whichever host sent it, verified and read, which CI host a job runs on, answered by asking each adapter, and the change requests of the job's repository through the adapter of its host                        | The root entry for the webhook and CI host types, each adapter's verifier, reader, CI host, environment reader and change requests, Forge's among them, through its own files, and the check of the options the adapters share |
| [`/hosts`](https://www.hyperfrontend.dev/docs/libraries/forge/hosts/)                                                                                                                                                       | The address scheme of every host the package knows, and the functions that find a host by its name, read a repository from a remote or a page and write its addresses                                                                                                                    | [`/address`](https://www.hyperfrontend.dev/docs/libraries/forge/address/), and each host's address scheme                                                                                                                      |
| [`/github`](https://www.hyperfrontend.dev/docs/libraries/forge/github/), [`/gitlab`](https://www.hyperfrontend.dev/docs/libraries/forge/gitlab/), [`/forgejo`](https://www.hyperfrontend.dev/docs/libraries/forge/forgejo/) | One host's change requests each, and GitHub's releases with their files, over its REST API on the global `fetch`, the environment variables its token is read from, the verification and the reading of its webhooks, and the CI job a process runs in with the repository it belongs to | The root entry, [`/address`](https://www.hyperfrontend.dev/docs/libraries/forge/address/), and the calls the adapters share                                                                                                    |
| [`/runs`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/)                                                                                                                                                         | The run model, the contracts that write, read and show a run's state, and the documents of a run-state service with their checks, bounds and paths                                                                                                                                       | None                                                                                                                                                                                                                           |
| [`/runs/client`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/client/)                                                                                                                                           | The client of a run-state service: the run contracts over its HTTP interface, on the global `fetch`                                                                                                                                                                                      | [`/runs`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/), and the root entry for the error and the type of a CI host                                                                                                |
| [`/forge`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/)                                                                                                                                                       | Forge as a host of the contracts: the push event its webhooks deliver, the check of its shape and of its signature, the verification and the reading of its webhooks over Web Crypto, and a factory per capability it lacks, each absent with its reason                                 | The root entry for the capability rule and the webhook types, [`/runs`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/) for the run contracts' types, and the signature calls the adapters share                     |
| [`/service`](https://www.hyperfrontend.dev/docs/libraries/forge/service/)                                                                                                                                                   | Forge as a service that hosts bare Git repositories: the definition and its runner, the settings and their check, the README worker, the backup stores, restoring and issuing an owner's token, and what the package's command runs                                                      | None                                                                                                                                                                                                                           |

Every entry but [`/forge`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/) and [`/service`](https://www.hyperfrontend.dev/docs/libraries/forge/service/) runs wherever JavaScript does, [`/any-host`](https://www.hyperfrontend.dev/docs/libraries/forge/any-host/) among them: none imports a Node.js built-in, and only the run-state client and the three adapters open a connection, when a member is called, and the CI hosts and the change requests [`/any-host`](https://www.hyperfrontend.dev/docs/libraries/forge/any-host/) hands back, which are the adapters'. Reading a webhook opens none. Verifying a webhook needs `crypto.subtle`, which a browser gives only to a secure context. [`/forge`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/) also checks a delivery's signature with `node:crypto`, so it runs on Node.js alone; [`/any-host`](https://www.hyperfrontend.dev/docs/libraries/forge/any-host/) reaches only Forge's files that need no built-in, which a spec holds. [`/service`](https://www.hyperfrontend.dev/docs/libraries/forge/service/) is a server: it listens, starts `git` as child processes and keeps its data in a directory, so it runs on Node.js alone as well. Outside the package they depend on one package of the same workspace, a set of copies of the language's built-ins taken before any other code could replace them, and [`/service`](https://www.hyperfrontend.dev/docs/libraries/forge/service/) on [`@hyperfrontend/server`](https://www.hyperfrontend.dev/docs/libraries/server/) as well. A published build carries what it uses of both inside it.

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

A factory answers a [`Capability`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-Capability): the real thing, or `null` and one sentence a composition root prints once. A consumer that holds a value holds something that works. Inside a capability that is present, a member some host cannot do is typed as nullable in the contract, and its documentation says what `null` means to the caller.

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

Every asynchronous member that reads resolves `null` for a thing that does not exist; one that writes to a thing that does not exist is refused, as a note kept on a change request that is not there does. Everything else rejects with an error [`isForgeError`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-isForgeError) recognises. The error is recognised by a mark under a registered symbol, not by a class: a published build of a consumer carries its own copy of this package, and `instanceof` across two copies is false.

```typescript
// ✅ three kinds a caller can act on, whatever host answered
import { forgeError } from '@hyperfrontend/forge'

export function failureOf(status: number): Error {
  const detail = `${status}`
  if (status === 429) {
    return forgeError('limited', 'The host asked to wait.', {
      retryAfterMs: 60000,
      detail,
    })
  }
  const kind = status >= 500 ? 'unavailable' : 'refused'
  return forgeError(kind, 'The host did not accept the call.', { detail })
}
```

### 4. No host's word in a contract

The contracts say change request, run, attempt, leg, phase and outcome. An id is text, a repository is an origin and a path, and no contract carries a limit of one host: an adapter shortens what its host cannot hold, or lets the host refuse it and passes the refusal on where shortening would change what the text says, as with a release's notes. A point in history carries its kind ([`Revision`](https://www.hyperfrontend.dev/docs/libraries/forge/address/#api-Revision)), because some hosts write a branch, a tag and a commit into an address differently.

### 5. An address a host has no page for is a null answer

Every member of [`WebAddresses`](https://www.hyperfrontend.dev/docs/libraries/forge/address/#api-WebAddresses) that writes an address answers `string | null`. A scheme writes the addresses somebody has confirmed and answers `null` for the rest, the address a repository is cloned from included, so a caller never links to a page that may not exist.

### 6. The tiers import in one direction

| From                                                                              | May import                                                                                                                                                                                                                                                                                                                                                             |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`/address`](https://www.hyperfrontend.dev/docs/libraries/forge/address/)         | Nothing of the package                                                                                                                                                                                                                                                                                                                                                 |
| root entry                                                                        | The type of a repository's address, from [`/address`](https://www.hyperfrontend.dev/docs/libraries/forge/address/), and nothing that runs                                                                                                                                                                                                                              |
| [`/runs`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/)               | Nothing of the package; a spec holds the one union it repeats equal to the root's                                                                                                                                                                                                                                                                                      |
| [`/runs/client`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/client/) | [`/runs`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/), and the root entry for the error and the type of a CI host                                                                                                                                                                                                                                        |
| [`/forge`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/)             | The root entry and [`/runs`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/), for the capability rule and the contracts' types, and the signature calls the adapters share (`src/signature/`). Never an adapter                                                                                                                                              |
| A host's address scheme                                                           | [`/address`](https://www.hyperfrontend.dev/docs/libraries/forge/address/)                                                                                                                                                                                                                                                                                              |
| [`/hosts`](https://www.hyperfrontend.dev/docs/libraries/forge/hosts/)             | [`/address`](https://www.hyperfrontend.dev/docs/libraries/forge/address/), and each host's address scheme. Nothing else of a host                                                                                                                                                                                                                                      |
| An adapter                                                                        | The root entry, [`/address`](https://www.hyperfrontend.dev/docs/libraries/forge/address/), [`/runs`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/), its own code and the calls the adapters share. Never another host's, never [`/hosts`](https://www.hyperfrontend.dev/docs/libraries/forge/hosts/)                                                       |
| [`/any-host`](https://www.hyperfrontend.dev/docs/libraries/forge/any-host/)       | The root entry and the adapters, Forge's among them, each through its own files and never through [`/forge`](https://www.hyperfrontend.dev/docs/libraries/forge/forge/)'s `index.ts`, and the check of the notes' options the adapters share (`src/rest/notes.ts`). It is a composition entry, imported only at a consumer's composition root, and no entry imports it |

[`/hosts`](https://www.hyperfrontend.dev/docs/libraries/forge/hosts/) is the only entry of the contract tier that names a host, because it is the list of them; an adapter's entry names its own. A consumer imports the contract tier anywhere and an adapter only at its composition root. [`/any-host`](https://www.hyperfrontend.dev/docs/libraries/forge/any-host/) names every host as [`/hosts`](https://www.hyperfrontend.dev/docs/libraries/forge/hosts/) does, but reaches their adapters, so only a composition root imports it.

### 7. A host's difference is said, never smoothed over

Each member of a contract means the same on every host: the same arguments, a `null` for the same absence, the same three kinds of failure. Where a host answers differently, its adapter says so in its README and keeps the host's behaviour. No adapter waits, retries or widens a rule to look like another host, because a caller that cannot see a delay or a borrowed permission cannot reason about it. The differences a caller meets:

| Where                          | GitHub                                                                                            | GitLab                       | Forgejo                                                |
| ------------------------------ | ------------------------------------------------------------------------------------------------- | ---------------------------- | ------------------------------------------------------ |
| The token                      | Reads and writes pull requests                                                                    | The scope named api          | Writes repositories and issues, and reads its own user |
| The server, when none is named | github.com                                                                                        | gitlab.com                   | None: FORGEJO_SERVER_URL is required                   |
| A commit's change request      | May answer `null` for a few seconds after the merge, and does for one squashed or rebased by hand | Also finds a squashed commit | The one whose merge made the commit                    |
| Whose note a call replaces     | An app's bot, or an owner, a member or a collaborator of the repository                           | The token's own user         | The token's own user                                   |

Every host marks a note with the same HTML comment, `<!-- forge-note:<key> -->`, and every factory takes the prefix as an option, so the notes of two tools on one change request never meet.

The CI job a process runs in differs in turn:

| The CI job                            | GitHub                 | GitLab                                                                                                     | Forgejo                                  |
| ------------------------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| The attempt                           | The run's attempt      | The job's retries and one, from GitLab 19.3                                                                | The run's attempt                        |
| What a change run checks out          | The merge              | The merge or the head, by the pipeline's event type                                                        | The head                                 |
| A summary                             | Yes                    | None                                                                                                       | From Forgejo 17 with Forgejo Runner 13.2 |
| Annotations                           | Yes                    | None                                                                                                       | None                                     |
| The jobs, and starting a run          | Yes                    | None                                                                                                       | Yes                                      |
| A workload token                      | Requested per audience | Declared per audience                                                                                      | Requested per audience                   |
| The repository on a fork's change run | The base repository    | The target project, though the pipeline runs in the fork and sees the fork's variables, its token included | The base repository                      |

A webhook's delivery differs as well. Forge sends pushes and tags alone, and its key is the body's own delivery id:

| A delivery       | GitHub                                                             | GitLab                                                        | Forgejo                                                                                                                  |
| ---------------- | ------------------------------------------------------------------ | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Its key          | The SHA-256 of the body, which identical bodies share              | `webhook-id`, else `Idempotency-Key`, else the body's SHA-256 | The SHA-256 of the body, which identical bodies share                                                                    |
| A run's ref name | The head branch, a fork's on a pull request's run, or a tag's name | The branch or the tag                                         | The branch's or the tag's short name, or `#<number>` on a pull request's run                                             |
| The run events   | `'workflow_run'`                                                   | `'Pipeline Hook'`                                             | Two families, the workflow run events and the deprecated action run events, each completed run in both: subscribe to one |
| Gitea            | Not read                                                           | Not read                                                      | Its deliveries verify and its pushes read as Forgejo's; its run event reads as another event                             |

## Module Composition

| Module                             | Responsibility                                                                                                                                                                                                                                                                                                                             |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Capability rule                    | The answer of a factory: present with a value, or absent with a reason                                                                                                                                                                                                                                                                     |
| Error                              | The error a call rejects with, and the predicate that recognises one built by any copy of the package                                                                                                                                                                                                                                      |
| Change requests, CI host, releases | The contract types of three capabilities, one module each                                                                                                                                                                                                                                                                                  |
| Address types                      | A revision, a repository's address, the addresses of its pages, and the contract of an address scheme                                                                                                                                                                                                                                      |
| Remote parser                      | A Git remote taken apart without knowing its host, its web origin, and the home address it stands for                                                                                                                                                                                                                                      |
| Custom addresses                   | Addresses from a caller's own formatters, for a host nobody knows                                                                                                                                                                                                                                                                          |
| Address parts                      | What the schemes share: percent-encoding of a path, a query, a line fragment, reading an address back                                                                                                                                                                                                                                      |
| Address schemes, one per host      | Which hostnames a host claims, how it reads a repository, and every address it writes                                                                                                                                                                                                                                                      |
| Host registry                      | The known hosts, their schemes and hostnames, and the provider a hostname belongs to                                                                                                                                                                                                                                                       |
| Host resolution                    | The repository a remote or a page names, and the addresses of a repository                                                                                                                                                                                                                                                                 |
| Manifest shorthand                 | The URL a manifest's repository shorthand stands for                                                                                                                                                                                                                                                                                       |
| Host environment                   | What an adapter's factory is handed: the repository, the token, the API's root and how a request is sent                                                                                                                                                                                                                                   |
| Shared calls of the adapters       | What no host does its own way: reading the environment, the request with its redirects and bounds, the failure as the one error, the pages of a list, the marked note, and the contract over a host's dialect                                                                                                                              |
| Adapters, one per host             | The dialect of one host: its routes, how it names a head, a state and a merge, and the variables its token is found in                                                                                                                                                                                                                     |
| Run model and run contracts        | The documents of a run's state, and the contracts that write, read and show it                                                                                                                                                                                                                                                             |
| Document check, rules and bounds   | The check of a written document: the shape of each kind, the rules they are built from, and every bound                                                                                                                                                                                                                                    |
| Names, paths and canonical JSON    | The shape of each name in a path, the path of each resource, and the text two documents are compared by                                                                                                                                                                                                                                    |
| Run-state reads                    | Each read of the service, with a 404 answered as nothing there and every other failure as the one error                                                                                                                                                                                                                                    |
| Run-state writer                   | A queue per attempt and per leg, task reports batched by size, the prerequisites kept, and the wait for what was given                                                                                                                                                                                                                     |
| Write delivery and credential      | What the writer does with each answer, and the workload token asked afresh near its end                                                                                                                                                                                                                                                    |
| Push event                         | The event a Forge instance's webhook delivers and the check of its shape, apart from the check of its signature against one or more values, which alone needs `node:crypto`                                                                                                                                                                |
| Forge's capabilities               | A factory per capability Forge v0 lacks, each absent with the sentence that says why                                                                                                                                                                                                                                                       |
| Webhook verification               | One verifier per host over Web Crypto, comparing HMACs under a random key, with the header reading and the comparison they share; one reader per host, which verifies, then checks the agreement of the header and the body and reads a ref or a run event, with the parsing, the members by pointer and the body's digest they share      |
| Composition across hosts           | The dispatch of [`/any-host`](https://www.hyperfrontend.dev/docs/libraries/forge/any-host/): a webhook verified and read by the scheme of the host a value names, and the change requests of a CI job's repository through the adapter of the kind its host names                                                                          |
| CI host adapters, one per host     | The CI job on one host: the run, the log's markers, the files that hand values on and the calls for jobs and tokens, read from the host's variables and payload, the files through the [`CiFiles`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-CiFiles) it is given, and the host's kind and the repository the run belongs to |
| CI host dispatch                   | Which adapter a job's variables belong to, asked Forgejo first                                                                                                                                                                                                                                                                             |

## Data Flow

Writing an address starts from a remote and never asks the network:

```mermaid
---
config:
  theme: base
  themeVariables:
    fontSize: 12px
---
sequenceDiagram
    participant Caller
    participant Hosts as /hosts
    participant Address as /address
    participant Scheme as a host's address scheme
    Caller->>Hosts: repositoryAt(remote, declared hosts)
    Hosts->>Address: parseRemote(remote)
    Address-->>Hosts: protocol, hostname, port, path
    Hosts->>Hosts: hostOf(hostname): declared, then exact names, then naming habits
    Hosts->>Scheme: repository(parsed remote, web origin)
    Scheme-->>Hosts: host description, path, home address (or null)
    Hosts-->>Caller: RepositoryAddress or null
    Caller->>Hosts: addressesOf(repository)
    Hosts->>Scheme: addresses(repository)
    Scheme-->>Caller: WebAddresses
    Caller->>Scheme: file(target), compare(from, to), changeRequest(id)
    Scheme-->>Caller: an address, or null where the host has no such page
```

A hostname is resolved in three steps, and the order is fixed. A host the caller declared wins. Then a hostname a scheme claims exactly, such as the one GitHub itself is served from. Then the naming habits of self-managed instances, asked in one order (Azure DevOps, GitHub, GitLab, Bitbucket, Forgejo), so a hostname that carries two hosts' words always resolves the same way. A Forge instance has no hostname of its own and is only ever declared.

A remote's port is read for what it is. The port of an HTTP remote is part of the web origin. The port of an SSH remote is SSH's and says nothing about the web, so the web origin of an SSH remote is `https` on the default port unless the caller declared another.

A run's state flows the other way: a writer builds a document, checks it with [`checkWire`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-checkWire), and sends it to the path [`runStatePaths`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-runStatePaths) answers. The service runs the same check, with the clock and the page prefix only it knows, before it stores anything. Two documents are the same content when [`canonicalJson`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-canonicalJson) writes the same text for both, which is what makes a write safe to send twice. [`runStateClient`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/client/#api-runStateClient) is such a writer and reader over the service's HTTP interface: it sends a write again by the service's rule for each answer, and keeps a write that ends something until it is answered.

A call on a host goes the same way for the three adapters, and only the first and the last step know which host it is:

1. The factory reads its [`HostEnvironment`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-HostEnvironment) and answers the capability or why there is none. It asks the host nothing: a token over plain HTTP, or a path that is no repository's, is found here.
2. The shared calls send the request and follow a redirect on the same origin alone, because the token goes along. The address a host gives for a next page is never requested: the page number is counted here.
3. An answer that is a failure becomes the one error. A wait is told from a refusal by what the host says about its limit, since one host answers both with the same status.
4. The host's dialect reads the record into a [`ChangeRequest`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ChangeRequest). A host is asked to filter, and every record is checked again here: a fork's branch may have the name of one of this repository's.

## Core Interfaces

A capability, as a factory answers it:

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

What a host's address scheme exports:

```typescript
import type { ParsedRemote, RepositoryAddress, WebAddresses } from '@hyperfrontend/forge/address'

interface AddressScheme {
  readonly kind: string
  readonly numbering: 'shared' | 'separate' | 'none'
  claims(hostname: string): 'exact' | 'likely' | null
  readonly hostnames: readonly string[]
  repository(remote: ParsedRemote, origin: string): RepositoryAddress | null
  repositoryOfPage(page: URL): RepositoryAddress | null
  addresses(repository: RepositoryAddress): WebAddresses
}
```

The error of every contract:

```typescript
interface ForgeError extends Error {
  readonly kind: 'refused' | 'unavailable' | 'limited'
  readonly retryAfterMs: number | null
  readonly detail: string | null
}
```

The first kind means the other side said no and no retry changes it, the second means no answer or a failure on its side, and the third means it asked the caller to wait.

## Links

- [README](./README.md): what the package is and a first example
- [`/address`](./src/address/README.md): the address model and the remote parser
- [`/hosts`](./src/hosts/README.md): the known hosts and what each scheme writes
- [`/github`](./src/github/README.md), [`/gitlab`](./src/gitlab/README.md), [`/forgejo`](./src/forgejo/README.md): the change requests of one host
- [`/runs`](./src/runs/README.md): the run model and the documents of a run-state service
- [`/runs/client`](./src/runs/client/README.md): the client of a run-state service
- [`/forge`](./src/forge/README.md): the push event and how a receiver verifies it
- [`/any-host`](./src/any-host/README.md): what spans every host, for a composition root
- [`/service`](./src/service/README.md): the manual of an instance
