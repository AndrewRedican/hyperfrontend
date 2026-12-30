# GitHub Actions Workflows

This directory contains the CI/CD workflows for the hyperfrontend monorepo.

## Active Workflows

### CI - Pull Request ([ci-pr.yml](./ci-pr.yml))

**Trigger**: Pull requests to `main` branch
**Purpose**: Run exactly the tasks the change reaches, planned by the owned workspace graph

**How it works**:

1. The `plan` job builds the graph state cold, checks the formatting of every file, and runs `pipeline plan`: the owned selection of `typecheck`, `lint`, `test`, `build` and `e2e` from the merge base, folded into **chains** (one project on one environment, its tasks and the prerequisites between them), ranked heaviest first. The plan and the graph are uploaded as `pipeline-plan`, summarised on the run page with a reason per task and per skip, published as the `pipeline plan` check run on the head commit, and set the `environments` matrix.
2. `version-check` checks, without changing anything, the version of every library owning a changed file (every library when a global configuration file changes, unless the selection judges the change to reach fewer), and gates the environments; `npx hf push` is what bumps versions, and the pre-push hook refuses a push that lacks a due bump.
3. One `linux` job and, when any library or tool is selected, one `windows` and one `macos` job download the plan and run `pipeline run`: a scheduler starts every task whose prerequisites succeeded, as many at once as the runner has processors (library builds, at most two of them, before any other task), skips the dependents of a failure and keeps everything independent running. Each task of a project runs alone through `libs/workspace/bin/hf.mjs run <project>:<target>`, in its own process group so a cancel ends everything it started (the floor probe and the linter consumer smoke run their scripts on the Node.js release they are meant for); its output is replayed as one folded block when it ends. A task has a time limit by its target (`test` 20 minutes, `e2e` 45, `build` 75, `size` 30, any other 10): one that has not ended by then is stopped and ends as a failure whose detail starts `time-limit`, with the log it wrote so far. Linux chains carry build, e2e, probe and smoke; Windows and macOS chains each carry typecheck, lint, test, build and e2e of the libraries and tools, plus the smokes, and compare the graph-state digest with Linux.
4. Every chain is a check run on the pull request (`lib-features (linux)`), and each environment's summary carries a task table and a Mermaid timeline; `pipeline-results-<os>` holds the results and the per-task logs.
5. `status` aggregates `binary-budget`, `cla`, `plan`, `version-check` and the environments, and passes when the plan finds nothing to run. Before that it runs `pipeline gate`: nothing publishes on a pull request, so this step reads what the publish gate of a main run reads (how each environment's job ended and the results it uploaded, through the API) and fails when those reads are not sound, which is where a change to the gate fails before the merge. Its first step is `pipeline portable`: an output a task recorded as the same bytes on every platform, such as the shell the features e2e builds, is compared across the environments' results, two environments that built it to other bytes fail the job, and the attempt is ended with the comparison as its `portable` phase.
6. The run's state goes to the run-state service as on main (below): `plan` opens the attempt (`pipeline open`), which names the pull request by its number and its title, and writes the plan, each environment writes its tasks as they start and end, and `status`, which always runs, ends the attempt (`pipeline close`). Before the end it reads what others report on the head commit, which is no job of this run: the runs of the other workflows, the check runs of other apps and the commit statuses. They go to the service as one phase, `other-checks`: a failure when any of them failed, nothing while one still runs. While a workflow run or a check run on the commit still runs, `status` reads again every 20 seconds for up to 10 minutes; a pending status is not waited for. The pipeline's own check runs are not among them: nothing reads those back.

**Inherited outcomes**:

A later push to a pull request does not prove again what an earlier run of the same pull request proved. Before it plans, the `plan` job asks the run-state service for the five newest earlier runs of the pull request and takes, for each environment, the results of the newest one that names the tree it stood on (`pipeline plan --inherit`). The plan stays the plan of the whole pull request. A task keeps the earlier `success` when the selection, asked what changed between the tree that run stood on and the tree of this one, leaves the task out. It is marked ↩️ in the plan summary, ends at once as `inherited` without running, and names the run it comes from in the task tables and in its chain's check run. A chain inherited whole still gets its check run, created already completed.

An inherited task restores nothing: it leaves no log, no `dist/` and no coverage, so `coverage-reports-pr` and `dist-pr` hold only what ran. Whatever a running task needs on disk runs again with it.

Nothing is inherited in the cases below, and a line of the `plan` job (or of the environment's job, for the last one) says which applies:

- The pull request comes from a fork.
- The pull request carries the label `pipeline-run-all`. The label is read from the event that started the run, so it counts from the next push, for every push while it stays.
- The run was started with "Re-run all jobs", which is a second or later attempt. "Re-run failed jobs" does not plan again and keeps the marks of the first attempt.
- The run-state service does not answer one of the reads, or the search takes five minutes. Nothing else is asked: no environment inherits, and the plan runs everything the pull request reaches.
- No earlier run left results for the environment, or the tree they stand on can neither be found in the clone, fetched, nor rebuilt from the recorded head and base.
- The change since the earlier run touches a file that decides what a task runs or what a recorded success means: `tools/pipeline/bin/pipeline.ts`, `tools/pipeline/src/pipeline/`, `tools/pipeline/scripts/probe-node-floor.mjs`, `libs/workspace/bin/hf.mjs` or `libs/workspace/src/bin/` (specs and test utilities aside).
- The change since the earlier run touches a file that decides how an environment is checked out, installed and started: this workflow, anything under `.github/actions/`, `.npmrc`, `.nvmrc` or `.gitattributes`. No task reads these as an input, so the selection cannot say what such a change reaches.
- The environment's job runs another Node.js release than its inherited tasks ran on. That job then runs its whole share of the plan.

A success whose task ended more than seven days ago, counted from the run it really ran in however many pushes passed it along, is no proof either: that task runs, with no line of its own.

The main run after the merge never inherits. It plans from the last planned main commit and proves the merged tree before anything publishes.

**Contributor License Agreement**:

The `cla` job runs `pipeline cla` with a token that only reads (`contents: read`, `pull-requests: read`). It asks GitHub who opened the pull request and which commits its head adds to the base branch, and holds the account that opened it and the account of each commit's author to the [Contributor License Agreement](../../CLA.md). An application's account is not asked, since an application cannot agree to anything, and neither is the account that owns the repository, with whom the agreement is made. A commit whose author GitHub links to no account fails the job, named by its short id and its author's name: the author adds the commit's email address to their account, or commits again with an address the account holds.

An account has signed when [`.github/cla-signatures.json`](../cla-signatures.json) on the base branch lists its numeric `id`. The job reads the file from `origin/<base>` and never from the pull request's own tree, so a pull request cannot sign for itself. A base branch without the file is a register nobody has signed, and a file of any other shape fails the job with what is wrong with it. A pull request, a register or a comment that cannot be read fails the job too.

A contributor signs by commenting `I have read the CLA Document and I hereby sign the CLA`, and nothing else, on the pull request from their own account. While an account that is asked is missing from the register, the job fails and reads the pull request's comments: its log tells each account that has not commented how to sign, and prints, for each account that has, the entry that records its earliest such comment:

```json
{
  "signatures": [
    {
      "account": "octocat",
      "id": 583231,
      "signedAt": "2026-04-08T10:54:15Z",
      "comment": "https://github.com/AndrewRedican/hyperfrontend/pull/7#issuecomment-4205723908"
    }
  ]
}
```

To record a signature, the maintainer re-runs the failed `cla` job once the contributor has commented, adds the entry its log prints to `signatures`, and lands the file on `main` through an ordinary commit. The job matches `id` alone; `account` is there for a reader, so an account that is renamed stays signed. A comment or a commit to `main` starts no run: re-running the job fetches the base branch and reads the register afresh, and so does the next push to the pull request.

**Features**:

- A new push cancels the run in progress, its environments included: their condition is `!cancelled()`, so a waiting one is skipped and a running one is stopped. `status` keeps `always()` and still ends the attempt in the run-state service
- Each environment's job ends at 150 minutes; a task ends at its own limit before that, so a task that never ends costs its chain and not the job
- Read-only permissions by default; `plan` adds `checks: write` for the plan check run, the environments add `checks: write` for the chain check runs, `status` adds `actions: read` to list the run's jobs, read the results the environments uploaded and list the other workflows' runs on the commit, with `checks: read` and `statuses: read` for the check runs and the statuses others set on it, and all three add `id-token: write` for the workload token the run-state service takes
- The `run` step gets `GITHUB_TOKEN`, which the chain check runs and, on main, the wait for the Windows and macOS jobs and the read of the results they uploaded use; GitHub sets no token in the environment by itself
- An `always()` step runs `pipeline finalize` after the run: a job killed by its time limit or a cancel still leaves `results-<os>.json` (rewritten as each task starts and ends), and the step ends the tasks that were running as cancelled, sends the leg's end and leaves no check run in progress. Check runs are best-effort: one the API will not complete is a notice, never a failed job
- Uploads build artifacts and coverage for reuse

**Jobs**:

- `plan`: Opens the attempt in the run-state service, then graph state, format check, the earlier runs' results, the plan and the matrix
- `binary-budget`: The binary budget of the pull request, whether or not any task runs
- `cla`: The Contributor License Agreement signatures of the pull request's accounts, whether or not any task runs
- `version-check`: Validates version bumps were applied locally
- `linux`, `windows`, `macos`: Run the plan
- `status`: Ends the attempt in the run-state service after every other job, with what the commit's other checks ended as, then aggregates results and provides final status

### CI - Main Branch ([ci-main.yml](./ci-main.yml))

**Trigger**: Pushes to `main` branch, and `workflow_dispatch` with `full` to run every task of every project, or with `size-backfill` to measure earlier releases instead of running the pipeline
**Purpose**: The same plan as a pull request, from the last commit of `main` a run planned, plus publishing

**How it works**:

1. `plan` selects from the newest first parent of the pushed head that a main run planned, as the run-state service answers it, to the pushed head, so a push whose run was cancelled while it waited is planned by the next (with no planned commit in reach, or under the `full` input, it plans everything), adds a `publish` task after every selected build of a publishable library, a `deploy` task after the build of a demo whose `metadata.deploy` names a Railway service when the push can alter what that build emits (the selection of builds read as a release reads it, without the inputs reserved for the engine; a run of everything ships no change and deploys nothing), a `provision` task on the workspace's chain whenever a deploy is planned or the push changed `.railway/railway.ts`, and adds a whole chain for any publishable library whose current version npm positively reports absent (registry drift), so a publish that failed on an earlier push is retried.
2. The environments run as on a pull request. Before the first publish, the Linux scheduler waits for the `windows` and `macos` jobs to end through the jobs API. A job that succeeded holds nothing back. One that did not is judged chain by chain from the `pipeline-results-<os>` it uploaded: a publish is skipped when its own project's chain there is not proven a success, and so is the publish of every library that depends on it, each naming the task at the root; every other publish runs, and the job fails. Results that cannot be read, or a job that has not ended within its 150-minute limit, skip every publish with a chain on that environment. The run summary lists what became of each publish and what held it. Publishes run in dependency order (the publish of a package a library bundles or pins as a peer first), each `hf run <lib>:publish`, whose executor skips a version already on npm and asks npm for provenance. The provision runs after the workspace's lint, which checks every service's `@hyperfrontend/features` pin against its demo's lock: `tools/pipeline/scripts/railway-provision.mjs` plans `.railway/railway.ts` against the production environment and, when the plan shows changes, applies that pinned plan; a destructive plan (a service or volume the file no longer declares) fails it, so applying one stays a decision made by hand. A deploy waits for the provision and for the other tasks of its own demo: `tools/pipeline/scripts/railway-deploy.mjs` sends the pushed commit to the demo's Railway service with the `RAILWAY_TOKEN` secret (a project token of the production environment) and waits for the deployment to end, so the demo is live minutes after its own build passes, whatever the rest of the run is doing. Railway's own push trigger is quiet (`.railway/railway.ts` watches a path no commit touches), so nothing deploys twice.
3. The coverage reports, the `dist` artifact and the results come from the Linux environment, whether or not every publish ran.
4. Tags, releases and native builds follow the publishes, not the run's overall result, since a deploy or any other task can fail beside a publish that went out. `push-tags` runs whenever the plan had work and the run was not cancelled; it reads `results-linux.json` and tags `<project>@<version>` at the pushed head for each project whose `publish` task succeeded, never moving a tag that exists, and passes the tags it created on. `github-release` then makes a release for each of the newest version tags that lacks one, and `dispatch-native-builds` starts the native binary workflow for a `lib-builder` tag this run created, which attaches each binary to the tag's release with `pipeline attach`. A version on npm therefore always gets its tag, release and binaries, and a version that is not on npm gets none.
5. `shells` and `artifact-host` release the demo shells the docs site installs. `shells` runs beside the environments with no permission to ask a token: `npx hf run-many -t pack-shells -p service-artifact-host` packs each demo's shell from the pushed commit and gathers the tarballs, which it uploads as the `demo-shells` artifact. `artifact-host` runs once every environment and `shells` have passed, so after the deploys inside the Linux one. It declares the GitHub environment `artifact-host` and may ask a workload token (`id-token: write`): the artifact host takes a publish only from a job of this workflow on `main` whose token carries that environment. It installs nothing and runs `apps/artifact-host/scripts/publish-shells.mjs` on the downloaded tarballs: a version `artifacts.hyperfrontend.dev` holds is left as it is, and a version it lacks is uploaded under a token of its own and read back. So a shell is released by raising the version in its demo's `feature.config.ts`, and a run that releases nothing asks no token. A failure of either job fails the run.
6. The run's state goes to the run-state service, which draws the build and coverage badges and holds what the docs-site's pipeline and dependency explorers show. `plan` opens the attempt (`pipeline open --main`) right after the installation and writes the plan, each environment its tasks as they start and end, and `status`, which needs every other job and always runs, ends the attempt (`pipeline close --main`): it sends each environment's results again, a phase for each job that ran, the `other-checks` phase from one read of what others report on the commit (the runs of the other workflows, the check runs of other apps and the commit statuses; no phase while one of them still runs and none failed), and the end, a failure when any job failed, a tolerated tag or release job included, or a planned environment was skipped. `plan`, the environments and `status` ask for a workload token (`id-token: write`) for the run-state service, and the Linux environment uploads each size report to statistics with one. The environments hold that permission for npm too: a `publish` task is the only task whose environment keeps the variables a token is asked for with, so npm can sign the provenance statement and authenticate a trusted publish.

**Size backfill**:

A size report exists only for the versions a main run measured, and only the newest of them hold a report of the analyser's current format. Dispatching with `size-backfill` (on `main` only: statistics takes a report only with a workload token of this workflow on `main`) runs none of the jobs above. Its one job, `size-backfill`, runs `pipeline size-backfill`: of each publishable library, the ten newest releases on npm (prereleases left out) that statistics holds no report or failure of in the current format, each measured by the `size` task with `--version` under that task's 30-minute limit, three libraries at a time and the versions of one library one after another, then uploaded or recorded as a failure as a main run's `size` task is. A `409` from statistics, a report it already holds, is a notice and never a failure.

The job's limit is 330 minutes. A backfill shares no concurrency group with the runs that publish, so it never holds a merge's run back. A job that ends early is resumed by dispatching again, which chooses only what statistics still lacks. `pipeline size-backfill --dry-run` lists the versions a dispatch would measure, from any clone.

**Features**:

- Does not cancel in-progress runs (safer for main branch)
- The `windows` and `macos` jobs end at 150 minutes and the `linux` job at 190, since its publishes wait for the other two; tasks have the same time limits as on a pull request, with `publish` at 15 minutes (its wait for the other environments not counted) and `deploy` at 40
- Longer retention for the plan, the results and coverage (30 days)
- Automated npm publishing, GitHub releases and native binary dispatch

**Jobs**:

- `plan`: Graph state, format check, the plan with publishes and registry drift
- `linux`, `windows`, `macos`: Run the plan; the Linux one publishes
- `status`: Ends the attempt in the run-state service after every other job, with what the commit's other checks ended as (`actions: read`, `checks: read`, `statuses: read`, `id-token: write`), first compares what the environments built that must be the same bytes on every platform (`pipeline portable`, reported as the `portable` phase), reads what the publish gate reads as on a pull request (`pipeline gate`), then aggregates results and provides final status
- `push-tags`: Tags the version of each project whose publish succeeded in this run and pushes the new tags
- `create-github-release`: Creates GitHub releases with changelog for the newest version tags of each project, three unless the `RELEASE_LOOKBACK` repository variable says otherwise
- `dispatch-native-builds`: Dispatches the native binary workflows for the tags `push-tags` created
- `shells`: Packs the shell of each demo the artifact host holds a name for and uploads the tarballs as the `demo-shells` artifact
- `artifact-host`: Publishes each packed shell whose version the artifact host does not hold, in the GitHub environment `artifact-host` (`id-token: write`)
- `size-backfill`: Measures and uploads the releases that lack a size report of the current format, on a dispatch with `size-backfill` alone (`id-token: write`)

### Full Run ([full-run.yml](./full-run.yml))

**Trigger**:

- Weekly schedule (Monday 05:30 UTC)
- Manual dispatch

**Purpose**: Run every task of every project once a week: the net under the narrower pull-request and main plans

**How it works**:

1. Dispatches `ci-main.yml` on `main` with `full: true`, so its plan runs everything instead of what the last push reached

**Features**:

- Read-only repository permissions; `actions: write` for the dispatch alone

**Jobs**:

- `full-run`: Dispatches the weekly full run of `ci-main.yml`

### Railway Redeploy ([railway-redeploy.yml](./railway-redeploy.yml))

**Trigger**: Manual dispatch, with the services (any of the eleven demo services or of `statistics`, `run-state`, `artifact-host`, `shield` and `logs`, separated by commas or spaces, or `all`) and an optional commit

**Purpose**: Rebuild a demo or a service on Railway by hand without changing any setting of its service, the way a main run deploys it

**How it works**:

1. `services` checks every chosen name against the services `.railway/railway.ts` declares, failing before anything deploys when one is unknown, and turns the set (every service for `all`) into a matrix
2. One `redeploy` job per service runs `tools/pipeline/scripts/railway-deploy.mjs` with the `RAILWAY_TOKEN` secret: the Railway CLI's `redeploy --commit` builds the commit from the service's connected repository and the job waits for the deployment to end, so a green job means the demo is serving that commit
3. The commit is the head of the branch the run was dispatched on unless one is given; it has to exist on GitHub, since Railway fetches it from there

**Features**:

- No install: the deploy script has no dependencies and fetches the CLI itself at the release the pipeline pins
- Read-only repository permissions; nothing is written, tagged or published
- One job per service, so each deployment has its own log and its own outcome
- Never add a variable to a service in the Railway dashboard to force a rebuild: `provision` on the next main run refuses any variable `.railway/railway.ts` does not declare, and every demo deploy behind it is skipped

**Jobs**:

- `services`: Checks the chosen names and builds the matrix
- `redeploy`: Deploys the commit to one service and waits for the deployment

### Security Scanning ([security-scan.yml](./security-scan.yml))

**Trigger**:

- Push to `main`
- Pull requests to `main`
- Weekly schedule (Mondays at 00:00 UTC)
- Manual dispatch

**Features**:

- CodeQL static analysis for JavaScript
- npm dependency vulnerability scanning
- Fails on high or critical vulnerabilities
- Node.js support: every floor a package declares, and the release `.nvmrc` pins, must sit on a Long Term Support line Node.js still maintains, per [`NODE_SUPPORT.md`](../../NODE_SUPPORT.md). A line within thirty days of its end of life raises a warning annotation, and from the day it ends the job fails. The weekly run is what notices that day, a day Node.js moved in its schedule, and a security release the pin has lacked for fourteen days, on weeks no commit lands

**Jobs**:

- `codeql-analysis`: Static code analysis
- `dependency-audit`: Checks for vulnerable dependencies, then for Node.js support (`tools/pipeline/bin/node-support.ts --upstream`)

## Custom Actions

All custom actions are located in [`.github/actions/`](../actions/):

### setup-monorepo

Sets up the Node.js environment, caches the npm download directory and installs packages. No task output is cached anywhere: the owner decided on 2026-10-26 that the plan runs what a change genuinely reaches and nothing is restored from an earlier run, on CI or locally.

**Outputs**:

- `cache-hit`: Whether npm cache was hit

**Features**:

- npm dependency caching (`~/.npm`), keyed by the `package-lock.json` hash

**Note**: Node.js version comes from `.nvmrc`, the one pin every environment reads.

The selection and execution of work are not actions: `tools/pipeline/bin/pipeline.ts` plans and runs, and checks the versions (`pipeline version-check`, which changes nothing and keeps one comment on the pull request), and the workflow files hold only what GitHub itself must read. See [`tools/pipeline/README.md`](../../tools/pipeline/README.md).

## Security Features

### Pinned Action Versions

Every third-party action is pinned to a commit SHA, and each of those releases runs on the `node24` runtime:

- `actions/checkout@de0fac2e4500dabe0009e67214ff5f5447ce83dd` (v6.0.2)
- `actions/setup-node@6044e13b5dc448c55e2357c09f80417699197238` (v6.2.0)
- `actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9` (v7.0.2)
- `actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333` (v8.0.2)
- `actions/cache@cdf6c1fa76f9f475f3d7449005a359c84ca0f306` (v5.0.3)
- `actions/github-script@3a2844b7e9c422d3c10d287c895573f7108da1b3` (v9.0.0)
- `github/codeql-action@819595899d1cfe1cc8699600736abce75d59edb3` (v4.39.6), for both `init` and `analyze`

### Permissions

All workflows use minimal permissions:

- Default: `contents: read` (read-only)
- Security scanning: Additional `security-events: write` permission

## Local Testing

Use [act](https://github.com/nektos/act) to test workflows locally. See [test-events/README.md](../test-events/README.md) for detailed instructions.

Quick examples:

```bash
# Test PR workflow
act pull_request -W .github/workflows/ci-pr.yml

# Test main branch workflow
act push -W .github/workflows/ci-main.yml

# Test specific job (the plan job checks formatting and plans the change)
act pull_request -j plan -W .github/workflows/ci-pr.yml
```

## Performance Metrics

**Target Performance**:

- PR workflows: < 10 minutes
- Main branch workflows: < 15 minutes

**Optimizations**:

- The owned plan runs only the tasks a change reaches, with a reason per task and per skip
- The scheduler runs independent tasks concurrently inside each environment and skips the dependents of a failure
- npm dependency caching; no task output is cached

## Troubleshooting

### Workflow Not Triggering

- Check branch protection rules require the correct status check name
- Verify workflow trigger conditions match your branch/event
- Check workflow file syntax with `act --list`

### npm Cache Not Working

- Clear the cache: Go to Actions → Caches → Delete cache
- Verify `package-lock.json` hasn't changed unexpectedly

### Plan Issues

- Ensure `fetch-depth: 0` is set in checkout step
- Read the `plan` job summary: every task lists the reason it runs, every skipped task the rule that made the skip safe
- `npx hf graph affected --target <t> --explain` and `npx hf graph explain <project:target>` answer locally why a task is in or out

### A Publish npm Refuses

- The `plan` job warns of a library about to release under a name npm has never seen, on the pull request and on the main run. Only a person can create a name and attach its trusted publisher: run `node --import ./libs/workspace/src/hooks/index.ts tools/pipeline/bin/pipeline.ts trust` from a terminal logged in to npm, on the day of the merge
- A publish refused though the name exists has a publisher that expired or names another repository or workflow: the same command with the project's name makes it again
- The next main run publishes what was held; [the pipeline's README](../../tools/pipeline/README.md#first-publish-of-a-package-trust) describes the command

### Failed Jobs

- Review job logs in GitHub Actions UI
- Test locally with `act` to reproduce
- Check for missing dependencies or configuration

## Migration Notes

### From ci.yml to ci-pr.yml + ci-main.yml

The original `ci.yml` workflow has been split into two workflows:

- **ci-pr.yml**: Optimized for fast PR validation using affected projects
- **ci-main.yml**: Comprehensive validation of all projects on main branch

**Key Changes**:

- PR checks now run only on affected projects (faster)
- Main branch checks run on all projects (more thorough)
- Custom actions replace inline steps (reusable)
- Security hardening with pinned action versions
- Better cache management and parallel execution

## Repository Configuration

### Required Branch Protection Rules

The following branch protection rules should be configured for the `main` branch:

**Settings → Branches → Branch protection rules → Add rule**

| Setting                                      | Value          |
| -------------------------------------------- | -------------- |
| Branch name pattern                          | `main`         |
| Require a pull request before merging        | ✅ Enabled     |
| Require status checks to pass before merging | ✅ Enabled     |
| Required status checks                       | See list below |
| Require branches to be up to date            | ✅ Enabled     |

**Required Status Checks**:

1. **From `ci-pr.yml`**:
   - `status` (ci-status job)

2. **From `security-scan.yml`**:
   - `code analysis` (CodeQL analysis)
   - `dependency audit` (npm vulnerability scan and Node.js support)

**Why CodeQL as a required check?**

The `security-scan.yml` workflow runs CodeQL analysis in parallel with the PR workflow. GitHub Actions does not support cross-workflow dependencies, so we enforce CodeQL completion via branch protection rules instead of workflow conditions.

**Important Notes**:

- The `version-check` job runs after the plan and gates the environments (validation only, no commits)
- Version bumps are applied locally by `npx hf push`, before the push; the pre-push hook only checks them
- CI validates that expected versions match committed versions
- Uses GITHUB_TOKEN with read-only contents permission

## Maintenance

### Weekly Tasks

- Check workflow performance metrics

### Monthly Tasks

- Review workflow execution times
- Audit action version updates
- Check for unused or deprecated workflows

### Quarterly Tasks

- Review security scan results
- Update documentation
- Optimize slow workflows

## Future Enhancements

Planned but not yet implemented:

- Demo app deployments
