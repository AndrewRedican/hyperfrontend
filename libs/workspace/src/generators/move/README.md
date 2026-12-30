# move

Relocates a project under another directory and brings its names, aliases and references along.

By default the project and package take the new directory's name; the e2e projects that test the library are renamed with it and stay where they are.

```bash
npx hf generate move my-utils --destination=libs/utils
npx hf generate move my-utils \
  --destination=packages --newName=utils --updateName=false
```

Every option, with its default, is listed under [`MoveGeneratorOptions`](https://www.hyperfrontend.dev/docs/libraries/workspace/generators/move/#api-MoveGeneratorOptions).

When the names follow, the configurations that refer to the project are updated as the [rename](https://www.hyperfrontend.dev/docs/libraries/workspace/generators/rename/) generator updates them. A destination that exists or lies inside the project, or a name already taken, is refused, and nothing is written.
