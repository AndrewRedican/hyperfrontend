# application

Creates an application of the workspace, a project that is run and never imported, with its configurations, an entry module and a spec that passes on it.

It writes its `project.json` (stating the application kind, with the typecheck and test targets), a private ES module `package.json`, its TypeScript, lint and test configurations, and the entry module, `src/main.ts`, with its spec. With [`@hyperfrontend/testing`](https://www.hyperfrontend.dev/docs/libraries/testing/) installed, which its test configuration and spec import, the new project's type check, lint and tests succeed as written.

```bash
npx hf generate application web --description="The public site" --tags=type:app
npx hf generate application admin \
  --directory=apps/internal --projectName=app-admin
```

Every option, with its default, is listed under [`ApplicationGeneratorOptions`](https://www.hyperfrontend.dev/docs/libraries/workspace/generators/application/#api-ApplicationGeneratorOptions).

The kind is written into `project.json` whatever the directory, so an application created outside apps is still read as one. No alias is added to `tsconfig.base.json`: the module boundaries refuse an import of an application, so nothing needs a name to import it by.

It refuses a directory or project name that is already taken, and writes nothing; pass `--directory` or `--projectName` to choose another.
