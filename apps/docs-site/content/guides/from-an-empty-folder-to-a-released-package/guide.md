# From an empty folder to a released package

You will start from an empty folder and finish with a library on its way to npm: built, linted and tested, committed through a guided prompt and a checked message, versioned and proposed in a pull request by one push, checked in CI where the change reaches, then merged, packed with its changelog and released with notes. The repository usually needs six tools to do that: nx or turborepo, changesets, eslint, jest, commitlint and husky. Here it is one toolchain.

The commands come from [`@hyperfrontend/workspace`](/docs/libraries/workspace), which runs the tasks, owns the Git hooks and pushes. It builds with [`@hyperfrontend/builder`](/docs/libraries/builder) and opens the pull request through [`@hyperfrontend/forge`](/docs/libraries/forge), both inside it. You install three more: [`@hyperfrontend/versioning`](/docs/libraries/versioning) for the commit prompt, the message check and the changelog, [`@hyperfrontend/linter`](/docs/libraries/linter) and [`@hyperfrontend/testing`](/docs/libraries/testing).

## Create a workspace and one library

```bash
mkdir acme && cd acme
git init -b main
npm init -y
npm pkg set name=@acme/monorepo
npm install --save-dev @hyperfrontend/workspace @hyperfrontend/versioning \
  @hyperfrontend/linter @hyperfrontend/testing prettier
echo '{ "semi": false, "singleQuote": true, "printWidth": 120 }' > .prettierrc
npx hf generate workspace
npm install
```

The root package's scope becomes the scope of every library you generate, so `@acme/monorepo` gives you `@acme/...` packages. `.prettierrc` comes first because the generators format what they write with it, and so will the commit hook later. [`hf generate workspace`](/docs/libraries/workspace/generators/workspace) writes `hf.json`, the file every command reads: its `targetDefaults` give a project its `typecheck`, `test`, `build`, `version` and `publish` targets as soon as it names them. It also adds `@types/node` to the root manifest, which the second `npm install` fetches.

Commit the workspace on `main` and put it on GitHub, so that later branches have something to be proposed to:

```bash
git add -A
git commit -m "chore: set up the workspace"
gh repo create acme --private --source . --push
git remote set-head origin --auto
```

`git remote set-head` records `main` as the remote's default branch, the branch a pull request targets.

The library goes on a branch of its own:

```bash
git switch -c add-bytes
npx hf generate library bytes
```

The [library generator](/docs/libraries/workspace/generators/library) writes `libs/bytes/` with its `project.json`, `package.json`, TypeScript and test configuration, and an alias in `tsconfig.base.json` so other projects can import it as `@acme/bytes`.

`bytes` formats byte counts. Create `libs/bytes/src/format-bytes.ts`:

```ts
const UNITS = ['B', 'KB', 'MB', 'GB']

/**
 * Formats a byte count for people to read.
 *
 * @param bytes - A count of bytes
 * @returns The count in the largest unit that keeps it at 1 or more, such as `1.5 KB`
 */
export function formatBytes(bytes: number): string {
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${Math.round(value * 10) / 10} ${UNITS[unit]}`
}
```

and replace `libs/bytes/src/index.ts` with the entry point that re-exports it:

```ts
/**
 * Formats byte counts for people to read.
 *
 * @module @acme/bytes
 */
export { formatBytes } from './format-bytes'
```

The code lives beside `index.ts` rather than in it: the generated test configuration measures coverage on every file but the entry point, which only re-exports.

Ask the workspace what it holds, and type-check the library:

```bash
npx hf show projects
npx hf run bytes:typecheck
```

```text
@acme/monorepo
bytes
```

The type check prints nothing and exits 0. `hf run <project>:<target>` runs one task; the root package is a project too, with no tasks of its own yet.

## Build it with builder

```bash
npx hf run bytes:build
```

```text
dist/libs/bytes/
  README.md
  format-bytes.d.ts
  format-bytes.d.ts.map
  index.cjs
  index.d.ts
  index.d.ts.map
  index.mjs
  package.json
