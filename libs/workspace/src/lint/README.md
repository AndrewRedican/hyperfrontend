# lint

The projects rule family for [`@hyperfrontend/linter`](https://www.hyperfrontend.dev/docs/libraries/linter/): four rules that read the workspace graph, and the readers a workspace's own rules share with them.

```ts
import { PROJECTS_FAMILY } from '@hyperfrontend/workspace/lint'

export default [
  { families: { projects: PROJECTS_FAMILY } },
  { files: ['**/*.ts'], rules: { 'projects/module-boundaries': ['error', { depConstraints: [] }] } },
  { files: ['**/package.json'], rules: { 'projects/dependency-checks': 'error' } },
  { files: ['**/project.json'], rules: { 'projects/command-lines': 'error' } },
  { files: ['**/schema.json'], rules: { 'projects/options-schema': 'error' } },
]
```

| Rule                         | Checks                                                                  |
| ---------------------------- | ----------------------------------------------------------------------- |
| `projects/module-boundaries` | Imports between projects: aliases, cycles, tags, buildable dependencies |
| `projects/dependency-checks` | A buildable project's manifest against what its files import            |
| `projects/command-lines`     | Shell lines of a project's targets for what `sh` and cmd.exe read apart |
| `projects/options-schema`    | An executor's or generator's schema against its module's options type   |

The readers resolve what a rule of your own needs about the file it lints: its workspace root and project ([`workspaceRootOf`](https://www.hyperfrontend.dev/docs/libraries/workspace/lint/#api-workspaceRootOf), [`projectRootOf`](https://www.hyperfrontend.dev/docs/libraries/workspace/lint/#api-projectRootOf)), project file and manifest ([`readProjectFile`](https://www.hyperfrontend.dev/docs/libraries/workspace/lint/#api-readProjectFile), [`readPackageFile`](https://www.hyperfrontend.dev/docs/libraries/workspace/lint/#api-readPackageFile)), a target as a task runs it ([`readResolvedTarget`](https://www.hyperfrontend.dev/docs/libraries/workspace/lint/#api-readResolvedTarget)), the aliases of `tsconfig.base.json` ([`pathAliases`](https://www.hyperfrontend.dev/docs/libraries/workspace/lint/#api-pathAliases)) and a module's exports ([`moduleExports`](https://www.hyperfrontend.dev/docs/libraries/workspace/lint/#api-moduleExports)).

module-boundaries and dependency-checks take the options, messages and fixes of Nx's ESLint plugin (see [licenses/nx.txt](https://github.com/AndrewRedican/hyperfrontend/blob/main/tools/lint/licenses/nx.txt)) and reach its verdicts while loading nothing from Nx. Every rule reads the project graph Nx would build, from the files Git tracks, once per lint process: the files on disk, not unsaved editor buffers.

## module-boundaries

Reports an import that:

- reaches another project by a relative or absolute path instead of its alias, with a fix where the imported names can be traced;
- names its own project's alias, with a fix that rewrites it to a relative path;
- closes a cycle between projects, or imports an application or a service;
- statically imports a library the project loads lazily elsewhere;
- from a buildable library, names a library without a build target ([`enforceBuildableLibDependency`](https://www.hyperfrontend.dev/docs/libraries/workspace/lint/#api-ModuleBoundariesOptions-prop-enforceBuildableLibDependency));
- reaches a project whose tags the [`depConstraints`](https://www.hyperfrontend.dev/docs/libraries/workspace/lint/#api-ModuleBoundariesOptions-prop-depConstraints) do not allow ([`sourceTag`](https://www.hyperfrontend.dev/docs/libraries/workspace/lint/#api-DependencyConstraint-prop-sourceTag) with [`onlyDependOnLibsWithTags`](https://www.hyperfrontend.dev/docs/libraries/workspace/lint/#api-DependencyConstraint-prop-onlyDependOnLibsWithTags)).

Options: the two above, and [`allow`](https://www.hyperfrontend.dev/docs/libraries/workspace/lint/#api-ModuleBoundariesOptions-prop-allow), the specifiers never reported.

## dependency-checks

For a project with a build target, compares the dependency sections of its `package.json` with the packages its build's inputs import, at the installed versions. It reports and fixes missing packages, packages nothing imports, and ranges the installed version does not satisfy.

Options: [`ignoredDependencies`](https://www.hyperfrontend.dev/docs/libraries/workspace/lint/#api-DependencyChecksOptions-prop-ignoredDependencies) and [`ignoredFiles`](https://www.hyperfrontend.dev/docs/libraries/workspace/lint/#api-DependencyChecksOptions-prop-ignoredFiles). List there a package the build bundles rather than installs, and files whose imports the published package never runs.

## command-lines

The runner starts a shell target's lines through the platform shell: `sh` on Linux and macOS, cmd.exe on Windows. Every command line of a `project.json` target is checked for what the two shells read differently:

| Message     | Reported when                                                                                  |
| ----------- | ---------------------------------------------------------------------------------------------- |
| singleQuote | A `'` outside double quotes: cmd.exe passes it through as part of the argument                 |
| envPrefix   | The line starts with `NAME=value`, which cmd.exe does not read as an assignment                |
| variable    | A `$NAME`, `${NAME}`, `$(…)` or `%NAME%`, which only one shell expands, quoted or not          |
| separator   | A `;` or a lone `&` outside double quotes; `&&`, `\|\|`, `\|` and `2>&1` mean the same in both |
| glob        | A `*` or `?` outside double quotes, which only `sh` expands                                    |
| backslash   | A `\` outside double quotes, which `sh` reads as an escape                                     |

Nothing is fixed: the replacement, such as moving a variable into the target's env, is a judgement.

Options: [`include`](https://www.hyperfrontend.dev/docs/libraries/workspace/lint/#api-CommandLinesOptions-prop-include), the [`Selector`](https://www.hyperfrontend.dev/docs/libraries/workspace/lint/#api-Selector) entries of the projects to check; every publishable library by default. Select the projects whose targets run on Windows as well as Linux or macOS.

## options-schema

A `schema.json` an executors or generators manifest names is generated from its module's options type:

| In the options type  | In the schema                                                     |
| -------------------- | ----------------------------------------------------------------- |
| A member's type      | Its JSON type, nested shapes and enumerations included            |
| An optional member   | Not required                                                      |
| The member's comment | Its description                                                   |
| `@default <literal>` | Its default, the value the runner fills in                        |
| `@positional <n>`    | Its position among the arguments of `hf generate`, counted from 1 |

```ts
export interface PublishOptions {
  /**
   * The dist-tag the version is published under.
   *
   * @default 'latest'
   */
  tag?: string
}
```

The rule reports where the file departs from that schema; its fix rewrites the file unless a tag is unreadable.
