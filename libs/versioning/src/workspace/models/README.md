# models

The shapes of a discovered workspace and its packages, with queries over the dependency graphs they carry.

A [`Project`](https://www.hyperfrontend.dev/docs/libraries/versioning/workspace/models/#api-Project) is one package: its name, version, paths, parsed `package.json`, changelog path, and the internal packages it depends on and is depended on by. It is publishable when it is not private and has both a name and a version. A [`Workspace`](https://www.hyperfrontend.dev/docs/libraries/versioning/workspace/models/#api-Workspace) holds the projects by name together with both directions of the dependency graph, so [`getDependents`](https://www.hyperfrontend.dev/docs/libraries/versioning/workspace/models/#api-getDependents) and [`getDependencies`](https://www.hyperfrontend.dev/docs/libraries/versioning/workspace/models/#api-getDependencies) answer without walking every `package.json` again.