```

The `build` target in `libs/bytes/project.json` asks for `esm` and `cjs`, two fields of builder's [`BuildConfig`](/docs/libraries/builder/models#api-BuildConfig): naming a format builds it. Builder bundled both from the one entry, emitted the declarations through TypeScript, and wrote `dist/libs/bytes/package.json` with an `exports` map pointing each condition at the file that satisfies it. Load the output each way:

```bash
cd dist/libs/bytes
node -e "import('./index.mjs').then((m) => console.log(m.formatBytes(1536)))"
node -e "console.log(require('./index.cjs').formatBytes(5368709120))"
cd ../../..
```

```text
1.5 KB
5 GB
```

The package is still `"private": true`, as the library generator leaves every library. Make it one npm will take:

```bash
npx hf generate make-publishable bytes --skipE2E
npx hf run bytes:build
```

[`make-publishable`](/docs/libraries/workspace/generators/make-publishable) drops `private`, adds `engines`, `keywords` and `sideEffects`, rewrites the README with install instructions, and gives the project its `version`, `version-check` and `publish` targets. `--skipE2E` leaves out the project that tests the packed tarball, to keep this lesson to one project. Open `dist/libs/bytes/package.json` again: `private` is gone.

## Lint and test it

Give `formatBytes` a spec, `libs/bytes/src/format-bytes.spec.ts`:

```ts
import { describe, expect, it } from '@hyperfrontend/testing'
import { formatBytes } from './format-bytes'

describe('formatBytes', () => {
  it('keeps a small count in bytes', () => {
    expect(formatBytes(512)).toBe('512 B')
  })

  it('rounds to one decimal place', () => {
    expect(formatBytes(1536)).toBe('1.5 KB')
  })
})
```

The API is the one you know from Jest, and the runner underneath is Node's own [`node:test`](https://nodejs.org/api/test.html). Run both tasks:

```bash
npx hf run-many -t lint,test -p bytes
```

```text
✓ bytes:lint  0.4s  [1/2]
✓ bytes:test  0.5s  [2/2]

       lint  test
bytes  ✓     ✓
✓ passed  ✗ failed  - skipped  · not run

2 tasks in 0.9s: 2 passed
```

Your durations will differ. Nobody declared a `lint` target: a project with a `lint.config.ts` gets one, which runs `hf-lint` from `@hyperfrontend/linter` over the project. The generated configuration extends the workspace's `lint.base.config.ts`, which turns on the rules the upstream recommended presets would. Each task wrote its output to `.hf/logs/`; `hf run bytes:test` shows the test report and the coverage table in the terminal, and `libs/bytes/test.config.ts` holds the library to 100% of its lines, branches and functions.

See a rule fire. Add a `debugger` statement as the first line of `formatBytes`, and lint:

```bash
npx hf run bytes:lint
```

```text
> hf-lint .

/home/you/acme/libs/bytes/src/format-bytes.ts
  10:3  error  Unexpected 'debugger' statement  no-debugger

✖ 1 problem (1 error, 0 warnings)
exited with 1: hf-lint .
```

Remove the statement, and the task passes again.

## Commit through the hooks

Git hooks live in `hooks.config.ts` at the root, a list of named steps per hook. Create it:

```ts
import { defineHooks } from '@hyperfrontend/workspace/git-hooks'

