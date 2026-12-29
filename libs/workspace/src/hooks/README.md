# hooks

Loads a workspace's TypeScript from source with a Node.js resolution hook for the path aliases of `tsconfig.base.json` and extensionless relative imports. It completes an extensionless import the way the compiler does.

Importing the entry installs the hook for the workspace above the working directory, so one flag is all a script needs:

```bash
node --import @hyperfrontend/workspace/hooks tools/scripts/report.ts
```

The command line installs the hook itself for the root it finds, which is how an executor or generator a workspace writes in TypeScript loads without any flag. [`installAliases`](https://www.hyperfrontend.dev/docs/libraries/workspace/hooks/#api-installAliases) adds another workspace root at run time, and [`installFrom`](https://www.hyperfrontend.dev/docs/libraries/workspace/hooks/#api-installFrom) finds the root above a directory first.

The hook imports nothing but Node's own modules, so it works before the aliases it installs exist.

## Source overrides

A workspace that installs a package can take it instead from the sources of a repository checked out beside it, so that an edit there shows in this workspace's type check and tests without a release. The clone says so in `hf.local.json` at the workspace root, a file of its own that no repository tracks:

```json
{
  "sourceOverrides": {
    "@acme/data": "../acme/libs/data"
  }
}
```

Each name maps to the directory that holds that package's `package.json`, relative to the workspace root or absolute. From then on the hook resolves the package and its entries to those sources in every process that loads it, the typecheck executor checks against them, and the test executor runs on them. The build is not among them: it packs the installed package.

- **Entries.** Where the directory lies in a workspace whose `tsconfig.base.json` aliases the package, those aliases name its entries. Otherwise the package's export map does, with each emitted file read as the TypeScript beside it.
- **The other repository's own imports.** A file inside that workspace resolves its imports through that workspace's aliases, as it does at home, so a package the overridden one imports comes from source with it. Outside it nothing but the packages named in the file changes: a neighbour the clone did not override stays the installed one.
- **Continuous integration.** Where the CI variable is set to anything but an empty text, `0` or `false`, the file is left unread and one line says so.
- **A file with a problem** (a directory that holds no manifest, another package, or a directory of this workspace) stops the process with the reason, so nothing runs on installed packages where the clone asked for sources.

The other repository is installed for itself: what its sources import from npm is found in its own installed modules, and its sources are checked under the compiler options of the project that imports them.
