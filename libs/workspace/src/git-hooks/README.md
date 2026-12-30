# git-hooks

Git hooks owned by the workspace: a typed configuration of named steps per hook, the runner behind `hf hooks run` and `hf push`, and the stubs Git starts.

## Configuration

The hooks live in `hooks.config.ts` at the workspace root, declared with [`defineHooks`](https://www.hyperfrontend.dev/docs/libraries/workspace/git-hooks/#api-defineHooks). Each hook lists named steps that run in order until one fails; the push list holds what `hf push` runs before it pushes.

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
      // the cl bin of @hyperfrontend/versioning, which lints the message file Git passes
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

A step's [`run`](https://www.hyperfrontend.dev/docs/libraries/workspace/git-hooks/#api-HookStep-prop-run) is an argument array started without a shell. [`stageFixed`](https://www.hyperfrontend.dev/docs/libraries/workspace/git-hooks/#api-HookStep-prop-stageFixed) stages again the files a step fixed; it never stashes, and leaves a partly staged file as it was.

## Installing

```bash
npx hf generate hooks
```

The [hooks generator](https://www.hyperfrontend.dev/docs/libraries/workspace/generators/hooks/) writes one stub per hook; run it again after changing the configuration. To install the hooks on every install, name it in the prepare script:

```json
{ "scripts": { "prepare": "hf generate hooks" } }
```

## Skipping

A clone skips steps in an untracked `hooks.local.config.ts`, declared with [`defineLocalHooks`](https://www.hyperfrontend.dev/docs/libraries/workspace/git-hooks/#api-defineLocalHooks), by name or as `<hook>:<step>`.

```ts
import { defineLocalHooks } from '@hyperfrontend/workspace/git-hooks'

export default defineLocalHooks({ skip: ['checks', 'pre-commit:format'] })
```

For one invocation, HF_HOOKS_SKIP takes the same names, comma-separated, and HF_HOOKS=0 skips every step. A skip is never silent:

```text
pre-push
  ✓ version-check  2.1s
  - checks         skipped by hooks.local.config.ts
```

## Rehearsing and pushing

`hf hooks run <hook>` rehearses a hook without committing or pushing:

```bash
npx hf hooks run pre-push --only=version-check
```

`hf push` runs the push steps, then `git push` with the arguments it was given. Git fixes what a push sends before the pre-push hook runs, so a step that commits, such as a version bump, belongs among the push steps.

The steps judge the working tree, so a push that sends a branch other than the one checked out is refused before anything runs:

```text
pre-push refused the push: it carries main at 1a2b3c4d5e6f, but the working tree holds feature at 9f8e7d6c5b4a, and the steps judge the working tree.
Not run: audit, version-check, checks.
To push main, push it from a checkout of it: git checkout main && git push
To push without the steps, leave them out with HF_HOOKS_SKIP or hooks.local.config.ts, or skip the hook with git push --no-verify; CI's version check judges the push either way.
```

Every step reads the lines Git wrote to the hook, so a step such as `git lfs pre-push` works unchanged.

## Change requests

When asked, `hf push` finds or opens the branch's change request (a pull or merge request) once the push succeeds:

```text
hf push: change request https://github.com/acme/app/pull/42
```

It opens one only for a push of the current branch to its own name, and leaves one already open as it is.

| Flag                  | What it does                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------ |
| `--change-request`    | Opens one for this push, whatever the settings say                                         |
| `--no-change-request` | Pushes and opens nothing, whatever the settings say                                        |
| `--base=<branch>`     | The branch the change is proposed to; the remote's default branch otherwise                |
| `--title=<text>`      | The title; the only commit's subject, or the oldest commit's, otherwise                    |
| `--body-file=<path>`  | The body, read from the file or from standard input for `-`; made of the commits otherwise |

The host is known from the remote's address. The token comes from the host's own variable or Git's credential helper, is sent only to that host and is never printed. [Open a pull request when you push](https://www.hyperfrontend.dev/docs/guides/open-a-pull-request-when-you-push/) covers tokens and self-hosted hosts. `hf watch` then follows the CI run of the pushed commit until it ends.

The settings live under [`changeRequests`](https://www.hyperfrontend.dev/docs/libraries/workspace/git-hooks/#api-HooksConfig-prop-changeRequests), beside the hooks:

```ts
import { defineHooks } from '@hyperfrontend/workspace/git-hooks'

export default defineHooks({
  changeRequests: {
    open: true,
    hosts: { 'code.example.com': { kind: 'forgejo' } },
    runState: { origin: 'https://runs.example.com', tenant: 'acme', host: 'github' },
  },
})
```

## Building on the parts

The commands are built from exported parts: [`loadHooks`](https://www.hyperfrontend.dev/docs/libraries/workspace/git-hooks/#api-loadHooks) reads both files, [`skipReason`](https://www.hyperfrontend.dev/docs/libraries/workspace/git-hooks/#api-skipReason) says what skips a step, and [`runHook`](https://www.hyperfrontend.dev/docs/libraries/workspace/git-hooks/#api-runHook) runs steps through a host you supply.
