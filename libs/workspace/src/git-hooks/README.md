# git-hooks

Git hooks owned by the workspace: a typed configuration of named steps per hook, the runner behind `hf hooks run` and `hf push`, and the stubs Git starts.

## Configuration

The hooks live in `hooks.config.ts` at the workspace root, declared with [`defineHooks`](https://www.hyperfrontend.dev/docs/libraries/workspace/git-hooks/#api-defineHooks). Each of `pre-commit`, `commit-msg` and `pre-push` is a list of named steps that run in order, and the first step that fails ends the hook. A fourth list, named push, holds the steps `hf push` runs before it pushes, and the settings of its change requests sit beside them (see Change requests).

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
  'commit-msg': [
    {
      name: 'message',
      run: ['cl'],
      passArgs: true,
      failText: 'Write a conventional commit message.',
    },
  ],
  'pre-push': [
    {
      name: 'version-check',
      run: ['hf', 'affected', '-t', 'version-check'],
      failText: 'Push with npx hf push.',
    },
    {
      name: 'checks',
      run: ['hf', 'affected', '-t', 'typecheck,lint', '-t', 'test'],
      env: { CI: '1' },
    },
  ],
  push: [
    {
      name: 'version',
      run: ['hf', 'run', 'workspace:version:all'],
    },
  ],
})
```

| Field of a [`HookStep`](https://www.hyperfrontend.dev/docs/libraries/workspace/git-hooks/#api-HookStep)        | What it sets                                                                     |
| -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| [`name`](https://www.hyperfrontend.dev/docs/libraries/workspace/git-hooks/#api-HookStep-prop-name)             | What the step is listed, skipped and selected by                                 |
| [`run`](https://www.hyperfrontend.dev/docs/libraries/workspace/git-hooks/#api-HookStep-prop-run)               | The program and its arguments, started without a shell from the workspace root   |
| [`env`](https://www.hyperfrontend.dev/docs/libraries/workspace/git-hooks/#api-HookStep)                        | Variables set for the step, over the environment the hook runs in                |
| [`failText`](https://www.hyperfrontend.dev/docs/libraries/workspace/git-hooks/#api-HookStep-prop-failText)     | What is printed when the step fails                                              |
| [`stageFixed`](https://www.hyperfrontend.dev/docs/libraries/workspace/git-hooks/#api-HookStep-prop-stageFixed) | Stage again the files that were fully staged before the step and that it changed |
| [`passArgs`](https://www.hyperfrontend.dev/docs/libraries/workspace/git-hooks/#api-HookStep-prop-passArgs)     | Append the arguments Git gave the hook, such as the message file of `commit-msg` |

A step is an argument array, so nothing is quoted and no variable is written in front of a command. `hf` starts this command line again the way it was started and `node` is the running Node.js. Any other program is found on the search path with the workspace's `node_modules/.bin` first; on Windows it starts through the command shim a package manager writes for it.

[`stageFixed`](https://www.hyperfrontend.dev/docs/libraries/workspace/git-hooks/#api-HookStep-prop-stageFixed) never stashes and never touches unstaged content: a file that was only partly staged is left exactly as it was staged.

## Installing

```bash
npx hf generate hooks
```

The generator writes one POSIX `sh` stub per hook that has steps into the repository's hooks directory, each starting `hf hooks run <hook>` with the arguments Git gave. It rewrites its own stubs, takes the place of Lefthook's, removes the stubs of hooks that no longer have steps, and refuses to replace a hook file somebody else wrote unless given `--force`. A workspace without a configuration gets a first one.

Installing the package runs nothing. A repository that wants its hooks installed on every install says so in its own root manifest:

```json
{ "scripts": { "prepare": "hf generate hooks" } }
```

That is safe in a deploy build: where the CI variable is set or there is no repository, the generator writes nothing and succeeds. It also writes nothing, and says why, where the workspace is not the root of its repository or Git reads the hooks from a directory outside the workspace, as it does in a linked working tree.

## Skipping

A clone that does not want a step names it in an untracked `hooks.local.config.ts` beside the configuration, declared with [`defineLocalHooks`](https://www.hyperfrontend.dev/docs/libraries/workspace/git-hooks/#api-defineLocalHooks):

```ts
import { defineLocalHooks } from '@hyperfrontend/workspace/git-hooks'

export default defineLocalHooks({ skip: ['checks', 'pre-commit:format'] })
```

A name skips the step in every hook that has one; `<hook>:<step>` skips it in that hook alone. For one invocation, the variable HF_HOOKS_SKIP takes the same names separated by commas, and HF_HOOKS set to 0 skips every step:

```bash
HF_HOOKS_SKIP=checks git push
```

A skip is never silent. The hook ends on one line per step, and a skipped step is listed with what skipped it; a name that matches no step is reported too.

```text
pre-push
  ✓ version-check  2.1s
  - checks         skipped by hooks.local.config.ts
