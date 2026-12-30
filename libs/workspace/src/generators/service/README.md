# service

Creates a service on [`@hyperfrontend/server`](https://www.hyperfrontend.dev/docs/libraries/server/), a workspace project that is built, run and deployed and never imported, with a spec that drives it whole.

It writes its `project.json` (stating the service kind, with the build, dev, typecheck and test targets), a private ES module `package.json` that depends on the kernel, its TypeScript, lint and test configurations, a `service.config.ts`, the service itself in `src/service.ts` with its spec, and an entry module, `src/main.ts`, that runs it. With [`@hyperfrontend/testing`](https://www.hyperfrontend.dev/docs/libraries/testing/) installed, which its test configuration and spec import, the new project's type check, lint and tests succeed as written.

```bash
npx hf generate service api --description="The public API" --tags=type:service
npx hf generate service jobs --directory=services --projectName=service-jobs
npx hf generate service ticker --schedule
```

Every option, with its default, is listed under [`ServiceGeneratorOptions`](https://www.hyperfrontend.dev/docs/libraries/workspace/generators/service/#api-ServiceGeneratorOptions).

The [`immutable`](https://www.hyperfrontend.dev/docs/libraries/workspace/executors/service/#api-ServiceConfig) section of `service.config.ts` holds the settings fixed at build time; the [service executor](https://www.hyperfrontend.dev/docs/libraries/workspace/executors/service/#the-immutable-section) explains why it must compute nothing from the clock or the environment.

`src/service.ts` reads PORT and HOST, and defines a health probe at `/healthz` and one route, `GET /hello/:name`. Its spec runs the definition through the runner on a port the operating system picks. `src/main.ts` only hands the definition to the runner.

With `--schedule`, the service also runs a turn, in `src/turn.ts`, once at start and again after every interval. The interval is read from a variable named after the service (TICKER_EVERY for a service named ticker, one minute unless set). A readiness probe at `/readyz` holds once a turn has completed, and the spec drives the turns on a clock it advances by hand. A stop closes the schedule and then the listener, so the runner's [`stopTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/server/#api-ServiceDefinition-prop-stopTimeoutMs) must cover both a turn's unwinding and the listener's grace.

The service depends on the version of [`@hyperfrontend/server`](https://www.hyperfrontend.dev/docs/libraries/server/) the workspace provides, which must be 0.2.0 or later, or 0.3.0 or later with `--schedule`; otherwise nothing is written. Like an application, a service gets no alias, and the module boundaries refuse an import of it.

## Building and running

```bash
npx hf run api:dev
npx hf run api:build
node dist/apps/api/main.cjs
```

The dev target runs the service from its sources, with no build. The build target writes one directory that runs with `node` alone, described under the [service executor](https://www.hyperfrontend.dev/docs/libraries/workspace/executors/service/#what-it-writes).

## Deploying

The generator writes no deploy target and the package ships no deploy executor. To deploy with `hf`, give the project a target of its own that runs the platform's command:

```json
{
  "targets": {
    "deploy": { "command": "node scripts/deploy.mjs api" }
  }
}
```

`hf run api:deploy` runs nothing before it, so build first where the command publishes a build.
