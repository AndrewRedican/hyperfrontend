# hooks

Installs the Git hooks a workspace configures in `hooks.config.ts` into the clone, as one POSIX `sh` stub for each hook that has steps. Each stub is written into the repository's hooks directory and starts `hf hooks run <hook>`. A workspace without a configuration gets a first one, with a format step before a commit and the affected checks before a push, and `.gitignore` gains the lines that keep a clone's `hooks.local.config.ts` and `hf.local.json` out of the repository, and the `.hf` directory the engine writes its graph state and logs to.

```bash
npx hf generate hooks
```

| Option         | What it sets                                                       |
| -------------- | ------------------------------------------------------------------ |
| `--force`      | Replace a hook file that neither this generator nor Lefthook wrote |
| `--skipFormat` | Leave the first configuration unformatted                          |

Running it again is how a change to the configured hooks reaches the clone: it rewrites its own stubs, takes the place of Lefthook's, and removes the stubs of hooks that no longer have steps. A repository installs its hooks on every install by naming the generator in the prepare script of its root manifest; where the CI variable is set or there is no repository it writes nothing and succeeds, so the script is harmless in a deploy build.

It writes nothing, and says why, where the workspace is not the root of its repository or Git reads the hooks from a directory outside the workspace. The steps, the skips and the commands are described under [`/git-hooks`](https://www.hyperfrontend.dev/docs/libraries/workspace/git-hooks/).
