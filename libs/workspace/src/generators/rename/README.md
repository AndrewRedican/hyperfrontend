# rename

Renames a project of the workspace and carries the new name into everything that refers to it, from its manifests and alias to the projects that test it.

That covers both manifests, the alias in `tsconfig.base.json`, the configurations of the other projects and of `hf.json`, its own README and module headers, and the projects that test the library (their names, descriptions and the tarball they pin).

```bash
npx hf generate rename my-utils shared-utils
npx hf generate rename my-utils shared-utils --packageName=@acme/shared
```

Every option, with its default, is listed under [`RenameGeneratorOptions`](https://www.hyperfrontend.dev/docs/libraries/workspace/generators/rename/#api-RenameGeneratorOptions).

In other projects' configurations, the project is renamed where it is an implicit dependency, a task run first, or an input. A command a target runs is free text, so a task it names by hand is renamed by hand.

A name, package name or alias already taken is refused, and nothing is written. Sources that import the package are not rewritten; the [module-boundaries](https://www.hyperfrontend.dev/docs/libraries/workspace/lint/#module-boundaries) rule reports and fixes them.
