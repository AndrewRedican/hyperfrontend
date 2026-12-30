# @hyperfrontend/pipeline architecture

How `bin/pipeline.ts` plans this repository's continuous integration, runs it on each environment, gates the publishes and reports the run. What each tool is and how to run it is in the [README](./README.md).

## System overview

A workflow run is a `plan` job, one **leg** per environment (a job of the `environment` matrix: Linux, Windows and macOS) that runs that environment's share of the plan, and the jobs around them. No workflow step holds more than one call of `bin/pipeline.ts`, which runs on the workspace Node.js with the alias hook (`libs/workspace/src/hooks/index.ts`), like the lint command line. The files under `.hf/pipeline/` carry the state from one step to the next.

```mermaid
---
config:
  theme: base
  themeVariables:
    fontSize: 12px
---
flowchart TD
    plan["plan: open, graph-state, plan"] --> legs["environment legs: graph-state --expect, run, finalize"]
    plan --> shells
    legs --> artifact["artifact-host"]
    shells --> artifact
    legs --> tags["push-tags: tag"]
    tags --> release["github-release: release"]
    release --> native["dispatch-native-builds: dispatch-native"]
    legs --> status["status: portable, close, gate, verdict"]
    artifact --> status
    native --> status
```

That is a main run (`ci-main.yml`). A pull request's run (`ci-pr.yml`) has no publishing jobs and adds `binary-budget`, `cla` and `version-check`; its legs wait for `version-check`, and its `status` job runs the same four commands. The pre-push hook runs the same planner and scheduler on the developer's machine (`run --local`, [below](#the-local-run)).

## Planning

`plan` asks the workspace's affected selection (`selectAffected` from `@hyperfrontend/workspace/graph`, in `libs/workspace/src/graph/affected`) which tasks of `typecheck`, `lint`, `test`, `build` and `e2e` a change reaches, and writes `.hf/pipeline/plan.json`: a list of **chains**, one project on one environment. Each chain holds:

- its tasks;
- the prerequisites between them: `typecheck` before `build`; `build` before `e2e`, the floor probe, the consumer smoke, a `verify` and `publish`; and every task's `dependsOn`;
- the reason each task is in;
- and, in `skipped`, the rule that made every other task safe to leave out.

An `e2e-<lib>` project's task joins the chain of the library it tests.

### Prerequisites

Every planned task's `dependsOn` is planned too, transitively and as tasks of the same environment, one per id however many tasks need it (an application's `install` once for all its tasks, `demo-koi-lib:verify` before `demo-koi-pond:build`), each with a `pipeline-task` reason naming the tasks that need it.

`dependsOn` is read in three forms: `target`, `^target` (that target of each project the project depends on) and `project:target`. Any other entry stops the plan with an error. An e2e task's `^build` means the build of the library it tests alone, since the e2e executor loads every other workspace package from source. The selection reads `dependsOn` through the same rule (`libs/workspace/src/graph/depends-on.ts`).

### The builder's manifest

One input is left out of what a plan reads: the builder's manifest (the `toolchainManifest` named input in `hf.json`). A release counts it, since the builder's dependencies shape what every library ships. A build inside the workspace, though, takes those dependencies from the root install, whose lock file selects the tasks that load a package it installs differently, and every task where no file answers for the package. A version bump or a pin in that manifest therefore plans the builder's own chain and the libraries that bundle the builder, and any other build only through the lock file.

### Environments and order

The Linux environment carries every chain. The Windows and macOS environments each carry the `typecheck`, `lint`, `test`, `build` and `e2e` of the libraries and tools, and the smokes of a library whose e2e project ships `scripts/consumer-smoke.mjs`. Chains are ranked heaviest first: libraries with a build by dependency depth, then the other libraries and tools, then the applications.

### Plan options

| Option           | Effect                                                                                                                                                                                                                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--base <ref>`   | The base of the change. On a pull request it defaults to the branch the pull request is proposed to, `origin/<base>`                                                                                                                                                                        |
| `--all`          | Plans every task of every project                                                                                                                                                                                                                                                           |
| `--fallback-all` | Plans every task when the base is not an ancestor of the head                                                                                                                                                                                                                               |
| `--main`         | Adds `publish` after the builds of publishable libraries (in dependency order through `needs`), and `deploy` after the build of each project whose `metadata.deploy` names a Railway service, with the `provision` task the deploys wait on; each comes after every other task of its chain |
| `--catch-up`     | Asks npm about every publishable library's current version and adds a whole chain for one the registry positively lacks                                                                                                                                                                     |
| `--hand-off`     | Writes the `environments` matrix and `has-work` for the later jobs, and puts the graph the plan was made from beside the plan, for the legs                                                                                                                                                 |
| `--new-names`    | Warns of each releasing library whose name npm has never seen ([`trust`](./README.md#first-publish-of-a-package-trust))                                                                                                                                                                     |

When a deploy is planned, and why a run of everything deploys nothing, is in the README's [Railway deploy](./README.md#railway-deploy).

### The plan's check run and summary

`plan --checks` also publishes the plan as a `pipeline plan` check run on the head commit, created complete in one request so that a cancelled job never leaves it in progress: its summary is the plan summary. The plan summary lists at most five reasons per task and then how many more there are, and says in one line how many changed files do not reach a skipped task, so the summary of a wide change fits the megabyte a job summary may hold; the plan file keeps every reason.

Every check run the pipeline creates, the plan's and each chain's, carries `<run id>/<attempt>` as its `external_id`: GitHub files a check run under the commit, in a suite shared by every run on that commit and every attempt of a run, so the name alone does not say whose it is.

## Running a leg

`run` executes one environment's chains with a scheduler:

- A task starts the moment every task it needs has succeeded and a slot is free.
- `--parallel` tasks run at once, the CPU count by default, light and heavy together. Of those, library builds take up to `--heavy`: two on CI, one under `--local` unless `--heavy` names more, and one below 12 GB of memory. So the tasks running at once never outnumber the processors.
- The ready tasks are served by chain rank, a library build before any light task.
- The dependents of a failure are skipped with the prerequisite named and, when that is another task, the task at the root with what its result says, transitively and whatever order the tasks are listed in.
- A task whose runner throws or rejects ends as a failure. Everything independent keeps running, and a running task is never aborted because another failed.

Each task of a project is `libs/workspace/bin/hf.mjs run <project>:<target>`, which runs that task alone (nothing it depends on runs first). It is started in its own process group, so stopping it ends every process it started (`taskkill /T` on Windows). The probe runs `scripts/probe-node-floor.mjs` on the package's declared floor through `npx -y -p node@<floor>`; the smoke runs the e2e project's script on the floor and on the newest release of its major; the deploy runs `scripts/railway-deploy.mjs` with the service in `HF_DEPLOY_SERVICE`.

No task's environment holds the host's credential variables. A `publish` task of a main plan, known by its executor `@hyperfrontend/workspace:publish`, keeps the two variables npm asks for a provenance token with.

### Logs, limits and stopping

Output is written per task under `.hf/pipeline/logs/` as it arrives, so a task that never ends still leaves its log, and replayed as one block (`::group::` on GitHub) when the task ends.

A task has a time limit by its target, in minutes:

| `test` | `e2e` | `build` | `size` | `deploy` | `publish`                              | any other |
| -----: | ----: | ------: | -----: | -------: | -------------------------------------- | --------: |
|     20 |    45 |      75 |     30 |       40 | 15, counted after its wait at the gate |        10 |

At the limit the task is stopped and ends as a failure whose detail is `time-limit: did not end within <N> min`, whatever its process exited with. A task stopped by its limit or by a signal to the run that has not closed five seconds later is ended without its close: its process group gets `SIGKILL` (not on Windows, where `taskkill` already forced), its output pipes are closed, and it ends with what it had printed.

The run says in its first line how many tasks it runs at once and how many of them heavy, names every five minutes each task that has run that long, and says at once when `SIGINT`, `SIGTERM` or `SIGBREAK` reaches it, which stops the running tasks, ends the wait at the gate and cancels the rest.

### Results and summary

The results land in `.hf/pipeline/results-<environment>.json`, rewritten as every task starts and ends with `complete: false` and the tasks then running under `running`, and once more at the end with `complete: true`. A job killed outright therefore still leaves the tasks that had ended and the ones it was running. The summary (totals, task table, Mermaid timeline) goes to standard output and, with `--summary`, to the job summary. The exit code is zero only when every task succeeded.

A leg's results file holds the address of its job's page where the workflow hands the step the job's check run id, and every report of the leg carries it.

A test task of the test executor that succeeds carries its coverage. As its process exits, before its slot starts another task, `run` reads `lcov.info` from the target's `coverageDirectory` (from `project.json` over `hf.json`'s defaults, else `coverage/<projectRoot>`) and puts the lines, branches and functions covered into the task's entry of the results file. From `near-limit.json` beside it, the same entry takes the tests and spec files that passed above the project's share of their time limit; the leg's summary lists them, and the task's report carries the 20 closest to their limit.

### The publish gate

`--wait-for "<job name>[,<job name>]"` holds each publish to its own project's chain on every named sibling environment the plan holds, and to nothing else of that environment. The gate (`src/pipeline/siblings.ts`, `publish-gate.ts`) waits once for the sibling job to end, through the jobs of the run (GitHub API, `actions: read`):

- A job that ended with success ran every chain to success, so every publish may run.
- A job that ended any other way is judged chain by chain from the results file it uploaded (`pipeline-results-<environment>`, read through the artifacts API and checked against the digest the host keeps). A publish runs when the file stands on the plan's tree and holds every task of its project's chain there as a success (`src/pipeline/chain-proof.ts`). Otherwise it is skipped with the task that fell short named, a failure before the tasks it kept from running. So one chain failing, or the job stopping part-way, holds back only the publishes it leaves unproven.
- Results that cannot be read after three tries prove nothing and close the gate for every chain of that environment, as does a job that has not ended within 150 minutes, the sibling jobs' own limit. A failed request to the jobs API counts as a job still running and is asked again until then; when the last one failed, the reason names its error.

A project the plan gives no chain on an environment has nothing there to wait for. A library that depends on a held one is skipped as the dependent of a skipped publish, its detail naming the publish at the root and what held it. The run summary of the environment that publishes ends its task table with what became of each publish: published, held or failed, and by what.

### Check runs

The host alone decides, since the run state holds how an environment ended and not how a chain did. `--checks` creates one check run per chain (`<project> (<environment>)`, `checks: write`, best-effort), rewrites it as each of its tasks ends and completes it with the chain's conclusion. A chain's requests are sent one at a time after its create; a rewrite still waiting is replaced by a newer one and dropped once the completion is queued, so the completion is always the last request. A chain whose tasks all end before any starts still gets its check run, opened as its first task ends.

The pipeline's check runs are a display: nothing reads one back, and `close`, which reads what others report on the commit ([below](#run-state)), leaves them out. The ids of the check runs are kept in `.hf/pipeline/checks-<environment>.json` as they are created and completed.

## The local run

`run --local` is the pre-push hook's run and differs in four ways:

1. It plans from the merge base with `origin/main` to the working tree.
2. It runs in three stages (`src/pipeline/local.ts`): the type checks and lints, then the tests, then everything else, a prerequisite such as an `install` moving to the earliest stage that needs it. Every task of a stage runs to its end and each failure is reported; a stage with a failure ends the run, and the tasks of the later stages are recorded as skipped with `stage-failed`.
3. It shows the progress view of `@hyperfrontend/workspace` in place of the replay and the summary: the plan in one sentence, a line per task as it ends, a sign of life for a task that runs long, the excerpt of a failed task's log with the log's path, and at the end a matrix of projects by targets with the totals.
4. It inherits from its own last run on the machine ([below](#inheriting-earlier-outcomes)).

It runs one task at a time unless `--parallel` and `--heavy` say otherwise.

## Inheriting earlier outcomes

`plan --inherit` on a pull request, and `plan --inherit-from <dir>` anywhere, let a task keep the outcome of an earlier run in place of running (`src/pipeline/inherit.ts`, `previous.ts`, `tested.ts`). It is the selection asked over a shorter range: nothing is stored or restored, no file's content is judged, and the plan stays the whole plan.

### What a run records

Every plan records `tested`: the tree it was made on and, on a pull request, the head, the base and GitHub's merge of the two. The tree is the working tree as a git tree, untracked files included, written from a copy of the index that keeps the index's own time, so the real index is never touched; git stores each untracked file that is not ignored as an object to do so, which a large stray file makes slow the first time. Every results file carries that `tested`, the workflow run that wrote it (`run`: id, attempt, head commit and page; null on this machine) and the Node.js release (`node`).

### Finding the earlier run

`--inherit` inherits nothing on a rerun, for a fork or under the label `pipeline-run-all`, each said in a line. Otherwise each environment takes the newest of the pull request's five earlier runs whose results stand on a tree, as the run-state service holds them. Nothing else is asked: a read the service does not answer, or a search that takes five minutes, inherits nothing on any environment and says so in one line. The directory of `--inherit-from` holds `<environment>/results-<environment>.json` of an earlier run per environment.

For each environment the tree its file names is found again: in the clone as it is, else rebuilt with `git merge-tree --write-tree` from the recorded head and base, else read off the recorded merge commit, each fetched when missing, and accepted only under the recorded id. Finding it gives each git command, a fetch included, two minutes and no prompt.

### What is inherited

The files that differ from that tree to this one are listed with no merge base and no index, and the same planner plans that change. Then, per environment:

- every task that second plan holds runs;
- every task without a recorded `success` runs, and so does every task it needs, transitively;
- every other task is marked `inherited` with its origin: the run, its attempt, head commit and page, the tree, the Node.js release and when the task ended.

A success that was itself inherited keeps the origin it came with. A task that ended more than seven days ago is no proof, and neither is a success whose origin is not shaped like one (a run and an attempt that are numbers, ids that are object ids, a Node.js release, a time), since the file is another run's and its text reaches git and the log.

Nothing is inherited, each case with a line saying so:

- by a plan that runs everything or publishes;
- on an environment without an earlier results file naming its tree;
- from a tree the clone cannot be made to hold;
- across a change to a file no task reads as an input although it decides what a task id runs or what a recorded outcome means (`bin/pipeline.ts`, `bin/pipeline-options.ts`, `src/pipeline/`, `src/host/`, `scripts/probe-node-floor.mjs`, `libs/workspace/bin/hf.mjs` and `libs/workspace/src/bin/`, the forge files that read the GitHub job; specs and `__test-utils__` aside), or how an environment is checked out, installed and started (`.github/workflows/ci-pr.yml`, `.github/actions/`, `.npmrc`, `.nvmrc`, `.gitattributes`).

A rename with one side under `.hfignore` counts as the deletion of the old path or the addition of the new one, never as nothing. `--inherit` and `--inherit-from` are refused together with `--main` or `--all`. A failure of any step costs the inheritance and never the plan. The plan summary leads with how many tasks run and how many inherit, and marks the inherited ones ↩️.

### How a run treats inherited tasks

`run` gives every inherited task its result before anything starts: a `success` with no exit code, no log and no times, its `detail` naming the run, and `inherited` holding the origin. Those results are written to the results file at once, so a run cancelled early still hands them on. The scheduler takes the other tasks, each without its needs on inherited tasks.

A chain inherited whole gets its check run created already completed, titled by how many tasks it inherits and from which run, the requests of all such chains sent one after another with a second's rest after each. A chain inherited in part keeps the usual check run, its inherited tasks counted as ended from the start. The totals count inherited tasks apart from the ones that ran, and the timeline is left out when no task ran. Before any of it, the environment compares its Node.js release with the one its inherited tasks ran on and, on a difference, clears every mark of its environment and runs the plan as it is.

`--local` inherits from the last run on the same machine: it reads `.hf/pipeline/results-<environment>.json` before planning, shows the inherited tasks as one counted line above the stages, and replaces the file at the end, so the next push inherits from this one, including from a run a failed stage ended. The hook inherits only from a file an earlier `run --local` wrote: a plain `run` of a plan file writes the same path, but its tree is the plan's and not surely the one its tasks ran on, so the hook takes nothing from it, and the hook never asks GitHub what a workflow run proved.

`--no-inherit`, `HF_PIPELINE_INHERIT=0`, `--all` or `--main` runs everything the branch reaches. The first two also hold on `plan --inherit` and `--inherit-from`, which then mark nothing, and on a plain `run`, which then clears the marks of its environment and says so.

## Ending a leg

`finalize [--environment <env>]` runs after `run` whatever happened (`if: always()`). When the results file says the run did not end, it ends each task the file lists as running as `cancelled` from its own start (`did not end: the job was stopped`), stamps the run's end with its own time, rewrites the file, sends the leg to the run state again with each task's end before the leg's, and summarises the tasks. It also completes every check run the run created and never completed: as `cancelled`, naming how many of the chain's tasks had ended, or with the chain's own conclusion when every task of it has a result, which is what a run leaves after the API refused it mid-way. A completion the API will not take is a notice and leaves that check run open; it never fails the command.

## Run state

A main run's and a pull request's state goes to the run-state service the host layout names (`runs.hyperfrontend.dev`, in `src/host/layout.ts`; the reports are built in `src/run-state/`), through the `@hyperfrontend/forge/runs/client` writer with a workload token of the job. Off a CI host, on any other run, or in a job that may not ask for a token, nothing is written. The job is read by `@hyperfrontend/forge`'s GitHub Actions adapter; the pipeline adds its runners and the matrix the plan hands on.

Every report is built by one function from the plan or the results file, so a report sent again is the same text. Each command waits for its writes and prints a warning for each it could not deliver.

| Command                          | Sends                                                                                                                                                        |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `open` (`--main` on a main run)  | Opens the attempt; the first step of the `plan` job after the installation                                                                                   |
| `plan`                           | The plan, and on a main run the explorer document of the graph the plan was made from where it fits the service's bound                                      |
| `plan --planned-base`            | Asks, in one question, which of the 50 first parents before the head a main run planned                                                                      |
| `run`                            | That the leg started, each task as it starts and ends, and how the leg ended                                                                                 |
| `finalize`                       | A leg that did not end, again, from its results file                                                                                                         |
| `close` (`--main` on a main run) | Every leg of this attempt again from its results file, a phase for each job around the legs, the `other-checks` and `portable` phases, and the attempt's end |

On a main run, `open` and `close` ask the host which pull request's merge made the commit and link it in the header; a lookup that fails is a notice and no link.

### What `close` sends

`close` runs in the job that always runs. It sends an ended phase for each job the layout maps to one and the host did not skip (`plan`, `binary-budget`, `cla`, `version-check`, `push-tags`, `github-release` as `release`, `dispatch-native-builds` as `native-builds`, `shells`, `artifact-host`), each with its job's start, end and page, and then the end: `failure` when a leg or a phase job failed or a planned leg was skipped, else `cancelled` when one was cancelled, else `success`.

Before the end, `close` reads what others report on the run's commit, the head commit on a pull request (`src/host/github/other-checks.ts`; `actions: read`, `checks: read`, `statuses: read`): the newest run of every other workflow on the commit, the check runs in the suites of every app but GitHub Actions, and the commit statuses, the first hundred of each. The suites of GitHub Actions are left unread: they hold the jobs of the workflow runs, which are read run by run, and the check runs the pipeline creates, so the pipeline's own check runs are still never read back. No run of the pipeline's own workflow counts, nor a run or a check run concluded `skipped` or `stale`.

What is read comes to one more phase, `other-checks` (`src/run-state/other-checks.ts`): `failure` when any failed, a timeout, a startup failure and a status in error included; no phase while one still runs and none failed, or when the commit holds none; else `cancelled` when one was cancelled, else `success`. The phase links the failed check's page when one alone failed and the page is a workflow run's, the only pages the service takes. It has no start, and ends when its list was last read.

On a pull request, when a workflow run or a check run on the commit still runs, `close` reads again every 20 seconds for at most 10 minutes, until two reads in a row find none running, the second for a check run an app files just after its workflow ends. A pending status holds no wait, a later read that fails is asked again, and `SIGINT`, `SIGTERM` or `SIGBREAK` ends the wait at once, so a cancelled job still ends its attempt with what it last read. A main run reads once. The job's log names each check that failed and each still running, and a first read the host refuses is a notice and no phase.

Every phase is sent before the end, and the end stays what the run's own jobs say: the service reads an attempt with a failed phase as a failure.

## The jobs around the legs

The jobs around the legs call commands too, so no workflow step holds more than a call.

- **`graph-state`** builds the graph and hands its digest on; `graph-state --expect <digest>` fails a leg whose graph differs.
- **`portable`**, in the job that always runs, compares what the legs built that must be the same bytes on every platform (`src/pipeline/portable.ts`). Each task of a leg is handed a directory of its own in `HF_PIPELINE_PORTABLE`; a task that builds such an output writes `<name>.json` there, the SHA-256 of each file of the output by path, and the leg keeps what a task that succeeded left as `portable` in the task's result. The command reads the results each leg left, takes for a task that kept an earlier run's outcome what it recorded in the run it really ran in (that run's results, read through the API with `actions: read`; a run that cannot be read is a warning and is not compared), and fails when two legs built one output to other bytes, naming each file and what each leg built. Nothing is compared with a value written down, so a deliberate change to an output passes; an output one leg alone built has nothing to be compared with. The verdict goes to `.hf/pipeline/portable.json`, and `close`, the next step, reports it as the `portable` phase where more than one leg built an output, a failure there ending the attempt as a failure whatever the jobs ended as.
- **`verdict --require <job>[,<job>]`**, last in the job that always runs, passes the run when each named job, read from the `needs` context the workflow hands over in `NEEDS`, succeeded or was skipped for want of work.
- **`budget`** runs `scripts/check-binary-budget.mjs` against the pull request's base, allowing an overrun when the pull request carries `binary-budget-approved` as the job runs; a label the host cannot be asked for fails the step.
- **`cla`** holds a pull request to the Contributor License Agreement (`src/release/cla.ts`, `cla-register.ts`; read through `src/host/github/cla.ts` with `contents: read` and `pull-requests: read`). The account that opened it and the account of the author of every commit its head adds to the base branch, an application's account and the repository owner's left out, must each be listed by its numeric `id` in `.github/cla-signatures.json` as `origin/<base>` holds it, never as the pull request's own tree does. It fails on an account that is not listed, on a commit whose author GitHub links to no account, on a register that is not `{ "signatures": [{ "account", "id", "signedAt", "comment" }] }` and on anything it cannot read, and passes on a run that checks no pull request. Only when an account is not listed does it read the pull request's comments: its log says how to sign (a comment that says `I have read the CLA Document and I hereby sign the CLA` and nothing else, from the account asked) or, for an account whose comment is there, prints the entry a maintainer adds to the register on the base branch, as [the workflows README](../../.github/workflows/README.md) describes. On a CI host the one line that says who does what next is also raised as an error annotation.
- **`version-check [--base <ref>] [--head <ref>]`** runs `hf run <library>:version-check --verbose=true` for each library `affected --target version-check` selects between the two revisions, and fails when any version is not the one its commits call for. It changes nothing: `npx hf push` bumps versions before it pushes. It removes its note on the pull request first and writes it again on a failure, with how to fix it; a note that cannot be removed or written is a warning, and the outcome is the versions' alone.
- **`tag`**, on a main run, pushes `<project>@<version>` for each project whose publish task succeeded, at the version its manifest holds, never moving a tag that exists, and hands the new tags on.
- **`release [--lookback <n>]`** cuts the release page of each of the newest `n` (3) version tags of each project that has none, its notes the version's section of the project's changelog, read with versioning's changelog parser, and links to the package and the changelog.
- **`dispatch-native --tags <tag>[,<tag>]`** starts the native build the layout names for each new tag of a project that has one.
- **`attach --tag <tag> <file> [<file> ...]`**, in each native build, attaches the binaries to the tag's release, each replacing a file of the same name. A path that does not exist, a pattern the shell left unexpanded included, is refused, and so is a call with no file. A release the tag lacks fails the step: the release job cuts it before the native builds are dispatched.

## Size measurement in a run

The `size` target runs `bin/size.ts` ([README](./README.md#size-analysis)), Linux only and heavy.

- A main plan asks the statistics service the layout names which publishable libraries' current version it holds no verified report or failure of the analyser's format for, and measures those, each after its publish where one is planned. When statistics does not answer, nothing is measured and the plan's summary says so.
- A pull request measures, with `--local`, each publishable library whose build it plans, after that build, and its run summary compares each with the newest verified report on statistics: the headline, the packed size and each entry's bundle minified and min+gzip.
- The pre-push hook measures nothing.

As a `size` task's process exits, before its slot starts another task, the pipeline reads the last line whatever the exit. A main run uploads the report whose SHA-256 equals the line's digest with a workload token of the statistics audience, sending it again after 1, 2 and 3 seconds and then every 10 for two minutes; records `bound-exceeded` and `analyser-error` as a failure of the version; and turns anything else, a non-zero exit or a missing line included, into a warning with nothing recorded, so the next main run measures it again. A `size` task always ends as a success: a size never turns a library's build red.

`size-backfill` (`src/size/backfill.ts`) settles each version it measures as a main run's `size` task is.

## Upstream type extraction

`src/types-extract/` reads Nx's TypeScript sources from GitHub at the tag `types-extract.config.ts` names, resolved once to a commit through the GitHub API and pinned in `types-extract.lock.json`, so every later run and every check reads the same bytes until the lock is deliberately updated. Nothing is installed or executed; files are fetched with `fetch` and parsed with the `typescript` package, syntactically, with no program or checker.

The configuration lists requests: a root module, the exported names wanted, how many references deep to follow, and the output file. The walk starts at the roots, follows every type reference through imports, re-exports and star exports within the followed directories, and places each declaration it reaches in the output of the first request that reached it, a root always in its own request's output.

What it cannot or will not carry is written as `unknown`, or as the type the configuration's `boundary.overrides` names for a declaration, and every such rewrite is a row of the generated `REPORT.md`:

- a reference past the depth;
- a declaration from a package or outside the followed directories;
- a `typeof` of a runtime value;
- an `any` (written as `unknown`);
- a parameter left untyped (annotated);
- an enum (carried as the union of its values);
- a class (carried as the interface of its public instance members);
- a namespace member (carried flattened under `<Namespace>_<Name>`).

Node built-in types stay imports; globals such as `Record` stay as written. The generated `NOTICE.md` lists the upstream files read and reproduces the upstream license.
