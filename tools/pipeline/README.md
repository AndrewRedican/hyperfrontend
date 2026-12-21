# @hyperfrontend/pipeline

This repository's pipeline and the tools around it: the compatibility document, the generated Nx-compatible declarations, artifact drift and the lint report. The command line and the graph they run on are [`@hyperfrontend/workspace`](../../libs/workspace/README.md).

## Executors

### lint-report

Run lint across all projects and generate a compact, LLM-formatted report.

```bash
npx hf run hyperfrontend:lint:all
```

**Output:** `lint-output.txt` at workspace root (gitignored).

#### Options

| Option        | Type    | Default           | Description                                   |
| ------------- | ------- | ----------------- | --------------------------------------------- |
| `outputPath`  | string  | `lint-output.txt` | Output file path relative to workspace root   |
| `affected`    | boolean | `false`           | Only lint affected projects (vs all)          |
| `maxFixes`    | number  | `5`               | Number of files to suggest fixing first       |
| `failOnError` | boolean | `true`            | Exit with non-zero code when errors are found |

## Compatibility matrix

The root `LIBRARY_COMPATIBILITY.md` is derived from every publishable package's `project.json` and `package.json`. This package holds the one generator every writer of that document shares:

| Export                                  | Purpose                                                                                                   |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `collectMatrixLibraries(workspaceRoot)` | Reads the rows: one per publishable library under `libs/` and `plugins/`, sorted by package name.         |
| `renderCompatibilityDocument(rows)`     | Renders the document text from collected rows.                                                            |
| `buildCompatibilityDocument(root)`      | Both steps in one call; what the lint rule compares the committed file against.                           |
| `refreshCompatibilityDocument(root)`    | Writes the document when its content changed and returns its path, or `null` when it was already current. |

The `lib-compatibility-matrix` lint rule checks and fixes the committed file through `buildCompatibilityDocument`; the version flow in `@hyperfrontend/package` calls `refreshCompatibilityDocument` after every bump so the regenerated document travels in the version commit.

## Node.js floor probe

`scripts/probe-node-floor.mjs` loads every export entry of every built package under `dist/libs`, each in a child process of its own, both as `import` and as `require`, and fails when any of them cannot load. The packages declare `engines.node` while the toolchain runs on a far newer release, so this is the only check that notices an entry reading a global the floor does not have. It is plain JavaScript with no dependencies so it runs on the floor release itself; the `node-floor` CI job builds the packages on the toolchain Node.js, lists the distinct floors the manifests declare with `--list-floors`, and runs the probe once on each of those exact releases, so a package is checked on the floor it names rather than on the lowest one any package names.

```bash
npx hf run-many -t build -p 'lib-*'
npx -y -p node@22.24.0 node tools/pipeline/scripts/probe-node-floor.mjs
node tools/pipeline/scripts/probe-node-floor.mjs --list-floors
```

One table at the top of the script carries the documented exceptions: entries that need a Node flag on some releases, passed the way the shipping code passes it. It is empty today; keep it in step with the package READMEs when an entry needs one. The probe checks that an entry loads, not that every export works: an API the floor lacks that is only read at call time still needs its own note in the package README.

A package whose own `engines.node` floor is above the running release is listed as skipped rather than probed. It never claimed to load there, so it is checked whenever the probe runs on a release it does cover; `@hyperfrontend/linter` and `@hyperfrontend/workspace` declare Node.js 24, a line above the floor the other packages share.

## Node.js support

