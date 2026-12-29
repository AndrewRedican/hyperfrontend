# tech

Detects the technologies a project uses: frontend, backend and legacy frameworks, build tools, test runners, type systems, linters and monorepo tools.

[`detectAll`](https://www.hyperfrontend.dev/docs/libraries/project-scope/tech/#api-detectAll) runs every detector against one directory and returns the results by category, each sorted by confidence. The sub-entries ([`/tech/frontend`](https://www.hyperfrontend.dev/docs/libraries/project-scope/tech/frontend/), [`/tech/backend`](https://www.hyperfrontend.dev/docs/libraries/project-scope/tech/backend/), [`/tech/build`](https://www.hyperfrontend.dev/docs/libraries/project-scope/tech/build/), [`/tech/testing`](https://www.hyperfrontend.dev/docs/libraries/project-scope/tech/testing/), [`/tech/types`](https://www.hyperfrontend.dev/docs/libraries/project-scope/tech/types/), [`/tech/linting`](https://www.hyperfrontend.dev/docs/libraries/project-scope/tech/linting/), [`/tech/legacy`](https://www.hyperfrontend.dev/docs/libraries/project-scope/tech/legacy/) and [`/tech/monorepo`](https://www.hyperfrontend.dev/docs/libraries/project-scope/tech/monorepo/)) hold the detectors of one category each, for a tool that needs only those.

```typescript
import { detectAll } from '@hyperfrontend/project-scope/tech'

const detections = detectAll('./my-project')
for (const framework of detections.frontendFrameworks) {
  console.log(`${framework.name} ${framework.version ?? ''} (${framework.confidence}%) ${framework.category}`)
}
console.log(detections.testingFrameworks.map((t) => `${t.name} (${t.type})`))
```

## What a detection rests on

A detector reads the project's own `package.json` and checks for the files its tool leaves behind; the type-system detectors also read `tsconfig.json` and a few source files. Nothing is run. Each signal adds to a confidence capped at 100, a declared dependency usually weighing most, and a monorepo tool's config file more: React alone in the dependencies scores 60, and `react-dom` and an `src/App.tsx` add to it. A detector that finds no signal returns `null`, so a result always rests on at least one. Every result lists the signals it rests on, each a `package.json` field, a config file, a lock file or a directory.

A detected version is the range the project declares with its operator removed (`^18.2.0` reads as `18.2.0`), not the version installed in `node_modules/`.

## Caching

[`detectAll`](https://www.hyperfrontend.dev/docs/libraries/project-scope/tech/#api-detectAll) caches its result per directory for 60 seconds, and framework identification, project-type detection and [`analyzeProject`](https://www.hyperfrontend.dev/docs/libraries/project-scope/#api-analyzeProject) read that cached result. Pass `{ skipCache: true }` for a fresh read, or call [`clearTechDetectionCache`](https://www.hyperfrontend.dev/docs/libraries/project-scope/tech/#api-clearTechDetectionCache) once the files change. The individual detectors do not cache.
