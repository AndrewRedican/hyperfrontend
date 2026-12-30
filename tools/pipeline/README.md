# @hyperfrontend/pipeline

This repository's pipeline and the tools around it: the plan and run of continuous integration, deploys to Railway, the binary budget, the dependency audit, size reports, the compatibility document, the generated Nx-compatible declarations, artifact drift and the lint report. The command line and the graph they run on are [`@hyperfrontend/workspace`](../../libs/workspace/README.md); how the pipeline plans, runs and gates a workflow run is in [ARCHITECTURE.md](./ARCHITECTURE.md).

## Executors

### lint-report

Runs every project's `lint` target with `--fix` and writes a compact report for an LLM to act on.

```bash
npx hf run hyperfrontend:lint:all
```

**Output:** `lint-output.txt` at workspace root (gitignored).

A project whose lint fails without reporting a single lint error is rerun on its own; one that still fails that way is reported as a crash of the lint run, not a clean result.

#### Options

| Option        | Type    | Default           | Description                                   |
| ------------- | ------- | ----------------- | --------------------------------------------- |
| `outputPath`  | string  | `lint-output.txt` | Output file path relative to workspace root   |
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

One table at the top of the script carries the documented exceptions: entries that need a Node flag on some releases, passed the way the shipping code passes it. An entry that needs a flag is listed both there and in its package README. The probe checks that an entry loads, not that every export works: an API the floor lacks that is only read at call time still needs its own note in the package README.

A package whose own `engines.node` floor is above the running release is listed as skipped rather than probed. It never claimed to load there, so it is checked whenever the probe runs on a release it does cover.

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

`--upstream` adds the two rules that need what Node.js publishes. The policy file must hold the days Node's schedule holds, and every line the schedule lists as Long Term Support on the day of the check, so a day Node.js moves is noticed. And the pinned release may lack a security release of its line for fourteen days: a warning until then, an error after. `--today` rehearses the check on another day. Exit code 0 means nothing is an error, 1 that something is, and 2 that the check could not be made: an unreadable policy file, or Node.js not answering.

On a CI host every finding is also raised as an annotation, so a warning shows on the run's page before it becomes an error.

## Railway deploy

`scripts/railway-deploy.mjs` deploys one commit to one Railway service and waits for the deployment to end. The pipeline runs it as the `deploy` task of a demo on `main`, after the demo's own tasks have passed, so each demo goes live on its own evidence rather than after every check suite of the commit. The services, and every other project whose `metadata.deploy` names a Railway service, deploy the same way.

A deploy is a demo's release: it is planned only when the push can alter what the demo's build emits, which the plan reads from the selection of builds with the `engine` and `executorShared` inputs left out, as the version flow does for a library. A build selected only because the engine that runs it changed deploys nothing, and neither does a run of everything, which has no change to ship; the redeploy workflow rebuilds a demo by hand.

It runs the Railway CLI, fetched by npx at a pinned release, as `redeploy --service <service> --commit <sha>`: Railway builds that exact commit from the service's connected repository once, without pinning it, so a later push to `main` while the run is still going never slips into the build. The CLI's own push trigger is quiet in `.railway/railway.ts` (every service watches a path no commit touches, and Wait for CI is off), so the pipeline is the only thing that deploys. Plain JavaScript with no dependencies, like the probe.

```bash
HF_DEPLOY_SERVICE=clock RAILWAY_TOKEN=<project token> node tools/pipeline/scripts/railway-deploy.mjs
HF_DEPLOY_SERVICE=clock HF_DEPLOY_COMMIT=<sha> HF_DEPLOY_TIMEOUT=45 node tools/pipeline/scripts/railway-deploy.mjs
```

`HF_DEPLOY_SERVICE` is the service as the demo's `metadata.deploy.service` names it; `RAILWAY_TOKEN` is a project token of the production environment (the `RAILWAY_TOKEN` repository secret on CI); the commit defaults to `GITHUB_SHA`, then the checked-out head; the wait defaults to 30 minutes, for both attempts together.

