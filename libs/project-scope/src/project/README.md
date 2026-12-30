# project

Find a project's root and its configuration files, read its package.json, and walk its file tree to analyze how the project is laid out.

Everything here reads files and nothing runs them: a JavaScript or TypeScript configuration file is returned as text, never executed. This entry re-exports [config detection](https://www.hyperfrontend.dev/docs/libraries/project-scope/project/config/), [manifest reading](https://www.hyperfrontend.dev/docs/libraries/project-scope/project/package/), [root finding](https://www.hyperfrontend.dev/docs/libraries/project-scope/project/root/) and [traversal](https://www.hyperfrontend.dev/docs/libraries/project-scope/project/traversal/), whose pages hold the details.

```typescript
import { detectConfigs, findProjectRoot, readPackageJsonIfExists } from '@hyperfrontend/project-scope/project'

const root = findProjectRoot('./libs/my-lib/src/utils/helper.ts')
if (root !== null) {
  const manifest = readPackageJsonIfExists(root)
  const configs = detectConfigs(root, ['tsconfig', 'eslint'])
  console.log(
    manifest?.name,
    configs.map((config) => config.path)
  )
}
```

Config detection [caches its results](https://www.hyperfrontend.dev/docs/libraries/project-scope/architecture/#caching); manifest reading, root finding and traversal read the disk on every call.
