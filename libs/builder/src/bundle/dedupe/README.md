# dedupe

Hoist first-party modules that several per-entry bundles inline into shared chunks, and rewrite each consuming entry to import them instead.

The chunks land in `_shared/<srcPath>/index.mjs` and `index.cjs`. This additive post-emit pass runs over the already-bundled [`esm`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-BuildConfig-prop-esm)/[`cjs`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-BuildConfig-prop-cjs) outputs only, leaving per-entry isolated bundling intact.

`hoistSharedFirstParty(...)` is the entry point. It only hoists copies that [`planHoists`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/dedupe/#api-planHoists) proves safe (structurally identical, every reference resolvable, initialization free of cycles), so the worst case is output identical to the input.

Ownership is bounded to modules reachable from the entry points' sources, so a test-only fixture can never own a name, and references are classified with scope in mind, so a parameter that shadows an owned name never becomes an import edge.
