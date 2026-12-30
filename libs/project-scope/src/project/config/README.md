# config

Configuration-file detection and parsing for the common config formats encountered in JavaScript/TypeScript projects.

[`detectConfigs`](https://www.hyperfrontend.dev/docs/libraries/project-scope/project/config/#api-detectConfigs) looks for the files of every [`ConfigType`](https://www.hyperfrontend.dev/docs/libraries/project-scope/project/config/#api-ConfigType), from manifests and TypeScript configurations to bundler, test runner, linter and `.env` files, or only of the types it is given. A type that names no entry finds nothing rather than failing. Results are cached for 30 seconds; pass [`skipCache`](https://www.hyperfrontend.dev/docs/libraries/project-scope/project/config/#api-DetectConfigOptions-prop-skipCache) for a fresh read.

[`findConfigFile`](https://www.hyperfrontend.dev/docs/libraries/project-scope/project/config/#api-findConfigFile) takes a root and one type and returns the full path of the first of the type's file names that exists at that root, trying fixed names before patterns such as `.env.*`, without searching below it. [`CONFIG_PATTERNS`](https://www.hyperfrontend.dev/docs/libraries/project-scope/project/config/#api-CONFIG_PATTERNS) is the table both read, exported to look up a type's file names and format.

[`parseConfig`](https://www.hyperfrontend.dev/docs/libraries/project-scope/project/config/#api-parseConfig) parses JSON, JSON with comments, YAML, INI and dotenv files into data, taking the format from the file's extension, so `.eslintrc.yml` parses as YAML. A JavaScript or TypeScript configuration comes back as its source text in [`raw`](https://www.hyperfrontend.dev/docs/libraries/project-scope/project/config/#api-ParsedConfig-prop-raw): the file is never executed, so a value it computes at load time is not available.
