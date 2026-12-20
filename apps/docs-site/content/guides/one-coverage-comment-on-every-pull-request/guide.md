# One coverage comment on every pull request, on any host

You will build a CI step that tests only the projects a pull request reaches, merges their coverage into one table, fails the job under a threshold, and keeps the table as the pull request's one comment: edited in place on every push, never posted twice. The same script runs on GitHub Actions, GitLab CI and Forgejo Actions, Codeberg included, so no coverage bot is needed.

Three packages do the work: [`@hyperfrontend/workspace`](/docs/libraries/workspace) runs the tests a change reaches, [`@hyperfrontend/testing`](/docs/libraries/testing) measures and merges the coverage, and [`@hyperfrontend/forge`](/docs/libraries/forge) reads the CI host and keeps the comment.

## Create a workspace whose tests write coverage

```bash
mkdir acme && cd acme
git init -b main
npm init -y
npm pkg set name=@acme/monorepo
npm install --save-dev @hyperfrontend/workspace @hyperfrontend/testing \
  @hyperfrontend/forge @hyperfrontend/linter prettier @types/node
npx hf generate workspace
npx hf generate library format
npx hf generate library report
```

[`hf generate`](/docs/libraries/workspace/cli#commands) gives each library a `test` target and a `test.config.ts`. `format` formats byte counts. Create `libs/format/src/format-bytes.ts`:

```ts
/** Formats a byte count for people to read. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}
```

its spec, `libs/format/src/format-bytes.spec.ts`:

```ts
import { describe, expect, it } from '@hyperfrontend/testing'
import { formatBytes } from './format-bytes'

describe('formatBytes', () => {
  it('shows a small count in bytes', () => {
    expect(formatBytes(512)).toBe('512 B')
  })

  it('shows a larger count in kilobytes', () => {
    expect(formatBytes(1536)).toBe('1.5 KB')
  })
})
```

and add this line to the end of `libs/format/src/index.ts`:

```ts
export { formatBytes } from './format-bytes'
```

`report` writes one line of a size report. Create `libs/report/src/report-line.ts`:

```ts
import { formatBytes } from '@acme/format'

/** One line of a size report. */
export function reportLine(file: string, bytes: number): string {
  return `${file}: ${formatBytes(bytes)}`
}
```

its spec, `libs/report/src/report-line.spec.ts`:

```ts
import { describe, expect, it } from '@hyperfrontend/testing'
import { reportLine } from './report-line'

describe('reportLine', () => {
  it('names the file and its size', () => {
    expect(reportLine('app.js', 2048)).toBe('app.js: 2.0 KB')
  })
})
```

and add this line to the end of `libs/report/src/index.ts`:

```ts
export { reportLine } from './report-line'
```

A generated library requires 100% coverage of itself, in the [`coverageThresholds`](/docs/libraries/testing/runner#api-CoverageThresholds) line of its `test.config.ts`. Delete that line from `libs/format/test.config.ts` and from `libs/report/test.config.ts`: this lesson judges the change as a whole, in the script you are about to write. Then run every test:

```bash
npx hf run-many -t test --all
```

Each run writes an [lcov](https://nodejs.org/api/test.html#test-reporters) report into `coverage/` under the project's own path. Look at the first lines of one:

```bash
head -2 coverage/libs/format/lcov.info
```

```text
TN:
SF:libs/format/src/format-bytes.ts
```

The file is named from the workspace root, not from the library, so reports from several projects can be merged without two `src/index.ts` colliding. `coverage/` is already in `.gitignore`. Commit, so a change has something to be compared against:

```bash
git add -A && git commit -m "feat: two libraries"
```

## Run only what changed

Start a branch, the way a pull request starts:

```bash
git switch -c report-empty
```

Make `reportLine` name an empty file, and do not test it yet. Replace `libs/report/src/report-line.ts`:

```ts
import { formatBytes } from '@acme/format'

/** One line of a size report. */
export function reportLine(file: string, bytes: number): string {
  if (bytes === 0) {
    return `${file}: empty`
  }
  return `${file}: ${formatBytes(bytes)}`
}
```

Ask the workspace to run the tests this change reaches:

```bash
npx hf affected -t test
```

```text
hf affected: 1 task selected from 1 changed file
✓ report:test  0.4s  [1/1]

        test
report  ✓
✓ passed  ✗ failed  - skipped  · not run

1 task in 0.4s: 1 passed
```

Only `report:test` ran: nothing `format` reads changed. The comparison starts from where the branch left `main`, and a run with `--base=<ref>` starts from another branch, which is what the CI job will do. The same decision is available as data, which the script will read to know whose coverage to merge:

```bash
npx hf graph affected -t test --json
```

```text
{
  "target": "test",
  "changes": { "base": "609f732…", "head": null, "changes": [ … ] },
  "selected": [
    { "task": "report:test", "reasons": [ … ] }
  ],
  "skipped": [
    { "task": "format:test", "reasons": [ … ] }
  ],
  "fallbacks": []
}
```

The output is trimmed here; each reason names the rule and the file behind it.

## Merge the coverage into one table

Create `scripts/coverage-note.ts`:

````ts
import { execFileSync } from 'node:child_process'
import { mergeLcov, overallTotals, percentOf, renderCoverageTable } from '@hyperfrontend/testing/coverage'

/** Runs an hf command and answers what it printed. */
function hf(...args: string[]): string {
  return execFileSync('npx', ['hf', ...args], { encoding: 'utf8' })
}

const base: string[] = []
const target = ['-t', 'test', ...base]

execFileSync('npx', ['hf', 'affected', ...target], { stdio: 'inherit' })

const affected = JSON.parse(hf('graph', 'affected', ...target, '--json'))
const projects = JSON.parse(hf('graph', 'projects', '--json'))
const tested: string[] = affected.selected.map(({ task }: { task: string }) => task.slice(0, task.lastIndexOf(':')))
const reports: string[] = projects
  .filter(({ name }: { name: string }) => tested.includes(name))
  .map(({ root }: { root: string }) => `coverage/${root}/lcov.info`)

const measured = [...mergeLcov(reports).values()]
const table = renderCoverageTable(measured)
const markdown =
  tested.length === 0
    ? 'No tests are affected by this change.\n'
    : [
        `### Coverage: ${percentOf(overallTotals(measured).lines).toFixed(2)}% of lines`,
        '',
        `Tested: ${tested.join(', ')}`,
        '',
        '```text',
        ...table,
        '```',
        '',
      ].join('\n')

console.log(table.join('\n'))
````

Run it. Node runs a TypeScript file as it is, [stripping the types](https://nodejs.org/api/typescript.html#type-stripping):

```bash
node scripts/coverage-note.ts
```

After the test run's progress view, it prints:

```text
file                           | line % | branch % | funcs % | uncovered lines
------------------------------------------------------------------------------
libs/report/src/report-line.ts |  77.78 |    66.67 |  100.00 |             6-7
------------------------------------------------------------------------------
all files                      |  77.78 |    66.67 |  100.00 |
------------------------------------------------------------------------------
```

The script runs the affected tests through [`execFileSync`](https://nodejs.org/api/child_process.html#child_processexecfilesyncfile-args-options), reads which projects they belonged to, and finds each project's report from its `root`. [`mergeLcov`](/docs/libraries/testing/coverage#api-mergeLcov) combines the reports into one [`FileCoverage`](/docs/libraries/testing/coverage#api-FileCoverage) per file, [`renderCoverageTable`](/docs/libraries/testing/coverage#api-renderCoverageTable) lays them out with the lines no test ran, and [`overallTotals`](/docs/libraries/testing/coverage#api-overallTotals) with [`percentOf`](/docs/libraries/testing/coverage#api-percentOf) gives the headline figure. The table is plain text in aligned columns, so the Markdown puts it in a fenced block, where every host shows it as it is.

## Find the pull request from CI

The script has to learn, on whichever host runs it, which pull request it is checking and which branch that pull request targets. Add these imports to the top of `scripts/coverage-note.ts`:

```ts
import { appendFileSync, readFileSync } from 'node:fs'
import { absent } from '@hyperfrontend/forge'
import type { RepositoryAddress } from '@hyperfrontend/forge/address'
import { ciHostOf } from '@hyperfrontend/forge/any-host'
import { forgejoChangeRequests, forgejoEnvironment } from '@hyperfrontend/forge/forgejo'
import { githubChangeRequests, githubEnvironment } from '@hyperfrontend/forge/github'
import { gitlabChangeRequests, gitlabEnvironment } from '@hyperfrontend/forge/gitlab'
import { repositoryAt } from '@hyperfrontend/forge/hosts'
```

Replace the line `const base: string[] = []` with:

```ts
const files = {
  readText: (path: string) => readFileSync(path, 'utf8'),
  append: (path: string, text: string) => appendFileSync(path, text),
}
const { value: ci, reason: notCi } = ciHostOf(process.env, { files })
const change = ci?.run.change ?? null
const base = change === null ? [] : [`--base=origin/${change.baseBranch}`]
```

[`ciHostOf`](/docs/libraries/forge/any-host#api-ciHostOf) reads the job's variables and answers a [`Capability`](/docs/libraries/forge#api-Capability): the [`CiHost`](/docs/libraries/forge#api-CiHost) in `value`, or `null` with the reason in `reason` when the process is no CI job, as on your machine. The [`files`](/docs/libraries/forge#api-CiHostOptions-prop-files) are how it reads the event a host writes to disk. On a pull request run, [`run.change`](/docs/libraries/forge#api-CiRun-prop-change) holds the pull request as the host handed it over, including the [`baseBranch`](/docs/libraries/forge#api-ChangeRun-prop-baseBranch) the tests are now compared against.

After the `console.log(table.join('\n'))` line, add:

```ts
if (ci?.summary) ci.summary(markdown)
```

[`summary`](/docs/libraries/forge#api-CiHost-prop-summary) appends Markdown to the page of the run on GitHub and Forgejo. It is `null` on GitLab, whose job log already holds the table the script prints.

Then add the rest to the end of the file:

```ts
/** Picks the adapter of the host the repository is on. */
function changeRequestsOf(repository: RepositoryAddress | null) {
  switch (repository?.host.kind) {
    case 'github':
      return githubChangeRequests(githubEnvironment(repository, process.env))
    case 'gitlab':
      return gitlabChangeRequests(gitlabEnvironment(repository, process.env))
    case 'forgejo':
      return forgejoChangeRequests(forgejoEnvironment(repository, process.env))
    default:
      return absent(`No adapter for the remote ${repository?.base ?? 'origin'}.`)
  }
}

if (change === null) {
  console.log(notCi ?? 'Not a pull request run, so there is no note to keep.')
} else if (change.fork) {
  console.log("A fork's pull request: its token cannot write a note, so the table stays in the job.")
} else {
  const server = process.env['FORGEJO_SERVER_URL']
  const declared = server ? { [new URL(server).hostname]: { kind: 'forgejo', origin: server } as const } : undefined
  const origin = ['remote', 'get-url', 'origin']
  const remote = execFileSync('git', origin, { encoding: 'utf8' }).trim()
  const { value: changes, reason } = changeRequestsOf(repositoryAt(remote, declared))
  if (changes === null) throw new Error(reason)
  const request = await changes.find(change.headBranch, change.baseBranch)
  if (request === null) throw new Error(`No open pull request for ${change.headBranch}.`)
  console.log(`Coverage belongs to ${request.url}`)
}
```

[`repositoryAt`](/docs/libraries/forge/hosts#api-repositoryAt) reads the `origin` remote into a [`RepositoryAddress`](/docs/libraries/forge/address#api-RepositoryAddress) whose `host.kind` says which adapter applies. github.com, gitlab.com and codeberg.org are known by name; a Forgejo instance of your own is not, so the script [declares](/docs/libraries/forge/hosts#api-DeclaredHosts) the server its CI names. Each environment reader, such as [`githubEnvironment`](/docs/libraries/forge/github#api-githubEnvironment), takes the host's token from the variable its CI uses: `GITHUB_TOKEN`, `GITLAB_TOKEN` or `FORGEJO_TOKEN`. [`githubChangeRequests`](/docs/libraries/forge/github#api-githubChangeRequests), [`gitlabChangeRequests`](/docs/libraries/forge/gitlab#api-gitlabChangeRequests) and [`forgejoChangeRequests`](/docs/libraries/forge/forgejo#api-forgejoChangeRequests) answer the same [`ChangeRequests`](/docs/libraries/forge#api-ChangeRequests), so the code after the `switch` reads the same on every host. [`find`](/docs/libraries/forge#api-ChangeRequests-method-find) answers the open pull request from the [`headBranch`](/docs/libraries/forge#api-ChangeRun-prop-headBranch) into the base. A pull request from a [`fork`](/docs/libraries/forge#api-ChangeRun-prop-fork) is passed over first: no host hands such a run a token that may write to your repository.

Run the script again. After the table it prints why it found no pull request:

```text
not a job of GitHub Actions, GitLab CI or Forgejo Actions
```

## Keep one note

Replace the last `console.log` inside the `else` block with these two lines:

```ts
await changes.setNote(request.id, 'coverage', markdown)
console.log(`Coverage note kept on ${request.url}`)
```

[`setNote`](/docs/libraries/forge#api-ChangeRequests-method-setNote) keeps at most one note of the key `coverage` on the pull request. The note starts with an HTML comment no host shows, `<!-- forge-note:coverage -->`; the next run lists the comments, finds its own by that first line, and edits it instead of posting another. A comment counts only when the marker is its whole first line and its author could be the script: on GitLab and Forgejo, the token's own user; on GitHub, whose job token cannot ask who it is, a bot or a member of the repository. A reviewer who quotes the marker in a reply is left alone.

## Fail the job under a threshold

Coverage is now reported. To make it a gate as well, replace the import from `@hyperfrontend/testing/coverage` with one that adds [`findThresholdShortfalls`](/docs/libraries/testing/coverage#api-findThresholdShortfalls):

```ts
import { findThresholdShortfalls, mergeLcov, overallTotals, percentOf, renderCoverageTable } from '@hyperfrontend/testing/coverage'
```

After the `const table` line, judge the merged files against the threshold you require:

```ts
const shortfalls = findThresholdShortfalls(measured, { lines: 90 })
```

Show each shortfall in the note, under the table: in the `markdown` array, between the closing `'```'` and the final `''`, add:

```ts
...shortfalls.map((shortfall) => `- ${shortfall}`),
```

and fail the job at the very end of the file, after the note is kept:

```ts
if (shortfalls.length > 0) {
  console.error(shortfalls.join('\n'))
  process.exitCode = 1
}
```

Run it:

```bash
node scripts/coverage-note.ts
```

After the table, it prints:

```text
not a job of GitHub Actions, GitLab CI or Forgejo Actions
77.78% line coverage does not meet threshold of 90%
```

The command exits with 1. The shortfall is judged on the projects this change reached, together, which is why the per-library thresholds came out in the first step.

## Run it in CI

Add the job file for your host, as one of the three sections below says, then push `main` and the branch:

```bash
git remote add origin <your repository's URL>
git push -u origin main
git add -A
git commit -m "feat(report): name an empty file"
git push -u origin report-empty
```

Open a pull request from `report-empty` into `main` in the host's page.

### GitHub Actions

Create `.github/workflows/coverage.yml`:

```yaml
on:
  pull_request:

permissions:
  contents: read
  pull-requests: write

jobs:
  coverage:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
        with:
          fetch-depth: 0
      - uses: actions/setup-node@v6
        with:
          node-version: 24
      - run: npm ci
      - run: node scripts/coverage-note.ts
        env:
          GITHUB_TOKEN: ${{ github.token }}
```

The job's own token is enough: [`pull-requests: write`](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#permissions) lets it write the comment, and `fetch-depth: 0` fetches `origin/main` to compare against. On a pull request from a fork, GitHub makes that token read-only; the script passes over the note there, and the table is still on the run's page. Keep the trigger `pull_request`: `pull_request_target` would hand a writing token to code from the fork.

### GitLab CI

Create `.gitlab-ci.yml`:

```yaml
coverage:
  image: node:24
  rules:
    - if: $CI_PIPELINE_SOURCE == 'merge_request_event'
  variables:
    GIT_DEPTH: 0
  script:
    - git fetch origin "+refs/heads/$CI_MERGE_REQUEST_TARGET_BRANCH_NAME:refs/remotes/origin/$CI_MERGE_REQUEST_TARGET_BRANCH_NAME"
    - npm ci
    - node scripts/coverage-note.ts
```

The rule runs the job in [merge request pipelines](https://docs.gitlab.com/ci/pipelines/merge_request_pipelines/), and the `git fetch` gives it the target branch to compare against. The job's own token may read notes but [not write them](https://docs.gitlab.com/ci/jobs/ci_job_token/), so the script needs a token of its own:

1. Create a [project access token](https://docs.gitlab.com/user/project/settings/project_access_tokens/) with the Reporter role and the `api` scope. On GitLab.com's Free tier, which has no project access tokens, use a personal access token with the `api` scope from an account that is a member of the project.
2. In the project's **Settings > CI/CD > Variables**, add it as `GITLAB_TOKEN`, masked and not protected: a merge request's branch is not protected, and a protected variable never reaches its pipeline.

A merge request from a fork runs its pipeline in the fork, without your variables; the script passes over the note there.

### Forgejo Actions and Codeberg

Turn Actions on in the repository's settings, under **Units**, then create `.forgejo/workflows/coverage.yml`:

```yaml
on:
  pull_request:

jobs:
  coverage:
    runs-on: codeberg-small
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: actions/setup-node@v4
        with:
          node-version: 24
      - run: npm ci
      - run: node scripts/coverage-note.ts
```

`runs-on` names a [runner of Codeberg's](https://codeberg.org/actions/meta); on your own instance, name a label your runner was registered with. The job's own token, which Forgejo hands every step as [`FORGEJO_TOKEN`](https://forgejo.org/docs/latest/user/actions/reference/), may write the comment, so there is nothing to configure; the comment's author is `forgejo-actions`. If you pass a personal access token as `FORGEJO_TOKEN` instead, give it `write:issue` and `read:user`: a note is recognised by its author, and the token has to be allowed to ask who it is. On a pull request from a fork the job's token is read-only, and the script passes over the note.

### Two pushes, one comment

The job ran when the pull request opened. It failed, and the pull request holds one comment:

````md
### Coverage: 77.78% of lines

Tested: report

```text
file                           | line % | branch % | funcs % | uncovered lines
------------------------------------------------------------------------------
libs/report/src/report-line.ts |  77.78 |    66.67 |  100.00 |             6-7
------------------------------------------------------------------------------
all files                      |  77.78 |    66.67 |  100.00 |
------------------------------------------------------------------------------
```

- 77.78% line coverage does not meet threshold of 90%
````

Lines 6 and 7 are the empty-file branch. Test it: add this case inside the `describe` block of `libs/report/src/report-line.spec.ts`:

```ts
it('names an empty file', () => {
  expect(reportLine('app.js', 0)).toBe('app.js: empty')
})
```

and push again:

```bash
git commit -am "test(report): cover an empty file"
git push
```

The job passes, and the pull request still holds one comment: the same one, edited, now reading `### Coverage: 100.00% of lines` over a table with no uncovered lines.

You now have a coverage gate you own. Each push tests only what the change reaches, merges those projects' reports into one table, and keeps it as one comment that every later push edits. The script never asks which host it runs on: [`ciHostOf`](/docs/libraries/forge/any-host#api-ciHostOf) reads the run, the remote picks the adapter, and the host differs only in the job file and the token it hands the step.
