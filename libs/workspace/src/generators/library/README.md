# library

Creates a TypeScript library in the workspace, importable through its path alias, with its configurations, a README and an entry module whose spec loads it. It writes its `package.json` and `project.json` (with the typecheck, test and build targets), its TypeScript, lint and test configurations, the alias in `tsconfig.base.json`, the README, and the entry module with its spec. With `--publishable`, the generator named make-publishable runs on it next.

```bash
npx hf generate library my-utils \
  --directory=libs --description="Shared helpers" --tags=type:util
npx hf generate library my-utils --publishable --formats=esm,cjs
```

| Option          | What it sets                                                                                                        |
| --------------- | ------------------------------------------------------------------------------------------------------------------- |
| `--name`        | The library's name, which names its directory and, with the scope, its package (also the first positional argument) |
| `--directory`   | The directory it is created under; defaults to libs                                                                 |
| `--scope`       | The npm scope; defaults to the scope of the root manifest's name, or none                                           |
| `--projectName` | The project name tasks address; defaults to the library's name                                                      |
| `--packageName` | The package name; defaults to the name under the scope                                                              |
| `--description` | The description written to both manifests                                                                           |
| `--tags`        | The tags the module boundaries read, comma-separated                                                                |
| `--publishable` | Runs make-publishable on the new library                                                                            |
| `--keywords`    | npm keywords, used with `--publishable`                                                                             |
| `--formats`     | The bundle formats, used with `--publishable`                                                                       |
| `--skipFormat`  | Leave the written files unformatted                                                                                 |

The test configuration measures every source module, the entry included, against full coverage, and the spec it starts with loads the entry, so the tests pass as generated and code written into the entry is measured. A module that only re-exports has nothing to measure: name it in [`coverageExclude`](https://www.hyperfrontend.dev/docs/libraries/testing/runner/#api-TestConfig) once it is one.

The licence comes from the root manifest. The manifest states no repository: the build writes the root manifest's, with the library's directory, into the package it publishes, so a package published from the library carries both. The version flow links the changelog it writes to the root manifest's repository too, so the root is the one place either is stated.

The README names the package and what it is for. A library is private until it is made publishable, so its README says nothing of installing it; make-publishable replaces a README nobody has edited with one that does, whether or not formatting has rewritten its description since.

Any description is accepted: where it is written into the comment that heads the entry module, the two characters that would end the comment are written apart, a word that opens a line with `@`, which the comment would read as a tag, is wrapped in backticks, and each further line starts as a line of the comment does. A package name that holds a quote, a backslash, a control character or those two characters is refused, since the comments it is written into could not carry it.

It refuses to run where the library's directory already exists or another project already holds its project name, so nothing is written over; pass `--directory` or `--projectName` to place it beside what is there. It also refuses a package name another project's package states or `tsconfig.base.json` already holds an alias under, so no alias is written over; pass `--packageName` to choose another.
