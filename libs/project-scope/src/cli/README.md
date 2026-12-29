# cli

The analyze, config, deps and tree commands behind one function: `run(argv)` parses the arguments, prints the result and returns the exit code.

The package declares no executable, so nothing named `project-scope` is installed. A tool that wants these commands in a terminal calls [`run`](https://www.hyperfrontend.dev/docs/libraries/project-scope/cli/#api-run) from a bin file of its own:

```typescript
import { run } from '@hyperfrontend/project-scope/cli'

process.exitCode = run(process.argv.slice(2)).exitCode
```

## Printing or returning

[`run`](https://www.hyperfrontend.dev/docs/libraries/project-scope/cli/#api-run) writes a command's output to standard output and its error to standard error, and returns the same text in its [`CommandResult`](https://www.hyperfrontend.dev/docs/libraries/project-scope/cli/#api-CommandResult). Help and version text is printed only. Code that wants the text without printing it calls the command's function instead: [`analyzeCommand`](https://www.hyperfrontend.dev/docs/libraries/project-scope/cli/#api-analyzeCommand), [`configCommand`](https://www.hyperfrontend.dev/docs/libraries/project-scope/cli/#api-configCommand), [`depsCommand`](https://www.hyperfrontend.dev/docs/libraries/project-scope/cli/#api-depsCommand) and [`treeCommand`](https://www.hyperfrontend.dev/docs/libraries/project-scope/cli/#api-treeCommand) take the parsed options and return the same result, printing nothing.

```typescript
import { depsCommand } from '@hyperfrontend/project-scope/cli'

const result = depsCommand({
  path: './my-project',
  type: 'production',
  format: 'json',
})
if (result.exitCode === 0 && result.output !== undefined) {
  const deps: Record<string, string> = JSON.parse(result.output).dependencies
  console.log(Object.keys(deps))
}
```

The exit code is 0 on success and 1 for an unknown command, a directory that does not exist, or a command that failed, whose message is in [`error`](https://www.hyperfrontend.dev/docs/libraries/project-scope/cli/#api-CommandResult-prop-error). An empty argument list prints the general help and returns 0.

## Commands

Each command takes the directory to read as its first argument, the current directory by default.

| Command     | Prints                                                                                                                       | Options                                                                                                                                                         |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `'analyze'` | The project type, workspace type, frameworks, build tools, test frameworks, entry points, config files and dependency counts | `--format` with `'text'`, `'json'` or `'yaml'`; `--depth basic` skips technology detection when classifying the project; `--include`, `--exclude`               |
| `'config'`  | The configuration files found, grouped by kind in text output                                                                | `--type` with one configuration type, such as `'tsconfig'` or `'eslint'`; `--show-contents`; `--format` with `'text'` or `'json'`                               |
| `'deps'`    | The dependencies the directory's `package.json` declares, by section                                                         | `--type` with `'production'`, `'development'`, `'peer'`, `'optional'` or `'all'` (the default); `--format` with `'text'` or `'json'`                            |
| `'tree'`    | The directory tree, leaving out hidden entries and what `.gitignore` lists                                                   | `--depth` (3 by default); `--ignore` with comma-separated patterns; `--dirs-only`; `--files-only`; `--size`; `--modified`; `--format` with `'text'` or `'json'` |

`--include` and `--exclude` take a comma-separated list of the analyses `'frameworks'`, `'buildTools'`, `'testing'`, `'entryPoints'`, `'configs'` and `'dependencies'`. The text output of the analyze command shortens long lists; the JSON output holds them all. `config --type` takes a single [`ConfigType`](https://www.hyperfrontend.dev/docs/libraries/project-scope/project/config/#api-ConfigType).

Every command also reads `--json`, the same as `--format json`, `--verbose`, which turns on the package's debug logging, and `--help`, which prints the command's own options. `--version` and `--help` work without a command.

Arguments are parsed leniently: an option a command does not know is ignored rather than refused, and a `--type` value that names no type finds nothing. A value written after an unknown option still counts as an argument, so `--unknown draft ./dir` reads draft as the directory.
