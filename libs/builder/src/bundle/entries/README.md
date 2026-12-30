# entries

Find a library's entry points in its source folder, filter them by the build config's entry and exclude patterns, and group them by the platform they target.

Every directory under `src/` that holds an `index.ts`, down to three levels deep, is an entry, and its path becomes the subpath: `src/browser/v1/index.ts` is `./browser/v1`. Discovery decides what is built; the source `package.json` `exports` decides what is published (only the root when it declares none), and an export it declares that no entry produced fails the build. An entry under `src/browser/` or `src/node/` carries that platform as a hint, which [`getEntriesByPlatform`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/entries/#api-getEntriesByPlatform) and [`getSharedEntries`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/entries/#api-getSharedEntries) split on.

Each format picks from the discovered list with its own [`entry`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-FormatEntryConfig-prop-entry) and [`exclude`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-FormatEntryConfig-prop-exclude) patterns, exact subpaths or globs. An IIFE or UMD bundle takes exactly one entry: the root, unless its [`entry`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-FormatEntryConfig-prop-entry) names another.
