# runs

The state of a pipeline run as data: what a run is, its plan, how each leg, task and phase started and ended, and how the attempt ended. The entry holds the model, the contracts that write, read and show that state, and the documents of a run-state service with their checks, bounds and paths, so a writer, a reader and the service hold one definition.

It implements nothing that talks to a service: nothing in the entry opens a connection, reads a clock or imports a Node.js built-in. The client of a run-state service is the entry [`@hyperfrontend/forge/runs/client`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/client/).

The words it uses: a **run** is one start of a pipeline, and each try of it is an **attempt**. A **leg** is the part of a run on one environment, a **task** is one target of one project, and a **phase** is a job of the run that is no leg.

## Usage

### Check a document before sending or storing it

[`checkWire`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-checkWire) holds a document to the shape and the bounds of its kind and answers the first problem, or `null`. A writer can run it with nothing but the document. A service adds what only it knows: its clock, the prefix of the repository's run pages, the size of the body.

```typescript
import { checkWire } from '@hyperfrontend/forge/runs'

const report = { id: 'lib-app:test', state: 'running', startedAt: Date.now() }

checkWire('tasks', { schema: 1, tasks: [report] }) // => null
checkWire('tasks', { schema: 1, tasks: [{ id: 'lib-app:test', state: 'running' }] })
// => { code: 'invalid', member: 'tasks[0].startedAt' }
```

A member a document has beyond its kind's is left alone, so a document written by a newer writer still holds. The list of runs a host has queued that have not opened an attempt yet, which a service answers and no write carries, is checked as the kind [`queued`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-WireKind). [`RUN_BOUNDS`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-RUN_BOUNDS) has every number the check uses, for a writer that cuts its batches by size.

### Compare two documents

[`canonicalJson`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-canonicalJson) writes the one text every writer of the same content produces: members in ascending order, no space. A write is safe to send twice because the second is the same text.

```typescript
import { canonicalJson } from '@hyperfrontend/forge/runs'

canonicalJson({ state: 'running', id: 'lib-app:test' }) === canonicalJson({ id: 'lib-app:test', state: 'running' })
// => true
```

The entry computes no digest: a hash is not available everywhere this entry runs, so whoever needs one hashes the text.

### Address a resource

[`runStatePaths`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-runStatePaths) answers the path of every resource a service holds for one repository, and [`badgeAddress`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-badgeAddress) the address of a project's build or coverage badge, or the repository's where no project is named. [`isRunStateName`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-isRunStateName) tells whether a text is a well-formed name of its kind before it goes into a path.

```typescript
import { badgeAddress, runStatePaths } from '@hyperfrontend/forge/runs'

runStatePaths('acme-app').plan({ host: 'ci', run: '8127', attempt: 1 })
// => '/v1/acme-app/runs/ci/8127/attempts/1/plan'

badgeAddress('https://runs.example.com', 'acme-app', '@acme/app-core')
// => 'https://runs.example.com/v1/acme-app/badge.svg?project=%40acme%2Fapp-core'

badgeAddress('https://runs.example.com', 'acme-app', null, { kind: 'coverage', theme: 'dark' })
// => 'https://runs.example.com/v1/acme-app/coverage.svg?theme=dark'
```

## The contracts

| Contract                                                                                | What it is                                                                                           |
| --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| [`RunStatus`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-RunStatus)   | The state of a run while it goes: six writes, each safe to send twice, and the questions asked of it |
| [`RunRecords`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-RunRecords) | The same state, kept: a list of runs, one ended leg's results, and the graph a run planned from      |
| [`RunSink`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-RunSink)       | A host's own display of a run's state: written beside the state, and never read back                 |

[`RunStatus`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-RunStatus) has no writer ([`write`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-RunStatus-prop-write) is `null`) where the caller holds no credential that may write, such as a run of a fork or a developer's machine.

## What a reader may rely on

- A thing reported ended in two different ways is marked as a conflict, and reads as a failure in every answer. A reader that takes a success as a proof never takes a contradicted one.
- A time a writer put in a document orders nothing: the times a list is ordered by are stamped by the service, on its own clock.
- Every text member is plain text with no control character. A reader shows it as text, never as markup.
- A member a service of an older contract stored a document without may arrive later, and fills it in rather than contradicting it: a task's end sent again with its coverage or the tests that passed close to their time limit, a leg's end sent again with its job's page, and a main run opened again with the change request whose merge made its commit. Each fills only what the stored document lacks. A task or leg end that differs in anything else is a conflict, and a later open that names another merge changes nothing.
