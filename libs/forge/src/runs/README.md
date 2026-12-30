# runs

The state of a pipeline run as data: what a run is, its plan, how each leg, task and phase started and ended, and how the attempt ended.

It holds the model, the contracts that write, read and show it, and the checks and paths of a run-state service's documents, so a writer, a reader and the service share one definition. Nothing here opens a connection or reads a clock: [`@hyperfrontend/forge/runs/client`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/client/) talks to a service.

The words it uses: a **run** is one start of a pipeline, and each try of it is an **attempt**. A **leg** is the part of a run on one environment, a **task** is one target of one project, and a **phase** is a job of the run that is no leg.

## Usage

### Check a document before sending or storing it

[`checkWire`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-checkWire) holds a document to the shape and the bounds of its kind and answers the first problem, or `null`. A service adds what only it knows, such as its clock.

```typescript
import { checkWire } from '@hyperfrontend/forge/runs'

const report = { id: 'lib-app:test', state: 'running', startedAt: Date.now() }

checkWire('tasks', { schema: 1, tasks: [report] }) // => null
checkWire('tasks', { schema: 1, tasks: [{ id: 'lib-app:test', state: 'running' }] })
// => { code: 'invalid', member: 'tasks[0].startedAt' }
```

A member beyond its kind's is left alone, so a document from a newer writer still holds. [`RUN_BOUNDS`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-RUN_BOUNDS) has every number the check uses, for a writer that cuts its batches by size.

### Compare two documents

[`canonicalJson`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-canonicalJson) writes the one text every writer of the same content produces: members in ascending order, no space.

```typescript
import { canonicalJson } from '@hyperfrontend/forge/runs'

canonicalJson({ state: 'running', id: 'lib-app:test' }) === canonicalJson({ id: 'lib-app:test', state: 'running' })
// => true
```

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

[`RunStatus`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-RunStatus) is a run's state as it goes, and its writes are each safe to send twice. Its [`write`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-RunStatus-prop-write) is `null` where the caller holds no credential that may write, such as a fork's run or a developer's machine. [`RunRecords`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-RunRecords) is the same state kept, and [`RunSink`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-RunSink) a host's own display of it, never read back.

## What a reader may rely on

- A thing reported ended in two different ways is marked as a conflict, and reads as a failure in every answer.
- A time a writer put in a document orders nothing: the times a list is ordered by are stamped by the service, on its own clock.
- Every text member is plain text with no control character.
- An end sent again may fill in a member the stored document lacks, such as a task's coverage. An end that differs in anything else is a conflict.
