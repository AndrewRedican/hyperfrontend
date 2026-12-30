# service

Builds a service written on [`@hyperfrontend/server`](https://www.hyperfrontend.dev/docs/libraries/server/) into a directory that runs with `node` alone and refuses to boot beside bytes the build did not write.

The directory holds one CommonJS main with every package inlined, the manifest of its immutable section, its assets, and a release manifest that lists every file by size and SHA-256.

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

Every option, with its default, is listed under [`ServiceExecutorOptions`](https://www.hyperfrontend.dev/docs/libraries/workspace/executors/service/#api-ServiceExecutorOptions).

The entry is always `src/main.ts`, and a project also needs `service.config.ts`, the TypeScript configuration and a `package.json` that states a name and a version. [`hf generate service`](https://www.hyperfrontend.dev/docs/libraries/workspace/generators/service/) writes all of them.

## What it writes

```text
dist/apps/hello/
  main.cjs                 the bundle, executable
  service.manifest.json    the immutable section and its digest
  hf-release.json          every other file, with its size and SHA-256
  assets/notice.txt        each asset, at its path relative to src/
```

Nothing else: no `package.json` and no installed packages. Start it with `node dist/apps/hello/main.cjs`, so the platform's terminate signal reaches the process.

The build replaces only a previous build of the same service, and a failed build removes what it wrote. A built service checks its own directory at boot and refuses to start when a file was changed, added or removed, so data lives elsewhere.

## The immutable section

`service.config.ts` default-exports a plain object with one member, [`immutable`](https://www.hyperfrontend.dev/docs/libraries/workspace/executors/service/#api-ServiceConfig), holding the structural settings fixed when the service is built. It holds JSON values only. The file is read twice, by the build and by the service at boot, so it must give the same value every time: a section built from the clock or the environment gets another digest, and the service refuses to start.

```typescript
// service.config.ts
export default { immutable: { greeting: 'Hello', limits: { names: 3 } } }
```

### Other settings

`--config` builds the same sources with the settings of another file, such as another deployment's.

```bash
npx hf run hello:build --config=configs/hello.staging.ts --outputPath=dist/hello-staging
```

## Assets

In the built main every module has the main's URL, so form an asset's URL in a module directly in `src/` and import it everywhere else:

```typescript
// src/assets.ts
export const assetsUrl = new URL('./assets/', import.meta.url)

// src/routes/notice.ts
readFileSync(fileURLToPath(new URL('notice.txt', assetsUrl)), 'utf8')
```

The build refuses sources that would resolve differently once built: [`import.meta.url`](https://nodejs.org/api/esm.html#importmetaurl) in a module below `src/` or in `service.config.ts`, and [`import.meta.dirname`](https://nodejs.org/api/esm.html#importmetadirname) or [`import.meta.filename`](https://nodejs.org/api/esm.html#importmetafilename) anywhere. It sees a member read from [`import.meta`](https://nodejs.org/api/esm.html#importmeta) directly in the service's own files, not one handed to a variable or read in a workspace library.

## Limits

- Every package is inlined, so a native addon cannot be built in, and there is no source map.
- The build checks that the main reaches the runner, not that it always starts through it, so keep `src/main.ts` as generated.
- A service that imports a workspace library through a path alias needs [`rootDir`](https://www.typescriptlang.org/tsconfig/#rootDir) stated in `tsconfig.base.json`, which `hf generate workspace` writes.
- The release check catches a partial or changed deployment. It is not a defence against someone who can write to the directory.
