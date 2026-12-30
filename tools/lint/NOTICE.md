# Notice

The workspace's own `workspace/` rules were written for this workspace and run on `@hyperfrontend/linter`, whose notice covers the packaged rule families.

The `projects` family, which the lint configuration registers, ships in `@hyperfrontend/workspace` (`libs/workspace/src/lint`). Its rules reimplement checks of Nx's ESLint plugin, and many of their spec cases, messages, options and fixes were adapted from Nx's test suites. The licence text is kept under `licenses/` beside this file, where that package's documentation links:

- Nx (MIT, Narwhal Technologies Inc.): [licenses/nx.txt](licenses/nx.txt)