The script reads the deployment's status every 15 seconds and exits non-zero when it ends as anything but `SUCCESS`, so the task's outcome means the demo is serving the commit. When the deployment ends `FAILED` the script first prints the last 40 lines of its build log (`railway logs <deployment> --service <service> --build --lines 40`), because Railway keeps that log for days only; when the log cannot be read it says so, and the failure it reports is the same either way. A deployment that ends `FAILED` is then started once more, a minute later: Railway's builders fail now and then for reasons of their own, such as a cached image layer they can no longer fetch, and a cause in the commit fails the second build the same way at the cost of one build. Any other end, or a second `FAILED`, fails the task.

The `railway-redeploy` workflow (`.github/workflows/railway-redeploy.yml`) runs the same script by hand, for any set of services or all of them, when a demo has to be rebuilt without a change to its service; a variable added in the dashboard to force a rebuild is drift the provision refuses on the next push to `main`.

A Website deploys the other way. A project whose `metadata.deploy.kind` is `website` states a `publishDir`, the directory its build writes, and its deploy task carries that as `HF_DEPLOY_PUBLISH_DIR`. The script then runs `railway up --detach --no-gitignore --service <service>` inside the directory in place of the redeploy, so the files the run built are the files that go live and Railway builds nothing. The wait, the build log of a failed deployment and the one retry are the same. A directory without an `index.html` fails the task before anything is sent. The `railway-redeploy` workflow leaves such a service out, since Railway has no commit of it to build.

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

`src/size/` measures a package the way a consumer meets it and writes a size report in the format `@hyperfrontend/badges/size-report` defines:

