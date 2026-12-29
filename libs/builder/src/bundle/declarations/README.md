# declarations

Emit a library's `.d.ts` files with `tsc`, flatten them into the per-library layout consumers expect, and fail the build on broken cross-entry type references.

`generateDeclarations(context)` runs `tsc --emitDeclarationOnly --declaration --declarationMap` with the TypeScript the builder depends on, falling back to the workspace root's, and throws when the compiler fails. It runs the compiler's script on the current Node.js binary, without a shell, so it starts the same way on Windows.

When [`baseUrl`](https://www.typescriptlang.org/tsconfig/#baseUrl) points at the workspace root, tsc nests its output under the project's workspace path. [`flattenDeclarationPaths`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/declarations/#api-flattenDeclarationPaths) moves that tree back beside the bundles, keeping the internal folders an entry re-exports from.

Last, [`verifyEntryTypeRefs`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/declarations/#api-verifyEntryTypeRefs) reads every emitted entry `index.d.ts` back and fails the build on two shapes a consumer would otherwise meet only with [`skipLibCheck`](https://www.typescriptlang.org/tsconfig/#skipLibCheck) off: a cross-entry reference naming a symbol the target entry does not export ([`findDanglingEntryRefs`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/declarations/#api-findDanglingEntryRefs)), and a name re-exported around a cycle of entries, which TypeScript rejects as `TS2303 Circular definition of import alias` ([`findAliasCycles`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/declarations/#api-findAliasCycles)). The error names every hop, so the name can be re-exported from the entry that declares it alone.