export default defineHooks({
  'pre-commit': [
    {
      name: 'format',
      run: ['hf', 'format', '--write'],
      stageFixed: true,
    },
  ],
  'commit-msg': [{ name: 'message', run: ['cl'], passArgs: true }],
  'pre-push': [
    {
      name: 'checks',
      run: ['hf', 'affected', '-t', 'typecheck,lint', '-t', 'test'],
    },
  ],
})
```

and install them into the clone:

```bash
npx hf generate hooks
```

Each [`HookStep`](/docs/libraries/workspace/git-hooks#api-HookStep) is a program and its arguments. Before a commit, prettier formats the staged files and [`stageFixed`](/docs/libraries/workspace/git-hooks#api-HookStep-prop-stageFixed) stages what it changed. On the message, `cl` from `@hyperfrontend/versioning` checks it against the conventional-commit rules; [`passArgs`](/docs/libraries/workspace/git-hooks#api-HookStep-prop-passArgs) hands it the file Git wrote the message to. Before a push, `hf affected` type-checks, lints and tests what the branch changed. The generator wrote one small stub per hook into `.git/hooks`, each starting `hf hooks run <hook>`.

Commit the hooks with a message that is not conventional:

```bash
git add hooks.config.ts .gitignore
git commit -m "added the hooks"
```

```text
▸ format
pre-commit
  ✓ format  0.5s
▸ message
✖ type-enum: type must be one of [feat, fix, security, docs, style, refactor, perf, test, build, ci, chore, revert] but was "added"
commit-msg
  ✗ message  0s
```

The commit is refused. Write it the way the rule asks:

```bash
git commit -m "chore: run checks in git hooks"
```

The library itself goes in through `cz`, the guided prompt from the same package. Stage it and start the session:

```bash
git add libs/bytes tsconfig.base.json
npx cz
```

Choose `feat`, take the scope it offers, type the subject and press Enter through the rest:

```text
? Select the type of change: feat
? Select the scope of change: bytes
? Subject (41 chars left in 72-char header): format byte counts
? Body (optional, press Enter to skip):
? Is this a breaking change? No
? Does this change reference any issues? No
feat(bytes): format byte counts
? Commit this message? Yes
```

The scope list came from what you staged: the files are in the project named `bytes`, so `bytes` is the one offer. That scope is what versioning reads next: a `feat` scoped to `bytes` is a minor release of `bytes`, and the hooks ran on this commit as on the last one.

```bash
git log --oneline
```

```text
13e35ff feat(bytes): format byte counts
bd64b1e chore: run checks in git hooks
2db5090 chore: set up the workspace
```

## Version and open the pull request with one push

A version is decided by the commits, and the decision is made before the push, so the release commit travels with the branch. Give the root project a target that versions every library the branch changed, in a `project.json` at the root:

```json
{
  "name": "monorepo",
  "targets": {
    "version:all": {
      "executor": "@hyperfrontend/workspace:version-batch",
      "options": { "base": "origin/main" }
    }
  }
}
```

and add two steps to `hooks.config.ts`: a `push` step that runs it, and a `version-check` before the push that refuses a branch whose versions do not match its commits:

```ts
import { defineHooks } from '@hyperfrontend/workspace/git-hooks'

export default defineHooks({
  'pre-commit': [
    {
      name: 'format',
      run: ['hf', 'format', '--write'],
      stageFixed: true,
    },
  ],
  'commit-msg': [{ name: 'message', run: ['cl'], passArgs: true }],
  push: [{ name: 'version', run: ['hf', 'run', 'monorepo:version:all'] }],
  'pre-push': [
    {
      name: 'version-check',
      run: ['hf', 'affected', '-t', 'version-check'],
      failText: 'Push with npx hf push.',
    },
    {
      name: 'checks',
      run: ['hf', 'affected', '-t', 'typecheck,lint', '-t', 'test'],
    },
  ],
})
```

```bash
git add project.json hooks.config.ts
git commit -m "chore: version libraries on push"
```

The steps under [`push`](/docs/libraries/workspace/git-hooks#api-HooksConfig-prop-push) are run by `hf push`, before it runs `git push`. A plain `git push` cannot do this: Git settles what it sends before the pre-push hook starts, so a commit made inside that hook would be left behind.

`hf push` opens the pull request with a token of the host. Let the GitHub CLI be Git's credential helper, and it finds the token there:

```bash
gh auth setup-git
```

Then push:

```bash
npx hf push --change-request -u origin add-bytes --title="Add the bytes library"
```

```text
▸ version
Found 1 affected libraries: bytes
  ✓ bytes: 0.0.0 → 0.1.0