`bin/node-support.ts` holds every Node.js release the workspace declares against the Long Term Support lines Node.js still maintains. The lines live in `node-support.json` at the repository root, copied from [Node's release schedule](https://github.com/nodejs/Release#release-schedule): per line the day it became Long Term Support, the day it reaches end of life, and the lowest release of it that may be declared.

```bash
npx hf run tool-pipeline:node-support
npx hf run tool-pipeline:node-support --write
node --import ./libs/workspace/src/hooks/index.ts tools/pipeline/bin/node-support.ts --upstream
node --import ./libs/workspace/src/hooks/index.ts tools/pipeline/bin/node-support.ts --today=2027-03-31
```

A package runs on Node.js when its manifest declares a command, when one of its sources imports a `node:` built-in (tests, test utilities and declarations aside), or when it depends on a package that does, however far down. The report names the reason beside each one. Such a package must declare `engines.node` as `>=major.minor.patch` on a listed line, at or above that line's lowest accepted release. A package that imports nothing of Node.js keeps the floor it has: nothing in it is patched by a Node.js release. No package, of either kind, may declare a floor below the floor of a first-party dependency.

The workspace's own release is held the same way. `.nvmrc` is the one pin: continuous integration, the Railway builds and the development container all install what it names, so the root manifest must declare `>=` that release and `.devcontainer/devcontainer.json` must install it. So is the floor the generators give a package that declares none (`DEFAULT_NODE_ENGINE` in `libs/workspace/src/generators/shared/node-floor.ts`), since a new package ships with it.

An application of the workspace that declares a range, as the demonstrations do, is held the same way. Each alternative of its `engines.node` (`^major.minor.patch` or `>=major.minor.patch`, joined by `||`) must start on a listed line that has not ended, at or above that line's lowest accepted release, with the same warning and error by date.

`NODE_SUPPORT.md` at the repository root is the published statement of the policy, and the documentation site renders it as a page. It is generated from the policy file and the manifests, so the check fails while the committed copy differs from what they give, and `--write` regenerates it.

Time is a rule of its own, which is why this is not a lint rule whose outcome a later run could inherit:

| Day                                    | What a floor or a pin on that line gets         |
| -------------------------------------- | ----------------------------------------------- |
| Thirty days before the line's last day | A warning, which names the release to move to   |
| The day the line reaches end of life   | An error, on that day and on every day after it |

`--upstream` adds the two rules that need what Node.js publishes. The policy file must hold the days Node's schedule holds, and every line the schedule lists as Long Term Support today, so a day Node.js moves is noticed. And the pinned release may lack a security release of its line for fourteen days: a warning until then, an error after. `--today` rehearses the check on another day. Exit code 0 means nothing is an error, 1 that something is, and 2 that the check could not be made: an unreadable policy file, or Node.js not answering.

On a CI host every finding is also raised as an annotation, so a warning shows on the run's page before it becomes an error.

## Railway deploy

`scripts/railway-deploy.mjs` deploys one commit to one Railway service and waits for the deployment to end. The pipeline runs it as the `deploy` task of a demo on `main`, after the demo's own tasks have passed, so each demo goes live on its own evidence rather than after every check suite of the commit. The services deploy the same way: `statistics`, `run-state`, `artifact-host`, `shield`, `logs` and `forge`. A deploy is a demo's release: it is planned only when the push can alter what the demo's build emits, which the plan reads from the selection of builds with the `engine` and `executorShared` inputs left out, as the version flow does for a library. A build selected only because the engine that runs it changed deploys nothing, and neither does a run of everything, which has no change to ship; the redeploy workflow rebuilds a demo by hand. It runs the Railway CLI, fetched by npx at a pinned release, as `redeploy --service <service> --commit <sha>`: Railway builds that exact commit from the service's connected repository once, without pinning it, so a later push to `main` while the run is still going never slips into the build. The CLI's own push trigger is quiet in `.railway/railway.ts` (every service watches a path no commit touches, and Wait for CI is off), so the pipeline is the only thing that deploys. Plain JavaScript with no dependencies, like the probe.

```bash
HF_DEPLOY_SERVICE=clock RAILWAY_TOKEN=<project token> node tools/pipeline/scripts/railway-deploy.mjs
HF_DEPLOY_SERVICE=clock HF_DEPLOY_COMMIT=<sha> HF_DEPLOY_TIMEOUT=45 node tools/pipeline/scripts/railway-deploy.mjs
```

`HF_DEPLOY_SERVICE` is the service as the demo's `metadata.deploy.service` names it; `RAILWAY_TOKEN` is a project token of the production environment (the `RAILWAY_TOKEN` repository secret on CI); the commit defaults to `GITHUB_SHA`, then the checked-out head; the wait defaults to 30 minutes, for both attempts together. The script reads the deployment's status every 15 seconds and exits non-zero when it ends as anything but `SUCCESS`, so the task's outcome means the demo is serving the commit. When the deployment ends `FAILED` the script first prints the last 40 lines of its build log (`railway logs <deployment> --service <service> --build --lines 40`), because Railway keeps that log for days only; when the log cannot be read it says so, and the failure it reports is the same either way. A deployment that ends `FAILED` is then started once more, a minute later: Railway's builders fail now and then for reasons of their own, such as a cached image layer they can no longer fetch, and a cause in the commit fails the second build the same way at the cost of one build. Any other end, or a second `FAILED`, fails the task. The `railway-redeploy` workflow (`.github/workflows/railway-redeploy.yml`) runs the same script by hand, for any set of services or all of them, when a demo has to be rebuilt without a change to its service; a variable added in the dashboard to force a rebuild is drift the provision refuses on the next push to `main`.

A failed deploy leaves the demo serving its previous deployment, and no later run repairs it: a deploy is planned only for a push that alters the demo's build, so a later push deploys the demo again only when it alters that build. It holds back none of the run's publishes, tags or releases, which follow the publishes alone. Read the printed build logs first. When they show a cause outside the repository that outlasted the second attempt, such as a builder outage on Railway's side, dispatch `railway-redeploy` with the failed services and the run's commit:

```bash
gh workflow run railway-redeploy.yml \
  -f services="clock heartbeat" \
  -f commit=<sha>
```

Rerunning the failed jobs of the run deploys again too, but it runs the whole Linux environment job a second time. A cause in the repository is fixed by a push.

## Railway provision

`scripts/railway-provision.mjs` applies `.railway/railway.ts` to the production environment when the two differ. The pipeline runs it as the `provision` task of the workspace on `main` whenever a deploy is planned or the push changed the file, after the workspace's lint and before every deploy, so each demo deploys with the settings the commit declares. It runs `config plan --detailed-exit-code --out <plan>`; when the plan shows changes it runs `config apply --plan <plan> --json`, which lands exactly the plan the log shows and fails if the environment moved since. It never passes `--confirm-destructive`, so a plan that deletes a service or a volume fails the task and the deploys behind it, and is applied by hand. The CLI is the release the deploy pins. The `railway` package that evaluates the file finds the CLI through `$_`, which the shell sets to whatever it ran last, so the script removes it from the CLI's environment.

```bash
RAILWAY_TOKEN=<project token> node tools/pipeline/scripts/railway-provision.mjs
RAILWAY_TOKEN=<project token> HF_PROVISION_PLAN=/tmp/railway-plan.json node tools/pipeline/scripts/railway-provision.mjs
```

`RAILWAY_TOKEN` is a project token of the production environment, as for the deploy; the plan is written to `.hf/pipeline/railway-plan.json` unless `HF_PROVISION_PLAN` names another file. The script prints `railway.ts is applied` when nothing differs and `applied railway.ts` after an apply, and exits non-zero on any other outcome.

## Binary budget

`scripts/check-binary-budget.mjs` stops a change from growing the repository with large files. Every committed byte stays in the history each clone downloads, and GitHub keeps it even after a history rewrite, so the check runs before a file lands rather than after. It walks every object the change adds on top of its base, across every commit rather than the net diff, so a file added and deleted again on the branch still counts. Anything reachable from the base costs nothing, so moving, renaming or restoring a file is free, and so is merging the base in.

| Limit                       | Applies to                                                                | Over it                                        |
| --------------------------- | ------------------------------------------------------------------------- | ---------------------------------------------- |
| 2,000,000 bytes             | any single file, whatever its type                                        | always fails                                   |
| 2 MiB charged per change    | images, video, audio, archives, documents, fonts and WebAssembly, charged | fails unless approved, and warns when approved |
| 8 MiB of history per change | the same files at their full size, replacements included                  | fails unless approved, and warns when approved |

What a binary file is charged against the budget depends on what it does to the repository:

| The file                                                                        | Is charged                  |
| ------------------------------------------------------------------------------- | --------------------------- |
| is new                                                                          | its size                    |
| replaces a file the base holds                                                  | what it adds over that file |
| was added by the change and is no longer in it (an earlier take of a recording) | its size                    |

A file replaces the one at its own path, or one the change removes from the same directory whose name differs only in its version number, as `shell-0.3.0.tgz` gives way to `shell-0.4.0.tgz`. So a recording made again or a vendored archive packed again costs the budget only its growth, and the budget is left for what makes a checkout larger. Every clone still downloads a replacement, which is what the history ceiling bounds: it counts each new binary file at its full size.

It runs in three places:

- The `binary-budget` job in `ci-pr.yml` checks the pull request against its base and gates `status`. To approve an overrun of the budget or the ceiling, add the `binary-budget-approved` label to the pull request and re-run the failed jobs; the label is read when the job runs.
- The `pre-commit` hook checks the staged changes as the next commit. Only what that commit adds is held to the per-file limit, so later commits are not blocked by an oversized earlier one.
- The `pre-push` hook checks the checked-out branch against `origin/main`, the way CI does. It checks the checked-out branch rather than each pushed ref; CI covers both.

Both hooks report an overrun of the budget or the ceiling as a warning, because approval is a decision for the pull request. Without an `origin/main` they warn and measure from `HEAD`, so a clone without it can still commit and push. Nothing overrides the per-file limit: a file that large belongs outside Git, for example as an absolute-URL video source on the docs site or a release asset. Raising a limit means editing the constant at the top of the script, in a reviewed commit.

```bash
node tools/pipeline/scripts/check-binary-budget.mjs
node tools/pipeline/scripts/check-binary-budget.mjs --staged
node tools/pipeline/scripts/check-binary-budget.mjs --base <rev> --allow-over-budget
```

It is plain JavaScript with no dependencies, so the CI job runs it without installing the workspace. When `GITHUB_STEP_SUMMARY` is set it also appends the new binary files, with what each is charged, to the job summary.

## Dependency audit

`scripts/audit.mjs` fails a lockfile whose dependencies carry a security advisory, apart from the advisories recorded in `audit-exceptions.json` at the repository root. `npm audit` has one dial, a severity floor, and no way to excuse a single advisory. When an advisory has no patched release there is nothing to upgrade to or override with, and the dial leaves two moves: stay red, or stop looking at every advisory of that severity. The script reads the same report and excuses only the advisories that are named, each with the reason it cannot be fixed and the day the exception ends.

An exception is a debt with a due date, and the check collects it:

| Situation                                                     | What the check does                                                         |
| ------------------------------------------------------------- | --------------------------------------------------------------------------- |
| The advisory is reported and its exception is current         | passes, and prints the exception with its reason and last day on every run  |
| The exception's `until` day has passed                        | fails, and says to look for a patched release before moving the day forward |
| A root listed in the exception's `roots` no longer reports it | fails, and says to remove the root, or the entry when it was the last       |
| The advisory is not in the file                               | fails at or above the level, as `npm audit` would                           |

```json
{
  "advisory": "GHSA-fc5q-39xc-vjpf",
  "package": "picomatch",
  "recorded": "2026-11-17",
  "until": "2026-12-17",
  "reason": "No patched release exists: the advisory covers every version through 4.0.7, the latest.",
  "resolve": "upgrade the parents that pin picomatch, or override it to the first patched release, then delete this entry."
}
```

`advisory`, `package`, `reason`, `resolve` and `until` are required. `roots` limits an exception to the lockfile directories it lists, for a cause that belongs to one project; without it the exception holds wherever the advisory is reported. Keep `until` about a month out: its only job is to make someone look again.

It runs in three places, with one list of exceptions between them:

- The `audit` target every lockfile root declares runs it at `moderate`; `npx hf run-many -t audit --all` covers them all.
- The `pre-push` hook runs that command after the binary budget, and a failure stops the push before the longer steps start.
- The `dependency audit` job in `security-scan.yml` runs it on the root lockfile at `high`.

```bash
node tools/pipeline/scripts/audit.mjs
node tools/pipeline/scripts/audit.mjs --root apps/docs-site --level high
```

It is plain JavaScript with no dependencies, so the CI job runs it without installing the workspace. It exits 0 when nothing is left outside the exceptions, 1 on a failure of the table above, and 2 on bad arguments, an unreadable exceptions file, or an audit that could not be run.

## Size analysis

`src/size/` measures a package the way a consumer meets it and writes a size report in the format `@hyperfrontend/badges/size-report` defines: every file of the tarball with its raw, gzip and brotli sizes, its role and format; every file a consumer loads minified alone with terser; each `exports` entry bundled by rollup with every export kept, and each export alone, with the files each retains, the bytes rollup rendered of each file after tree-shaking and before minification, and the specifiers each leaves external (Node.js built-ins, peer dependencies and the package's own dependencies); the headline the size badge shows, the largest entry's bundle minified with the smallest other entry whose bundle holds code or, without an ESM entry, the packed size. A consumer pays for the entries it imports, so the root alone would head a package whose root is a facade or holds types only with a figure no import of it costs.

```bash
node --import ./libs/workspace/src/hooks/index.ts tools/pipeline/bin/size.ts lib-nexus
node --import ./libs/workspace/src/hooks/index.ts tools/pipeline/bin/size.ts lib-nexus --local
```

The first measures the tarball npm holds for the version the library's manifest names, or for the version `--version=<version>` names, after checking it against npm's integrity, and with `--after-publish` waits up to five minutes for npm to know the version. `--local` measures the library's build under `dist/`, packed as `npm pack` packs it. Either writes `dist/size/<projectRoot>/report.json` and ends with one line the pipeline reads: `size-report <sha256 of the file>`, `size-held` (statistics already holds a measurement of the version) or `size-failure <reason> <base64 detail>`, with `bound-exceeded`, `analyser-error` or `transient`. It exits zero after any of the three.

The `size` target runs the command, Linux only and heavy. A main plan asks the statistics service the layout names which publishable libraries' current version it holds no verified report or failure of the analyser's format for, and measures those, each after its publish where one is planned; when statistics does not answer, nothing is measured and the plan's summary says so. A pull request measures, with `--local`, each publishable library whose build it plans, after that build, and its run summary compares each with the newest verified report on statistics: the headline, the packed size and each entry's bundle minified and min+gzip. The pre-push hook measures nothing. As a `size` task's process exits, before its slot starts another task, the pipeline reads the last line whatever the exit: a main run uploads the report whose SHA-256 equals the line's digest with a workload token of the statistics audience, sending it again after 1, 2 and 3 seconds and then every 10 for two minutes; records `bound-exceeded` and `analyser-error` as a failure of the version; and turns anything else, a non-zero exit or a missing line included, into a warning with nothing recorded, so the next main run measures it again. A `size` task always ends as a success: a size never turns a library's build red.

`pipeline size-backfill [--parallel <n>] [--dry-run] [--summary]` measures earlier releases, for the `size-backfill` input of `ci-main.yml`. Of each publishable library it takes the ten newest releases npm lists, prereleases left out, that statistics holds no verified report or failure of the analyser's format for (`src/size/backfill.ts`). It runs the command above with `--version` for each, under the `size` limit, `--parallel` libraries at a time (two by default) and the versions of one library one after another, since they share a report file. Each is settled as a main run's `size` task is. `--dry-run` only lists the versions, and when npm or statistics does not answer, nothing is chosen and the command fails.

## Pipeline

`src/pipeline/` plans and runs the continuous integration: what the pull-request and main workflows execute and what the pre-push hook executes locally. `bin/pipeline.ts` runs on the workspace Node.js with the alias hook, like the lint CLI.

```bash
node --import ./libs/workspace/src/hooks/index.ts tools/pipeline/bin/pipeline.ts plan --base origin/main --summary
node --import ./libs/workspace/src/hooks/index.ts tools/pipeline/bin/pipeline.ts run --environment linux
node --import ./libs/workspace/src/hooks/index.ts tools/pipeline/bin/pipeline.ts run --local
node --import ./libs/workspace/src/hooks/index.ts tools/pipeline/bin/pipeline.ts affected --target version --projects
node --import ./libs/workspace/src/hooks/index.ts tools/pipeline/bin/pipeline.ts rehearse --main --all --fail windows:lib-forge:test
```

`plan` asks the owned selection (`src/graph/affected`) which tasks of `typecheck`, `lint`, `test`, `build` and `e2e` a change reaches and writes `.hf/pipeline/plan.json`: a list of **chains**, one project on one environment, each holding its tasks, the prerequisites between them (`typecheck` before `build`; `build` before `e2e`, the floor probe, the consumer smoke, a `verify` and `publish`; every task's `dependsOn`), the reason each task is in and, in `skipped`, the rule that made every other task safe to leave out. An `e2e-<lib>` project's task joins the chain of the library it tests. Every planned task's `dependsOn` is planned too, transitively and as tasks of the same environment, one per id however many tasks need it (an application's `install` once for all its tasks, `demo-koi-lib:verify` before `demo-koi-pond:build`), each with a `pipeline-task` reason naming the tasks that need it. `dependsOn` is read in three forms, `target`, `^target` (that target of each project the project depends on) and `project:target`, and any other entry stops the plan with an error; an e2e task's `^build` means the build of the library it tests alone, since the e2e executor loads every other workspace package from source. The selection reads `dependsOn` through the same rule (`src/graph/depends-on.ts`). One input is left out of what a plan reads: the builder's manifest (the `toolchainManifest` named input in `hf.json`). A release counts it, since the builder's dependencies shape what every library ships, but a build inside the workspace takes those dependencies from the root install, whose manifest and lock file select every task when they change. A version bump or a pin in that manifest therefore plans the builder's own chain and the libraries that bundle the builder, and no other build. The Linux environment carries every chain; the Windows and macOS environments each carry the `typecheck`, `lint`, `test`, `build` and `e2e` of the libraries and tools, and the smokes of a library whose e2e project ships `scripts/consumer-smoke.mjs`. Chains are ranked heaviest first: libraries with a build by dependency depth, then the other libraries and tools, then the applications. `--all` plans every task of every project; `--fallback-all` does so when the base is not an ancestor of the head; `--main` adds `publish` after the builds of publishable libraries (in dependency order through `needs`) and `deploy` after the builds of the demos whose `metadata.deploy` names a Railway service, each after every other task of its chain, and `--catch-up` asks npm about every publishable library's current version and adds a whole chain for one the registry positively lacks; `--hand-off` writes the `environments` matrix and `has-work` for the later jobs and puts the graph the plan was made from beside the plan, for the legs. On a pull request the base is the branch it is proposed to, `origin/<base>`, unless `--base` names another.

`run` executes one environment's chains with a scheduler: a task starts the moment every task it needs has succeeded and a slot is free (`--parallel` tasks at once, the CPU count by default, light and heavy together; of those, library builds up to `--heavy`, two on CI, one under `--local` unless `--heavy` names more, and one below 12 GB of memory), so the tasks running at once never outnumber the processors, the ready tasks are served by chain rank, a library build before any light task, the dependents of a failure are skipped with the prerequisite named, and the task at the root with what its result says when that is another task, transitively and whatever order the tasks are listed in, a task whose runner throws or rejects ends as a failure, everything independent keeps running, and a running task is never aborted because another failed. Each task of a project is `bin/hf.ts run <project>:<target>` (below), which runs that task alone, started in its own process group so that stopping it ends every process it started (`taskkill /T` on Windows); the probe runs `scripts/probe-node-floor.mjs` on the package's declared floor through `npx -y -p node@<floor>`, the smoke runs the e2e project's script on the floor and on the newest release of its major, and the deploy runs `scripts/railway-deploy.mjs` with the service in `HF_DEPLOY_SERVICE` (below). Output is written per task under `.hf/pipeline/logs/` as it arrives, so a task that never ends still leaves its log, and replayed as one block (`::group::` on GitHub) when the task ends. A task has a time limit by its target (`test` 20 minutes, `e2e` 45, `build` 75, `size` 30, `deploy` 40, `publish` 15 counted after its wait at the gate, any other 10): at the limit it is stopped and ends as a failure whose detail is `time-limit: did not end within <N> min`, whatever its process exited with. A task stopped by its limit or by a signal to the run that has not closed five seconds later is ended without its close: its process group gets `SIGKILL` (not on Windows, where `taskkill` already forced), its output pipes are closed, and it ends with what it had printed. The run says how many tasks it runs at once, and how many of them heavy, in its first line, names every five minutes each task that has run that long, and says at once when `SIGINT`, `SIGTERM` or `SIGBREAK` reaches it, which stops the running tasks, ends the wait at the gate and cancels the rest. `--wait-for "<job name>[,<job name>]"` holds each publish to its own project's chain on every named sibling environment the plan holds, and to nothing else of that environment. The gate (`src/pipeline/siblings.ts`, `publish-gate.ts`) waits once for the sibling job to end, through the jobs of the run (GitHub API, `actions: read`). A job that ended with success ran every chain to success, so every publish may run. A job that ended any other way is judged chain by chain from the results file it uploaded (`pipeline-results-<environment>`, read through the artifacts API and checked against the digest the host keeps): a publish runs when the file stands on the plan's tree and holds every task of its project's chain there as a success (`src/pipeline/chain-proof.ts`), and is skipped otherwise with the task that fell short named, a failure before the tasks it kept from running, so one chain failing, or the job stopping part-way, holds back only the publishes it leaves unproven. Results that cannot be read after three tries prove nothing and close the gate for every chain of that environment, as does a job that has not ended within 150 minutes, the sibling jobs' own limit (a failed request to the jobs API counts as a job still running and is asked again until then; when the last one failed, the reason names its error). A project the plan gives no chain on an environment has nothing there to wait for, and a library that depends on a held one is skipped as the dependent of a skipped publish, its detail naming the publish at the root and what held it. The run summary of the environment that publishes ends its task table with what became of each publish: published, held or failed, and by what. The host alone decides, since the run state holds how an environment ended and not how a chain did; `--checks` creates one check run per chain (`<project> (<environment>)`, `checks: write`, best-effort), rewrites it as each of its tasks ends and completes it with the chain's conclusion, sending a chain's requests one at a time after its create, replacing a rewrite still waiting with a newer one and dropping it once the completion is queued, so the completion is always the last request; a chain whose tasks all end before any starts still gets its check run, opened as its first task ends. Check runs are a display: nothing reads one back. The ids of the check runs are kept in `.hf/pipeline/checks-<environment>.json` as they are created and completed. The results land in `.hf/pipeline/results-<environment>.json`, rewritten as every task starts and ends with `complete: false`, the tasks then running under `running`, and once more at the end with `complete: true`, so a job killed outright still leaves the tasks that had ended and the ones it was running; the summary (totals, task table, Mermaid timeline) on standard output and, with `--summary`, in the job summary. The exit code is zero only when every task succeeded. `--local` is the pre-push hook's run and differs in four ways. It plans from the merge base with `origin/main` to the working tree. It runs in three stages (`src/pipeline/local.ts`): the type checks and lints, then the tests, then everything else, a prerequisite such as an `install` moving to the earliest stage that needs it; every task of a stage runs to its end and each failure is reported, and a stage with a failure ends the run, the tasks of the later stages recorded as skipped with `stage-failed`. And it shows the progress view of `@hyperfrontend/workspace` in place of the replay and the summary: the plan in one sentence, a line per task as it ends, a sign of life for a task that runs long, the excerpt of a failed task's log with the log's path, and at the end a matrix of projects by targets with the totals. And it inherits from its own last run on the machine, as described below. It runs one task at a time unless `--parallel` and `--heavy` say otherwise.

`plan --checks` also publishes the plan as a `pipeline plan` check run on the head commit, created complete in one request so that a cancelled job never leaves it in progress: its summary is the plan summary. The plan summary lists at most five reasons per task and then how many more there are, and says in one line how many changed files do not reach a skipped task, so the summary of a wide change fits the megabyte a job summary may hold; the plan file keeps every reason. Every check run the pipeline creates, the plan's and each chain's, carries `<run id>/<attempt>` as its `external_id`: GitHub files a check run under the commit, in a suite shared by every run on that commit and every attempt of a run, so the name alone does not say whose it is.

`plan --inherit` on a pull request, and `plan --inherit-from <dir>` anywhere, let a task keep the outcome of an earlier run in place of running (`src/pipeline/inherit.ts`, `previous.ts`, `tested.ts`). Every plan records `tested`: the tree it was made on (the working tree as a git tree, untracked files included, written from a copy of the index that keeps the index's own time, so the real index is never touched; git stores each untracked file that is not ignored as an object to do so, which a large stray file makes slow the first time) and, on a pull request, the head, the base and GitHub's merge of the two. Every results file carries that `tested`, the workflow run that wrote it (`run`: id, attempt, head commit and page; null on this machine) and the Node.js release (`node`). `--inherit` inherits nothing on a rerun, for a fork or under the label `pipeline-run-all`, each said in a line; otherwise each environment takes the newest of the pull request's five earlier runs whose results stand on a tree, as the run-state service holds them. Nothing else is asked: a read the service does not answer, or a search that takes five minutes, inherits nothing on any environment and says so in one line. The directory of `--inherit-from` holds `<environment>/results-<environment>.json` of an earlier run per environment. For each environment the tree its file names is found again (in the clone as it is, else rebuilt with `git merge-tree --write-tree` from the recorded head and base, else read off the recorded merge commit, each fetched when missing, and accepted only under the recorded id), the files that differ from that tree to this one are listed with no merge base and no index, and the same planner plans that change. Then, per environment: every task that second plan holds runs; every task without a recorded `success` runs, and so does every task it needs, transitively; every other task is marked `inherited` with its origin (the run, its attempt, head commit and page, the tree, the Node.js release and when the task ended). A success that was itself inherited keeps the origin it came with, a task that ended more than seven days ago is no proof, and neither is a success whose origin is not shaped like one (a run and an attempt that are numbers, ids that are object ids, a Node.js release, a time), since the file is another run's and its text reaches git and the log. Nothing is stored or restored and no file's content is judged: it is the selection asked over a shorter range, and the plan stays the whole plan. Nothing is inherited, each case with a line saying so, by a plan that runs everything or publishes, on an environment without an earlier results file naming its tree, from a tree the clone cannot be made to hold, or across a change to a file no task reads as an input although it decides what a task id runs or what a recorded outcome means (`bin/pipeline.ts`, `src/pipeline/`, `scripts/probe-node-floor.mjs`, `libs/workspace/bin/hf.mjs` and `libs/workspace/src/bin/`, the forge files that read the GitHub job, specs and `__test-utils__` aside) or how an environment is checked out, installed and started (`.github/workflows/ci-pr.yml`, `.github/actions/`, `.npmrc`, `.nvmrc`, `.gitattributes`). A rename with one side under `.hfignore` counts as the deletion of the old path or the addition of the new one, never as nothing. `--inherit` and `--inherit-from` are refused together with `--main` or `--all`. Finding the earlier tree gives each git command, a fetch included, two minutes and no prompt; a failure of any step of all this costs the inheritance and never the plan. The plan summary leads with how many tasks run and how many inherit and marks the inherited ones ↩️.

`run` gives every inherited task its result before anything starts: a `success` with no exit code, no log and no times, its `detail` naming the run, and `inherited` holding the origin. Those results are written to the results file at once, so a run cancelled early still hands them on. The scheduler takes the other tasks, each without its needs on inherited tasks. A chain inherited whole gets its check run created already completed, titled by how many tasks it inherits and from which run, the requests of all such chains sent one after another with a second's rest after each; a chain inherited in part keeps the usual check run, its inherited tasks counted as ended from the start. The totals count inherited tasks apart from the ones that ran, and the timeline is left out when no task ran. Before any of it, the environment compares its Node.js release with the one its inherited tasks ran on and, on a difference, clears every mark of its environment and runs the plan as it is. `--local` inherits from the last run on the same machine: it reads `.hf/pipeline/results-<environment>.json` before planning, shows the inherited tasks as one counted line above the stages, and replaces the file at the end as before, so the next push inherits from this one, including from a run a failed stage ended. `--no-inherit`, `HF_PIPELINE_INHERIT=0`, `--all` or `--main` runs everything the branch reaches; the first two also hold on `plan --inherit` and `--inherit-from`, which then mark nothing, and on a plain `run`, which then clears the marks of its environment and says so. The hook inherits only from a file an earlier `run --local` wrote: a plain `run` of a plan file writes the same path, but its tree is the plan's and not surely the one its tasks ran on, so the hook takes nothing from it, and the hook never asks GitHub what a workflow run proved.

`finalize [--environment <env>]` runs after `run` whatever happened (`if: always()`): when the results file says the run did not end, it ends each task the file lists as running as `cancelled` from its own start (`did not end: the job was stopped`), stamps the run's end with its own time, rewrites the file, sends the leg to the run state again with each task's end before the leg's, and summarises the tasks; and it completes every check run the run created and never completed: as `cancelled`, naming how many of the chain's tasks had ended, or with the chain's own conclusion when every task of it has a result, which is what a run leaves after the API refused it mid-way. A completion the API will not take is a notice and leaves that check run open; it never fails the command.

A main run's and a pull request's state goes to the run-state service the layout names (`runs.hyperfrontend.dev`, `src/run-state/`), through the `@hyperfrontend/forge/runs/client` writer with a workload token of the job; off a CI host, on any other run, or in a job that may not ask for a token, nothing is written. The job is read by `@hyperfrontend/forge`'s GitHub Actions adapter; the pipeline adds its runners and the matrix the plan hands on. `open` (`--main` on a main run), the first step of the `plan` job after the installation, opens the attempt. `plan` writes the plan, and on a main run the explorer document of the graph the plan was made from where it fits the service's bound. `plan --planned-base` asks the service, in one question, which of the 50 first parents before the head a main run planned. Each leg's `run` writes that the leg started, each task as it starts and ends, and how the leg ended; `finalize` sends a leg that did not end again from its results file. `close` (`--main` on a main run), in the job that always runs, sends every leg of this attempt again from its results file, an ended phase for each job the layout maps to one and the host did not skip (`plan`, `binary-budget`, `version-check`, `push-tags`, `github-release` as `release`, `dispatch-native-builds` as `native-builds`), and the end: `failure` when a leg or a phase job failed or a planned leg was skipped, else `cancelled` when one was cancelled, else `success`. Every report is built by one function from the plan or the results file, so a report sent again is the same text. Each command waits for its writes and prints a warning for each it could not deliver. A test task of the test executor that succeeds carries its coverage: as its process exits, before its slot starts another task, `run` reads `lcov.info` from the target's `coverageDirectory` (from `project.json` over `hf.json`'s defaults, else `coverage/<projectRoot>`) and puts the lines, branches and functions covered into the task's entry of the results file, from which its report is built. From `near-limit.json` beside it, the same entry takes the tests and spec files that passed above the project's share of their time limit; the leg's summary lists them, and the task's report carries the 20 closest to their limit. A leg's results file holds the address of its job's page where the workflow hands the step the job's check run id, and every report of the leg carries it. On a main run, `open` and `close` ask the host which pull request's merge made the commit and link it in the header; a lookup that fails is a notice and no link. The closing job reports each phase with its job's start, end and page. No task's environment holds the host's credential variables; a `publish` task of a main plan, known by its executor `@hyperfrontend/workspace:publish`, keeps the two variables npm asks for a provenance token with.

The jobs around the legs call commands too, so no workflow step holds more than a call. `graph-state` builds the graph and hands its digest on; `graph-state --expect <digest>` fails a leg whose graph differs. `verdict --require <job>[,<job>]`, last in the job that always runs, passes the run when each named job, read from the `needs` context the workflow hands over in `NEEDS`, succeeded or was skipped for want of work. `budget` runs `scripts/check-binary-budget.mjs` against the pull request's base, allowing an overrun when the pull request carries `binary-budget-approved` as the job runs; a label the host cannot be asked for fails the step. `version-check [--base <ref>] [--head <ref>]` runs `hf run <library>:version-check --verbose=true` for each library `affected --target version-check` selects between the two revisions, and fails when any version is not the one its commits call for. It changes nothing: `npx hf push` bumps versions before it pushes. It removes its note on the pull request first and writes it again on a failure, with how to fix it; a note that cannot be removed or written is a warning, and the outcome is the versions' alone. On a main run, `tag` pushes `<project>@<version>` for each project whose publish task succeeded, at the version its manifest holds, never moving a tag that exists, and hands the new tags on; `release [--lookback <n>]` cuts the release page of each of the newest `n` (3) version tags of each project that has none, its notes the version's section of the project's changelog, read with versioning's changelog parser, and links to the package and the changelog; `dispatch-native --tags <tag>[,<tag>]` starts the native build the layout names for each new tag of a project that has one. `attach --tag <tag> <file> [<file> ...]`, in each native build, attaches the binaries to the tag's release, each replacing a file of the same name; a path that does not exist, a pattern the shell left unexpanded included, is refused, and so is a call with no file. A release the tag lacks fails the step: the release job cuts it before the native builds are dispatched.

`rehearse` runs every leg of a plan through the scheduler and the publish gate a run uses, in a moment and on any machine, with each task's outcome said by the command line in place of a process (`src/pipeline/rehearse.ts`): every task succeeds unless `--fail <leg>:<task id>` fails it, `--stop <leg>:<task id>` stops its leg as it starts, or `--lose <leg>` makes a leg's job leave no results, each as often as needed. It prints each leg with the tasks that did not succeed, what became of each publish and by what it was held, and every line the gate said. The plan is the working tree's (`--main --all` for everything with the publishes), a plan file (`--plan`), or the one a run left (`--from <dir>`), whose recorded results are then replayed: the sibling legs' as they are, the publishing leg's up to its publishes, which are decided again. `<dir>` is the pipeline directory of a run on this machine or the artifacts of a workflow run as `gh run download <run> --dir <dir>` unpacks them, so `rehearse --from <dir>` answers what a past run should have published. `compare --left <dir> --right <dir>` sets two such runs side by side: whether they stood on the same tree, what each planned, how much each ran and how much it kept from an earlier run, the tasks only one planned, and the tasks that ended differently, failures first; it is how a pull request's run is held against the run of its merge. `gate [--plan <file>]`, a step of the `status` job of both workflows, asks the host for what the gate reads once the legs have ended, the same way the gate asks (`src/pipeline/gate-probe.ts`): how each leg's job ended and the results it uploaded, judged chain by chain. It prints a row per leg and the chains a publish would be held for, and fails when the reads are not sound: the host names no end of a leg's job, or a leg that succeeded left results that cannot be read or that leave one of its chains unproven. Only a run on main publishes, so this is where a change to the gate, or to what the host answers, fails a pull request's run before the merge.

`affected --target <t>` prints the tasks (or `--projects`, the projects; `--json`, the whole affected set) the owned selection picks for one target, and nothing else on standard output: the graph-state line goes to standard error. `version-check` reads the same selection.

## Artifact drift

`scripts/artifact-drift.ts` reports whether the packages the workspace would publish now differ from what the registry holds at the same version: it rebuilds the named projects (or every project with a `publish` target), packs each `dist` with `npm pack --dry-run --json`, hashes the listed files, retrieves the published tarball with `npm pack <name>@<version> --ignore-scripts`, reads it with the tar reader in `src/artifact-drift/` (no system `tar`), and prints the files added, removed and changed with a content hash of each side. It reports and exits zero; nothing acts on it.

```bash
node --import ./libs/workspace/src/hooks/index.ts \
  tools/pipeline/scripts/artifact-drift.ts --projects lib-logging,lib-nexus
node --import ./libs/workspace/src/hooks/index.ts \
  tools/pipeline/scripts/artifact-drift.ts --skip-build
```

## Upstream type extraction

`src/types-extract/` generates the `@nx/devkit`-compatible declarations the workspace compiles against instead of the devkit's own types: `libs/integrations/nx/src/compat/`. It reads Nx's TypeScript sources from GitHub at the tag `types-extract.config.ts` names, resolved once to a commit through the GitHub API and pinned in `types-extract.lock.json`, so every later run and every check reads the same bytes until the lock is deliberately updated. Nothing is installed or executed; files are fetched with `fetch` and parsed with the `typescript` package, syntactically, with no program or checker.

The configuration lists requests: a root module, the exported names wanted, how many references deep to follow, and the output file. The walk starts at the roots, follows every type reference through imports, re-exports and star exports within the followed directories, and places each declaration it reaches in the output of the first request that reached it, a root always in its own request's output. What it cannot or will not carry is written as `unknown`, or as the type the configuration's `boundary.overrides` names for a declaration, and every such rewrite is a row of the generated `REPORT.md`: a reference past the depth, a declaration from a package or outside the followed directories, a `typeof` of a runtime value, an `any` (written as `unknown`), a parameter left untyped (annotated), an enum (carried as the union of its values), a class (carried as the interface of its public instance members), a namespace member (carried flattened under `<Namespace>_<Name>`). Node built-in types stay imports; globals such as `Record` stay as written. The generated `NOTICE.md` lists the upstream files read and reproduces the upstream license.

```bash
npx hf run tool-pipeline:types-extract
npx hf run tool-pipeline:types-extract-check
node --import ./libs/workspace/src/hooks/index.ts tools/pipeline/bin/types-extract.ts --update
```

The first command regenerates the files and the lock, writing only what changed. The check regenerates in memory and fails on any byte that differs from the disk, or when the lock does not pin every source as configured; run it twice to see that the output is deterministic. `--update` re-resolves every ref, which is how a branch ref is moved; a tag never moves, so changing the Nx version is editing `ref` in the configuration and running the first command. `GITHUB_TOKEN`, when set, authenticates the API call that resolves the ref.

## Future Executors

- `typecheck-report`: Type error report
- `test-report`: Test failure report
