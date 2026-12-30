# How to ship a service as one sealed directory

You will build a service into one directory that starts with `node` and nothing installed beside it, carries the settings you fixed at build time inside it, and refuses to start when any file in it differs from what the build wrote. The directory you tested is then the only thing that can run: a partial copy, a file edited on the server, or settings that changed since the build stop the service at boot with a named cause, instead of serving.

The [`service`](/docs/libraries/workspace/executors/service) executor of [`@hyperfrontend/workspace`](/docs/libraries/workspace) does the build, and the runner of [`@hyperfrontend/server`](/docs/libraries/server) checks the directory each time the service starts. The steps use a service named `hello`; use your own name throughout.

The links marked "example" lead to the log service of this project, which is built and shipped this way.

## 1. Generate the service

```bash
npx hf generate service hello
```

[`hf generate service`](/docs/libraries/workspace/generators/service) writes the project under `apps/hello`, with a `build` target that names the executor, `@hyperfrontend/workspace:service`. Keep `src/main.ts` as it is written: the build checks that the main reaches the runner.

## 2. Put the settings fixed at build time in the immutable section

Replace `apps/hello/service.config.ts` with the settings that should never differ between two runs of one build:

```ts
/** The configuration the hello service is built with. */
export default { immutable: { greeting: 'Hello' } }
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/logs/service.config.ts#L10-L24)

The [`immutable`](/docs/libraries/workspace/executors/service#api-ServiceConfig) section holds JSON values only. The build reads the file and the running service reads it again, so it must give the same value both times: a value taken from the clock or the environment makes every build refuse to boot. Anything that changes per deployment, such as the port, stays in the service's environment.

`src/service.ts` already hands the section to the runner as [`immutable`](/docs/libraries/server#api-ServiceDefinition-prop-immutable). Read a setting from it where the service needs it. In the `hello` route, replace the hard-coded greeting:

```ts
hello: route('GET', '/hello/:name', (request) =>
  jsonResponse(200, { message: `${config.immutable.greeting}, ${request.params.name}` })
),
```

## 3. Address the files the service reads from one URL in `src/`

The built service is one file, and every module in it has that file's URL. Form the URL of your files once, in a module directly in `src/`, and import it wherever a file is read. Create `apps/hello/src/assets.ts`:

```ts
export const assetsUrl = new URL('./assets/', import.meta.url)
```

Put the files under `apps/hello/src/assets/`, here `notice.txt`, and read them through that URL. Add these imports to `src/service.ts`:

```ts
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { assetsUrl } from './assets'
```

and a route beside `hello` that serves the file:

```ts
notice: route('GET', '/notice', () =>
  jsonResponse(200, { notice: readFileSync(fileURLToPath(new URL('notice.txt', assetsUrl)), 'utf8').trim() })
),
```

Then name the files in the `build` target of `apps/hello/project.json`, as globs relative to `src/`:

```json
{
  "build": {
    "executor": "@hyperfrontend/workspace:service",
    "options": {
      "assets": ["assets/**"]
    }
  }
}
```

A module below `src/` that uses `import.meta.url` is refused by the build, with the file and line named, since its URL would change once built.

## 4. Build it

```bash
npx hf run hello:build
```

```text
built hello release=de4f0884… immutable=00c815ea…
```

`dist/apps/hello` now holds the whole service:

```text
dist/apps/hello/
  main.cjs                 the service and every package it imports
  service.manifest.json    the immutable section and its digest
  hf-release.json          every other file, with its size and SHA-256
  assets/notice.txt
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/logs/project.json#L15-L37)

The `release` digest names exactly these bytes. Built again from the same sources, the service gets the same digest.

## 5. Deploy the directory as it is

Copy `dist/apps/hello` to the server whole, and start it with Node.js directly, so the platform's stop signal reaches the process:

```bash
node hello/main.cjs
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/.railway/railway.ts#L323-L328)

```text
started port=8080 release=de4f0884…
```

The started line repeats the build's `release` digest, so the log says which build is running. The service checks its own directory before it starts, so keep anything it writes, such as a database, outside that directory.

## 6. Build another deployment's settings from the same sources

Where a deployment needs other fixed settings, such as staging, write them to a file of their own:

```ts
// configs/hello.staging.ts
export default { immutable: { greeting: 'Hi' } }
```

and build into a directory of their own with [`config`](/docs/libraries/workspace/executors/service#api-ServiceExecutorOptions) and `outputPath`:

```bash
npx hf run hello:build --config=configs/hello.staging.ts --outputPath=dist/hello-staging
```

The sources still import `service.config.ts`; the build seals the named file in its place, and the staging build answers `Hi, Ada` where the other answers `Hello, Ada`. To change a sealed setting, edit the file and build again.

## Check it worked

Copy the built directory somewhere with nothing installed, start it, and call it:

```bash
mkdir -p /tmp/host && cp -r dist/apps/hello /tmp/host/
cd /tmp/host
node hello/main.cjs &
curl localhost:8080/hello/Ada
curl localhost:8080/notice
kill %1
```

```text
{"message":"Hello, Ada"}
{"notice":"Maintenance on Sunday at 02:00 UTC."}
```

The started line's `release` matches the one the build printed. Then add a file the build did not write, and start it again:

```bash
echo '{}' > hello/data.json
node hello/main.cjs
echo "exit code $?"
```

```text
fatal cause=release
  - data.json is present but not listed.
exit code 78
```

The service never listened. An edited or missing file is refused the same way, naming the file, and an immutable section that is not the one the build sealed is refused as `fatal cause=immutable`. Exit code 78 is the one of the [three exit codes](/docs/libraries/server/architecture#exit-codes) that tells a supervisor to leave the service stopped until the deployment changes.