```

## Rehearsing and pushing

`hf hooks run <hook>` is what a stub starts, and by hand it rehearses the hook without committing or pushing. `--only` and `--skip` select steps by name:

```bash
npx hf hooks run pre-push
npx hf hooks run pre-push --only=version-check
```

`hf push` runs the push steps and then `git push` with the arguments it was given. Git resolves what a push sends before the pre-push hook runs, so a commit made inside that hook is left behind; a step that commits, such as a version bump, belongs among the push steps, where its commit is part of what the push carries and of what the pre-push hook then checks.

```bash
npx hf push --set-upstream origin feature
```

The push steps commit on the branch checked out, so `hf push` reads the refspecs it was given before any step runs. One that sends a branch by a name other than the one checked out, such as `hf push origin main` from a feature branch, would carry that branch without the steps' commits and leave them on the feature branch: no step runs, nothing is pushed, and the command exits with 1:

```text
hf push refused the push: it sends main at 1a2b3c4d5e6f, but the working tree holds feature at 9f8e7d6c5b4a, and the push steps commit on the branch checked out.
Not run: version.
To push main, push it from a checkout of it: git checkout main && hf push
```

A branch named this way is refused even at the commit checked out, since a step's commit moves the checkout past it. The branch checked out, under its own name or another (`hf push origin HEAD:release`), runs the steps. A push with no refspec, one by an option such as `--all` or `--tags`, a tag, a deletion, or a commit sent to a short name the remote resolves is not read here: the pre-push hook judges what Git sends. Where every push step is skipped, nothing commits, and the push goes to Git and its pre-push hook.

### What a push carries

Git writes one line per ref a push updates to the pre-push hook's standard input: the local ref, the local commit, the remote ref and the remote commit. The hook reads the lines and hands every step the same bytes on its own standard input, so a step such as `git lfs pre-push` reads what Git wrote. Run by hand, without Git's two arguments or from a terminal, the hook reads nothing, and each step reads the hook's own standard input. Run with the two arguments, the hook reads its standard input until it is closed, as Git closes it.

The steps judge the working tree, so they can judge a push only when the working tree holds what it carries. A line to a branch, under refs/heads, carries its local commit to the remote. When every such commit is the one checked out, as with `git push` or `git push origin HEAD:main`, the steps run. When one is not, such as main pushed from a feature branch, a branch pushed by name while a different one is checked out, or anything pushed from a branch that has no commit yet, no step runs and the push is refused. The remote commit plays no part, so a force push is judged as any other.

```text
pre-push refused the push: it carries main at 1a2b3c4d5e6f, but the working tree holds feature at 9f8e7d6c5b4a, and the steps judge the working tree.
Not run: audit, version-check, checks.
To push main, push it from a checkout of it: git checkout main && git push
To push without the steps, leave them out with HF_HOOKS_SKIP or hooks.local.config.ts, or skip the hook with git push --no-verify; CI's version check judges the push either way.
```

The message lists every step not run, and offers no step to skip on its own. A refused push sends nothing, so a step such as `git lfs pre-push` loses no upload: it runs when the branch is pushed from a checkout of it. A step the person skips is left out of the list, and where every step is skipped, nothing judges the working tree and the push goes through.

A line that deletes a ref, or updates a tag, notes, Gerrit's refs/meta/config, a commit for review under Gerrit's refs/for or any other ref that is no branch, never refuses a push. A push of those alone runs the steps as a push of the commit checked out does, so a step that reads Git's lines sees every push, and the checks of the working tree run as they did before.

The hook itself writes nothing to the repository: no checkout, no index entry, no file. The steps write what they always write; `hf affected`, for one, keeps its graph and the logs of its tasks under `.hf`.

## Change requests

When asked, `hf push` finds the change request (a pull request or a merge request) of the branch it pushed once the push steps and the push succeed, or opens one, and says so in one line. It asks for one under `--change-request`, or on every push once [`changeRequests.open`](https://www.hyperfrontend.dev/docs/libraries/workspace/git-hooks/#api-ChangeRequestSettings-prop-open) is `true` in the settings below; a push asks for none otherwise:

```text
hf push: change request https://github.com/acme/app/pull/42
```

It opens one only for a push of the current branch to its own name: `hf push`, `hf push -u <remote>`, or `hf push -u <remote> <branch>` (or HEAD), on a configured remote. A push of anything else (a tag, another branch, a refspec with a colon, an address as the remote, `--dry-run`, `--delete`, `--tags`, `--all`, `--branches`, `--mirror`, `--prune`, `--repo`, `-n` or `-d` in a bundle of short options) pushes as `git push` would and opens nothing, and so does a push where push.default sends the branch to an upstream of another name. A push of the base branch opens nothing either.

| Flag                  | What it does                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------ |
| `--change-request`    | Opens one for this push, whatever the settings say                                         |
| `--no-change-request` | Pushes and opens nothing, whatever the settings say                                        |
| `--base=<branch>`     | The branch the change is proposed to; the remote's default branch otherwise                |
| `--title=<text>`      | The title; the only commit's subject, or the oldest commit's, otherwise                    |
| `--body-file=<path>`  | The body, read from the file or from standard input for `-`; made of the commits otherwise |

The last three take their value after `=`. All five are read before the push steps run, so a mistyped flag, an unreadable file, or `--base`, `--title` or `--body-file` on a push that opens nothing stops the command before a step commits. A change request that is already open is found and left as it is; its body is not rewritten.

The host is known by the remote's address. A host whose name says nothing, such as a self-hosted Forgejo, is declared in the settings below.

The token comes from the adapter's own variables (GH_TOKEN or GITHUB_TOKEN, GITLAB_TOKEN, FORGEJO_TOKEN, each only for its own server), else from Git's credential helper for the host's web origin, asked without a prompt and given ten seconds, or the [`credentialTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/workspace/git-hooks/#api-ChangeRequestSettings-prop-credentialTimeoutMs) of the settings. A token kept anywhere else reaches `hf push` through a helper of the host's own, such as `git config credential.https://code.example.com.helper '!f() { echo username=token; echo "password=$MY_TOKEN"; }; f'`, so it goes to that host only. It is never printed or written.

