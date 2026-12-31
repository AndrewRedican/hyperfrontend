---
name: library-package-config
description: Configure package.json and project.json for hyperfrontend libraries. Use when setting up library configuration, adding entry points, configuring build targets, or fixing lint errors about missing fields.
---

# Library Package Config

Generators create compliant configs (the `library` generator writes `package.json` and `project.json` in code, the other files from templates). Manual edits must pass these lint rules.

---

## Lint Rules

| Rule                          | Enforces                                                                                                                |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `lib-project-metadata`        | `name` starts with `lib-`, has tags                                                                                     |
| `lib-project-version-targets` | Publishable has `version` + `version-check` targets                                                                     |
| `lib-project-bundle-config`   | IIFE/UMD have both `entry` + `globalName`                                                                               |
| `lib-project-compatibility`   | Publishable libs declare metadata.compatibility with legal environments and operating systems the pipeline runs them on |
| `lib-isomorphic-entries`      | `metadata.isomorphic` groups are well formed; every entry point below a group's roots has its mirror on each platform   |
| `lib-isomorphic-exports`      | Mirrors export the same names, each type declared once; `src/isomorphic-types.spec.ts` proves each value's type is one  |
| `lib-isomorphic-docs`         | Every platform's declaration of an isomorphic export carries the same JSDoc                                             |
| `lib-project-readme-media`    | `namedInputs.readmeMedia` lists the media records the build reads for the README: the banner's and each region's scene  |
| `lib-pkg-fields`              | name, description, license, sideEffects, engines, keywords                                                              |
| `lib-pkg-inherited-fields`    | No `repository`, `bugs`, `homepage` or `author`: the build writes them from the root manifest, adding `directory`       |
| `lib-pkg-no-main`             | No `main` field — use `exports`                                                                                         |
| `lib-pkg-exports-js-only`     | Export paths use `.js` not `.ts`                                                                                        |
| `lib-pkg-exports-exist`       | Export paths point to existing files                                                                                    |
| `lib-pkg-package-json-export` | Exports include `"./package.json"`                                                                                      |
| `lib-tsconfig-paths`          | Every export has tsconfig.base.json path mapping                                                                        |
| `no-unwanted-barrel-files`    | `index.ts` only at declared entry points                                                                                |
| `lib-readme-structure`        | README has required sections/badges                                                                                     |
| `root-readme-packages`        | Root README lists library in packages table                                                                             |
| `docs-site-library-docs`      | docs-site has page routes for library markdown                                                                          |

`engines.node` is not free text: `NODE_SUPPORT.md` at the repository root states the policy, and `npx hf run tool-pipeline:node-support` holds every manifest to it before a push and in CI. A package that declares a command, imports a `node:` built-in, or depends on a package that does declares the floor of the oldest Node.js line still maintained (the generators' default); a package that imports nothing of Node.js keeps the floor it has. A changed floor means regenerating the document with `--write` and re-recording the package's runtime strip.

---

## Adding Entry Points

```json
// package.json exports
{
  ".": "./src/index.js",
  "./browser": "./src/browser/index.js",
  "./package.json": "./package.json"
}
```

```json
// tsconfig.base.json paths (grouped by package)
{
  "@hyperfrontend/<name>": ["libs/<name>/src/index.ts"],
  "@hyperfrontend/<name>/browser": ["libs/<name>/src/browser/index.ts"]
}
```

Each entry point `index.ts` requires a `@module` JSDoc header — see `lib-require-module-header`.

### Isomorphic entry points

A library offering one API through a separate implementation per runtime declares the platforms in `project.json`:

```json
{ "metadata": { "isomorphic": [{ "browser": "./browser", "node": "./node" }] } }
```

- Runtimes are `browser`, `node` and `webWorker`. Roots are sibling export keys.
- Every export at or below one root needs its mirror at the same place below every other root, at any depth: `./browser/channel` needs `./node/channel`.
- The docs site documents the pair once, under the shared subpath (`./channel`; `.` for the roots). No entry point may take that key.
- A type is declared once, in shared code, and re-exported by each platform. A value may be declared per platform, with the same name and the same JSDoc. Platform-specific facts go in the entry module's `@module` header.
- Create an empty `src/isomorphic-types.spec.ts`, then run `node tools/lint/bin/lint.ts <library> --fix` to write the type proof. Run it again whenever a mirrored value is added or renamed.
- Behaviour the types cannot prove, such as equal outputs and equal errors, belongs in a spec that runs both platforms, like `libs/cryptography/src/isomorphic-contract.spec.ts`.

The rule docs under `tools/lint/docs/rules/lib-isomorphic-*.md` hold the details.

---

## Module Headers

The description above `@module` is what a reader sees beside the module in the generated API docs. It answers one question: **what capability or responsibility does this module expose?**

- One or two sentences, **200 characters maximum** (the description only; tags are not counted).
- Name the capability, not the implementation. No walkthroughs, no bullet lists, no miniature README.
- Say something the path does not. "Nx `serve` executor entry point" for `.../nx/executors/serve` is not a description.
- Detail belongs where a reader goes looking for it: the package README, the entry point's own README, or the JSDoc on the symbols themselves.

```typescript
// ❌ restates the path
/**
 * Nx `serve` executor entry point.
 *
 * @module @hyperfrontend/features/nx/executors/serve
 */

// ❌ explains how it works
/**
 * Dev server, debug UI, and production static server for feature apps.
 *
 * Serves each app's compiled output on its own port and hosts the in-browser
 * debug UI (display-mode, resize, message-log, and security controls) at the
 * root of a control server. The same static core also powers `hf serve`, ...
 *
 * @module @hyperfrontend/features/server
 */

// ✅ names the capability
/**
 * Serves feature apps: one static server per app, the in-browser debug UI that
 * drives them, and the production static server behind `hf serve`.
 *
 * @module @hyperfrontend/features/server
 */
```

`lib-require-module-header` enforces the mechanical part: a description exists, it fits the ceiling, it clears the floor, and it carries words the module path does not. It cannot judge whether a sentence is worth reading — that part is yours.

---

## Scope Tags

| Tag              | `private: true` | Has build/publish targets | Documented on the site |
| ---------------- | --------------- | ------------------------- | ---------------------- |
| `scope:public`   | ✗               | ✓                         | ✓                      |
| `scope:reserved` | ✓               | ✗ (a library)             | ✗                      |
| `scope:internal` | ✓               | ✗                         | ✗                      |

`scope:reserved` marks a library that holds its package name for a later release. `workspace/project-publication` keeps the tag in step with `private` and the targets. `workspace/docs-site-libraries` keeps the docs site to the `scope:public` libraries. A project's description lives in its `package.json` alone, and `workspace/project-description` removes a copy in `project.json`.
