# workspace

Writes the root configuration `hf` reads, from `hf.json` to the TypeScript and lint bases, into a repository that has none. That is `hf.json` with target defaults naming the packaged executors, `tsconfig.base.json` with an empty alias map, a `lint.base.config.ts` registering the project rules, `.hfignore`, and a `.gitignore` when there is none. The root `package.json`, where there is one, becomes an ES module package (`"type": "module"`, which the configurations written need to load) and gains `@types/node` among its development dependencies on the major of the running Node.js, for the next `npm install` to fetch. It refuses to run where `hf.json` already exists.

A repository without a `.gitignore`, with no commit yet or nothing in the workspace tracked but the root `package.json`, is one whose setup the generator creates, and it also gets a `.prettierrc` in the style the generators write code in: single quotes, no semicolons, lines up to 140 characters. The format step of the hooks then keeps code written that way as it is.

None is written where prettier already reads a configuration: a file at the root, a field of `package.json` or `package.yaml` that names prettier, or, for a workspace below the root of its repository, either of those in a directory up to that root. A repository that has a `.gitignore`, or code committed before the workspace was set up, but no prettier configuration is formatted by prettier's defaults, as it was before.

```bash
npx hf generate workspace
```

| Option         | What it sets                                                                                                                                                                                                      |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--hooks`      | Also write a first `hooks.config.ts`, ignore the clone's local file and install the Git hook stubs                                                                                                                |
| `--prepare`    | With `--hooks`, add the root [`prepare`](https://www.hyperfrontend.dev/docs/libraries/workspace/generators/workspace/#api-WorkspaceGeneratorOptions-prop-prepare) script that installs the hooks on every install |
| `--skipFormat` | Leave the written files unformatted                                                                                                                                                                               |

With `--hooks` it does what the [`hooks`](https://www.hyperfrontend.dev/docs/libraries/workspace/generators/hooks/) generator does in a workspace that has no configuration. It adds no script to the root manifest unless `--prepare` asks for one, so installing the repository runs nothing the repository did not ask for.

This is the one generator that runs where no `hf.json` exists yet; the working directory is the root.
