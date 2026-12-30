# script

Bundle a bin's source into one executable script per declared format, with a shebang, a footer that starts its runner, and mode `0o755`.

The source is `src/bin/<name>.ts`, and its runner export (the default export unless [`runner`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-BinConfig-prop-runner) names another) is called with `{ argv, cwd, stderr, stdout }` and resolves to the exit code; a rejection prints its message and exits `1`. [`bootstrap`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-BinConfig-prop-bootstrap) replaces that footer with your own.

The file name depends on the formats declared together: `<name>.mjs` for ESM, `<name>.js` when CJS is the only format, and `<name>.cjs` when CJS sits beside ESM.
