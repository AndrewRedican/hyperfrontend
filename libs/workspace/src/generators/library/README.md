# library

Creates a TypeScript library in the workspace, importable through its path alias, with its configurations, a README and an entry module whose spec loads it.

It writes its `package.json` and `project.json` (with the typecheck, test and build targets), its TypeScript, lint and test configurations, the alias in `tsconfig.base.json`, the README, and the entry module with its spec. With `--publishable`, the generator named make-publishable runs on it next.

```bash
npx hf generate library my-utils \
  --directory=libs --description="Shared helpers" --tags=type:util
npx hf generate library my-utils --publishable --formats=esm,cjs
```

Every option, with its default, is listed under [`LibraryGeneratorOptions`](https://www.hyperfrontend.dev/docs/libraries/workspace/generators/library/#api-LibraryGeneratorOptions).

The test configuration measures every source module, the entry included, against full coverage, and the spec it starts with loads the entry, so the tests pass as generated and code written into the entry is measured. A module that only re-exports has nothing to measure: name it in [`coverageExclude`](https://www.hyperfrontend.dev/docs/libraries/testing/runner/#api-TestConfig) once it is one.

The licence and the repository are stated once, in the root manifest: the build and the version flow read them from there.

It refuses a directory, project name, package name or alias that is already taken, and writes nothing; pass `--directory`, `--projectName` or `--packageName` to choose another.