Creating batch commit for 1 libraries...
Created commit: 4c5a135a
Bumped: bytes
push
  ✓ version  1.1s
...
pre-push
  ✓ version-check  0.3s
  ✓ checks         2.4s
...
hf push: change request https://github.com/<you>/acme/pull/1
```

The push step read the branch's commits since `origin/main` through [`version-batch`](/docs/libraries/workspace/executors/version-batch), found one `feat` for `bytes`, set `libs/bytes/package.json` to `0.1.0`, wrote `libs/bytes/CHANGELOG.md` and committed both as `chore: update versions for bytes`. The pre-push hook then checked that version against the commits, ran the checks, and the branch went up with its release commit. Last, `hf push` opened the pull request against the remote's default branch, with your title and a description made of the commits. Run the same command again and the line ends in `(already open)`.

```bash
cat libs/bytes/CHANGELOG.md
```

```md
# Changelog

All notable changes to this project will be documented in this file.

## 0.1.0 - 2026-12-20

### Features

- format byte counts
```

The same command opens a merge request on GitLab and a pull request on Forgejo: the host is read from the remote's address, and the token from `GITLAB_TOKEN` or `FORGEJO_TOKEN`, or the credential helper. A server of your own whose name does not say what it runs is declared once in `hooks.config.ts`; [How to open a pull request when you push](/docs/guides/open-a-pull-request-when-you-push) has the table of tokens and the setting.

## Check what changed in CI

The pre-push hook protects your machine; CI protects the branch. Create `.github/workflows/ci.yml`:

```yaml
name: ci

on:
  pull_request:

jobs:
  affected:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
        with:
          fetch-depth: 0
      - uses: actions/setup-node@v6
        with:
          node-version: 24
      - run: npm ci
      - run: npx hf affected -t version-check,typecheck,lint -t test,build
```

Each `-t` is a stage, and a stage runs only once the one before it has passed. `hf affected` compares the checkout with `origin/main` unless told otherwise, which on a pull request is the branch it targets; `fetch-depth: 0` brings the history, because the version check reads the commits.

Commit it and push:

```bash
git add .github
git commit -m "ci: check what a pull request affects"
npx hf push
```

Push with `hf push` every time, so a commit that releases something is versioned before it leaves. This one releases nothing: the push step finds `bytes` already at `0.1.0` with its changelog entry in place, says `No version bumps needed` and commits nothing. The pre-push hook checks the push as before. The pull request's page shows the run; its log ends:

```text
hf affected: 5 tasks selected from 16 changed files
stage 1 of 2: version-check, typecheck, lint (3 tasks)
✓ bytes:version-check  0.9s  [1/5]
✓ bytes:typecheck  1.5s  [2/5]
✓ bytes:lint  0.3s  [3/5]
stage 2 of 2: test, build (2 tasks)
✓ bytes:test  0.4s  [4/5]
✓ bytes:build  3.8s  [5/5]

       version-check  typecheck  lint  test  build
bytes  ✓              ✓          ✓     ✓     ✓
✓ passed  ✗ failed  - skipped  · not run