Without one, the line says where a token comes from and the command still exits 0; a host that refuses or does not answer ends it with 1, after the push. A clone of a fork, whose push remote is the fork, opens its change request inside the fork.

`hf watch` follows the run of the branch's last pushed commit on a run-state service, one line per change, until it ends: the change request's own run first, else a main run of the commit. `--commit=<sha>` follows another commit the repository holds, named by its whole or short id in either case, and `--once` prints the state without waiting. Ctrl-C ends it with 130 at once, ending a credential helper or a read still in flight.

```bash
npx hf watch
```

The settings live under [`changeRequests`](https://www.hyperfrontend.dev/docs/libraries/workspace/git-hooks/#api-HooksConfig-prop-changeRequests) in `hooks.config.ts`, beside the hooks:

```ts
import { defineHooks } from '@hyperfrontend/workspace/git-hooks'

export default defineHooks({
  changeRequests: {
    open: true,
    hosts: { 'code.example.com': { kind: 'forgejo' } },
    credentialTimeoutMs: 30_000,
    runState: { origin: 'https://runs.example.com', tenant: 'acme', host: 'github' },
  },
})
```

`open: true` turns opening on for every push, [`hosts`](https://www.hyperfrontend.dev/docs/libraries/workspace/git-hooks/#api-ChangeRequestSettings-prop-hosts) declares hosts by lower-case hostname, with an origin where theirs is not `https` on the default port, [`credentialTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/workspace/git-hooks/#api-ChangeRequestSettings-prop-credentialTimeoutMs) gives a slow credential helper from 1 to 120 seconds, and [`runState`](https://www.hyperfrontend.dev/docs/libraries/workspace/git-hooks/#api-ChangeRequestSettings-prop-runState) names the service `hf watch` reads, its name for the repository and its name for the CI host.

## Building on the parts

The commands are built from exported parts. [`loadHooks`](https://www.hyperfrontend.dev/docs/libraries/workspace/git-hooks/#api-loadHooks) reads both files, [`skipReason`](https://www.hyperfrontend.dev/docs/libraries/workspace/git-hooks/#api-skipReason) says what skips a step, and [`runHook`](https://www.hyperfrontend.dev/docs/libraries/workspace/git-hooks/#api-runHook) runs steps through a host you supply:

```ts
import { loadHooks, runHook, skipReason } from '@hyperfrontend/workspace/git-hooks'
import { createTerminal } from '@hyperfrontend/workspace/progress'

const { config, local } = await loadHooks(process.cwd())
const sources = { env: process.env, local, only: [], skip: [] }

const code = await runHook(
  {
    hook: 'pre-push',
    steps: config['pre-push'] ?? [],
    args: [],
    skipOf: (step) => skipReason('pre-push', step, sources),
  },
  {
    start: async (step) => (step.name === 'checks' ? 0 : 1),
    now: () => performance.now(),
    terminal: createTerminal(process.stderr, process.env),
    fullyStaged: () => [],
    restage: () => [],
  }
)
```