- every file of the tarball with its raw, gzip and brotli sizes, its role and format;
- every file a consumer loads, minified alone with terser;
- each `exports` entry bundled by rollup with every export kept, and each export alone, with the files each retains, the bytes rollup rendered of each file after tree-shaking and before minification, and the specifiers each leaves external (Node.js built-ins, peer dependencies and the package's own dependencies);
- the headline the size badge shows: the largest entry's bundle minified with the smallest other entry whose bundle holds code or, without an ESM entry, the packed size. A consumer pays for the entries it imports, so the root alone would head a package whose root is a facade or holds types only with a figure no import of it costs.

```bash
node --import ./libs/workspace/src/hooks/index.ts tools/pipeline/bin/size.ts lib-nexus
node --import ./libs/workspace/src/hooks/index.ts tools/pipeline/bin/size.ts lib-nexus --local
```

The first measures the tarball npm holds for the version the library's manifest names, or for the version `--version=<version>` names, after checking it against npm's integrity, and with `--after-publish` waits up to five minutes for npm to know the version. `--local` measures the library's build under `dist/`, packed as `npm pack` packs it. Either writes `dist/size/<projectRoot>/report.json` and ends with one line the pipeline reads: `size-report <sha256 of the file>`, `size-held` (statistics already holds a measurement of the version) or `size-failure <reason> <base64 detail>`, with `bound-exceeded`, `analyser-error` or `transient`. It exits zero after any of the three.

`pipeline size-backfill [--parallel <n>] [--dry-run] [--summary]` measures earlier releases, for the `size-backfill` input of `ci-main.yml`. Of each publishable library it takes the ten newest releases npm lists, prereleases left out, that statistics holds no verified report or failure of the analyser's format for (`src/size/backfill.ts`). It runs the command above with `--version` for each, under the `size` limit, `--parallel` libraries at a time (two by default) and the versions of one library one after another, since they share a report file. Each is settled as a main run's `size` task is: [Size measurement in a run](./ARCHITECTURE.md#size-measurement-in-a-run) describes how the `size` target runs in the pipeline and what is uploaded. `--dry-run` only lists the versions, and when npm or statistics does not answer, nothing is chosen and the command fails.

## Pipeline

`src/pipeline/` plans and runs the continuous integration: what the pull-request and main workflows execute and what the pre-push hook executes locally. `bin/pipeline.ts` runs on the workspace Node.js with the alias hook, like the lint CLI; `npx hf run tool-pipeline:pipeline <command>` makes the same call. How a plan is made, how a leg runs, the publish gate, the inheritance of earlier outcomes and the run state are in [ARCHITECTURE.md](./ARCHITECTURE.md).

```bash
node --import ./libs/workspace/src/hooks/index.ts tools/pipeline/bin/pipeline.ts plan --base origin/main --summary
node --import ./libs/workspace/src/hooks/index.ts tools/pipeline/bin/pipeline.ts run --environment linux
node --import ./libs/workspace/src/hooks/index.ts tools/pipeline/bin/pipeline.ts run --local
node --import ./libs/workspace/src/hooks/index.ts tools/pipeline/bin/pipeline.ts affected --target version --projects
node --import ./libs/workspace/src/hooks/index.ts tools/pipeline/bin/pipeline.ts rehearse --main --all --fail windows:lib-forge:test
node --import ./libs/workspace/src/hooks/index.ts tools/pipeline/bin/pipeline.ts trust --dry-run
```

| Command                                       | What it does                                                                                                    | Run by                                     |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `plan`                                        | Selects the tasks a change reaches and writes `.hf/pipeline/plan.json`                                          | the `plan` job                             |
| `run`                                         | Runs one environment's share of the plan; `--local` is the pre-push hook's run                                  | each environment job, the pre-push hook    |
| `finalize`                                    | Ends a run that did not end and completes its check runs                                                        | each environment job, always               |
| `open`, `close`                               | Open and end the attempt in the run-state service                                                               | the `plan` and `status` jobs               |
| `graph-state`                                 | Hands the graph's digest on; with `--expect`, fails a job whose graph differs                                   | the `plan` and environment jobs            |
| `portable`                                    | Fails when two environments built an output that must be the same bytes everywhere to different bytes           | the `status` job                           |
| `gate`                                        | Reads what the publish gate reads and fails when those reads are not sound                                      | the `status` job                           |
| `verdict`                                     | Passes the run when each required job succeeded or had no work                                                  | the `status` job                           |
| `budget`, `cla`, `version-check`              | The binary budget, the Contributor License Agreement and the version check of a pull request                    | the pull request's jobs                    |
| `tag`, `release`, `dispatch-native`, `attach` | Tags, release pages and native builds after a main run's publishes                                              | the main run's jobs, the native builds     |
| `size-backfill`                               | Measures earlier releases ([Size analysis](#size-analysis))                                                     | the `size-backfill` input of `ci-main.yml` |
| `affected`                                    | Prints what the affected selection picks for one target                                                         | a person                                   |
| `summary`                                     | Prints the summary of a results file                                                                            | a person                                   |
| `rehearse`, `compare`                         | Replay a plan or a past run through the scheduler and the gate without running tasks; set two runs side by side | a person                                   |
| `trust`                                       | Gives a new package its npm name and trusted publisher                                                          | a person                                   |

### Checking a pipeline change

`rehearse` runs every leg of a plan (one environment's job) through the scheduler and the publish gate a run uses, in a moment and on any machine, with each task's outcome said by the command line in place of a process (`src/pipeline/rehearse.ts`): every task succeeds unless `--fail <leg>:<task id>` fails it, `--stop <leg>:<task id>` stops its leg as it starts, or `--lose <leg>` makes a leg's job leave no results, each as often as needed.

It prints each leg with the tasks that did not succeed, what became of each publish and by what it was held, and every line the gate said. The plan is the working tree's (`--main --all` for everything with the publishes), a plan file (`--plan`), or the one a run left (`--from <dir>`), whose recorded results are then replayed: the sibling legs' as they are, the publishing leg's up to its publishes, which are decided again. `<dir>` is the pipeline directory of a run on this machine or the artifacts of a workflow run as `gh run download <run> --dir <dir>` unpacks them, so `rehearse --from <dir>` answers what a past run should have published.

`compare --left <dir> --right <dir>` sets two such runs side by side: whether they stood on the same tree, what each planned, how much each ran and how much it kept from an earlier run, the tasks only one planned, and the tasks that ended differently, failures first; it is how a pull request's run is held against the run of its merge.

`gate [--plan <file>]`, a step of the `status` job of both workflows, asks the host for what the gate reads once the legs have ended, the same way the gate asks (`src/pipeline/gate-probe.ts`): how each leg's job ended and the results it uploaded, judged chain by chain. It prints a row per leg and the chains a publish would be held for, and fails when the reads are not sound: the host names no end of a leg's job, or a leg that succeeded left results that cannot be read or that leave one of its chains unproven. Only a run on main publishes, so this is where a change to the gate, or to what the host answers, fails a pull request's run before the merge.

### Affected selection

`affected --target <t>` prints the tasks (or `--projects`, the projects; `--json`, the whole affected set; `--explain`, why each is in) that the workspace's affected selection (`selectAffected` from `@hyperfrontend/workspace/graph`) picks for one target, and nothing else on standard output: the graph-state line goes to standard error. `version-check` reads the same selection.

### First publish of a package: `trust`

`trust` is the one command here that a person runs for npm. The main run publishes each package as its trusted publisher: a setting at npm that accepts a publish from `ci-main.yml` of this repository, proven by a token the CI host signs for the run.

npm lets only a person who passes two-factor authentication attach a publisher, attaches one only to a name that exists, and lets no trusted publish create a name. So `plan --new-names`, which both workflows pass, asks npm about the name of every library that releases (publishable, at a version other than `0.0.0`) and warns of each one the registry answers 404 for, as an annotation and in the plan's summary, with the command; a registry that cannot be asked counts as having seen every name.

From a terminal logged in to npm (`npm login`), `trust` gives each of those libraries its name and its publisher: it stages a stub at `0.0.0` from a scratch directory (`npm stage publish`, which creates the name and puts out nothing anyone can install), attaches the publisher (`npm trust github <name> --repo <owner/name> --file ci-main.yml --allow-publish`, the repository and the workflow as `src/host/layout.ts` names them), then rejects the staged stub. `--dry-run` shows the npm commands and runs none. `trust <project> [<project> ...]` also makes the publisher of each named project again, revoking the one it has first, since npm keeps one per package: that is for a publish npm refuses though the name exists, because the publisher expired or names another repository or workflow.

npm expires a publisher that has not published within two days of being made, so the command belongs to the day of the merge. A publish that failed for the lack of a name or a publisher goes out with the next main run, which plans a chain for every version the registry lacks. Afterwards `npm trust list <name>` shows the publisher, and the registry names `GitHub Actions` as the publisher of the version the main run puts out (`npm view <name>@<version> _npmUser`). The steps are `src/release/trust.ts`; `bin/trust.ts` runs npm on the terminal, the only place it asks for two-factor authentication.

## Artifact drift

`scripts/artifact-drift.ts` reports whether the packages the workspace would publish now differ from what the registry holds at the same version: it rebuilds the named projects (or every project with a `publish` target), packs each `dist` with `npm pack --dry-run --json`, hashes the listed files, retrieves the published tarball with `npm pack <name>@<version> --ignore-scripts`, reads it with the tar reader in `src/artifact-drift/` (no system `tar`), and prints the files added, removed and changed with a content hash of each side. It reports and exits zero; nothing acts on it.

```bash
node --import ./libs/workspace/src/hooks/index.ts \
  tools/pipeline/scripts/artifact-drift.ts --projects lib-logging,lib-nexus
node --import ./libs/workspace/src/hooks/index.ts \
  tools/pipeline/scripts/artifact-drift.ts --skip-build
```

## Upstream type extraction

`src/types-extract/` generates the `@nx/devkit`-compatible declarations the workspace compiles against instead of the devkit's own types: `libs/integrations/nx/src/compat/`. It reads Nx's TypeScript sources from GitHub at the tag `types-extract.config.ts` names, pinned to a commit in `types-extract.lock.json`, and parses them without installing or executing anything. What it cannot carry is rewritten and listed in the generated `REPORT.md`; the generated `NOTICE.md` lists the upstream files read and reproduces the upstream license. [Upstream type extraction](./ARCHITECTURE.md#upstream-type-extraction) describes the walk and every kind of rewrite.

```bash
npx hf run tool-pipeline:types-extract
npx hf run tool-pipeline:types-extract-check
node --import ./libs/workspace/src/hooks/index.ts tools/pipeline/bin/types-extract.ts --update
```

The first command regenerates the files and the lock, writing only what changed. The check regenerates in memory and fails on any byte that differs from the disk, or when the lock does not pin every source as configured; run it twice to see that the output is deterministic. `--update` re-resolves every ref, which is how a branch ref is moved; a tag never moves, so changing the Nx version is editing `ref` in the configuration and running the first command. `GITHUB_TOKEN`, when set, authenticates the API call that resolves the ref.