5 tasks in 6.9s: 5 passed
```

The branch touched `bytes`, so every task of `bytes` ran. Ask the same question of the last commit alone, which touched only the workflow:

```bash
npx hf affected -t version-check,typecheck,lint -t test,build --base=HEAD~1
```

```text
hf affected: 0 tasks selected from 1 changed file
no task to run
```

Nothing a project builds from changed, so nothing runs. `npx hf graph affected --target test --explain` names, for every task, the file and the rule that selected it. To post the coverage of the selected tests on the pull request as one comment that updates on each push, follow [One coverage comment on every pull request](/docs/guides/one-coverage-comment-on-every-pull-request).

## Merge, then publish with a changelog and release notes

Merge the pull request with a merge commit, which keeps on `main` the conventional commits the next version is read from, and bring `main` up to date:

```bash
gh pr merge --merge
git switch main
git pull
npx hf run bytes:version-check
```

```text
✅ bytes: version 0.1.0 matches expected
```

Build what `main` holds and ask npm what it would publish:

```bash
npx hf run bytes:build
npm publish ./dist/libs/bytes --dry-run
```

```text
npm notice 📦  @acme/bytes@0.1.0
npm notice Tarball Contents
npm notice 141B CHANGELOG.md
npm notice 84B README.md
npm notice 279B format-bytes.d.ts
npm notice 210B format-bytes.d.ts.map
npm notice 503B index.cjs
npm notice 158B index.d.ts
npm notice 184B index.d.ts.map
npm notice 477B index.mjs
npm notice 732B package.json
...
+ @acme/bytes@0.1.0
```

The build output is the package, with the changelog the push step wrote. `--dry-run` uploads nothing, so the lesson leaves npm as it found it. To publish for real, the package needs a scope you own: start the tutorial with `npm pkg set name=@<your-npm-name>/monorepo`, sign in with `npm login`, and run the `publish` target, which builds first, publishes the scoped package as public and skips a version the registry already has:

```bash
npx hf run-many -t publish -p bytes
```

[How to release libraries from their commits](/docs/guides/release-libraries-from-their-commits) runs the same target from CI, where a trusted publisher authenticates it.

The release notes come from the same changelog. Create `release-notes.mjs` at the root:

```js
import { readFileSync } from 'node:fs'
import { createChangelog, getEntryByVersion, parseChangelog, serializeChangelog } from '@hyperfrontend/versioning/changelog'

const [project, version] = process.argv.slice(2)
const changelog = parseChangelog(readFileSync(`libs/${project}/CHANGELOG.md`, 'utf8'))
const entry = getEntryByVersion(changelog, version)

if (!entry) {
  console.error(`libs/${project}/CHANGELOG.md has no entry for ${version}`)
  process.exit(1)
}

const notes = serializeChangelog(createChangelog({ header: { title: '', description: [], links: [] }, entries: [entry] }), {
  includeCompareUrls: false,
})
process.stdout.write(notes.trim() + '\n')
```

[`parseChangelog`](/docs/libraries/versioning/changelog#api-parseChangelog) reads the file into entries, [`getEntryByVersion`](/docs/libraries/versioning/changelog#api-getEntryByVersion) takes the one you released or nothing, and [`serializeChangelog`](/docs/libraries/versioning/changelog#api-serializeChangelog) writes that entry alone with the rules that wrote the file. Write the notes and publish the release, tagged the way the `version` target names tags:

```bash
node release-notes.mjs bytes 0.1.0 > notes.md
gh release create bytes@0.1.0 --target main \
  --title "@acme/bytes 0.1.0" --notes-file notes.md
```

```md
## 0.1.0 - 2026-12-20

### Features

- format byte counts
```

Ask for a version the changelog does not hold and the script exits 1 before anything is released. Both files stay out of `main` for now; propose the script on your next branch like any other change. [How to publish release notes from your CHANGELOG.md](/docs/guides/publish-release-notes-from-your-changelog) adds a breaking-change warning and the compare link.

You started from an empty folder and released a package whose version, changelog, pull request and release notes all came from its commits. Each of the six tools has its counterpart here:

| Where you had               | You now have                                                      |
| --------------------------- | ----------------------------------------------------------------- |
| nx or turborepo             | `hf run`, `hf run-many` and `hf affected` over `hf.json`          |
| changesets                  | the `version`, `version-batch` and `version-check` targets        |
| eslint                      | `hf-lint`, inferred as every project's `lint` target              |
| jest                        | `@hyperfrontend/testing` on `node:test`, run by the `test` target |
| commitlint (and commitizen) | `cl` in the `commit-msg` hook, and `cz` to write the message      |
| husky                       | `hooks.config.ts`, installed by `hf generate hooks`               |
