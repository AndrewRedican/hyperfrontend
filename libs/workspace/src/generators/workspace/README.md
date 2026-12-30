# workspace

Writes the root configuration `hf` reads, from `hf.json` to the TypeScript and lint bases, into a repository that has none.

That is `hf.json` with target defaults naming the packaged executors, `tsconfig.base.json` with an empty alias map, a `lint.base.config.ts` registering the project rules, `.hfignore`, and a `.gitignore` when there is none. The root `package.json`, where there is one, becomes an ES module package (`"type": "module"`, which the configurations written need to load) and gains `@types/node` among its development dependencies on the major of the running Node.js, for the next `npm install` to fetch. It refuses to run where `hf.json` already exists.

A new repository, with no commit yet or nothing tracked but the root `package.json`, also gets a `.prettierrc` in the style the generators write code in. An existing repository keeps whatever prettier configuration it has, or prettier's defaults.

```bash
npx hf generate workspace
```

Every option, with its default, is listed under [`WorkspaceGeneratorOptions`](https://www.hyperfrontend.dev/docs/libraries/workspace/generators/workspace/#api-WorkspaceGeneratorOptions).

`--hooks` also runs the [`hooks`](https://www.hyperfrontend.dev/docs/libraries/workspace/generators/hooks/) generator, and `--prepare` adds the root prepare script that installs the hooks on every install. This is the one generator that runs where no `hf.json` exists yet; the working directory is the root.
