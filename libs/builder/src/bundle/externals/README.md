# externals

Decide which packages a bundle leaves external, and fail an IIFE or UMD build that names an external without a global.

An ESM or CJS bundle leaves the package's dependencies and peer dependencies external, plus any names you add. Peers stay external whatever else is set; workspace packages are inlined when [`bundleWorkspaceDeps`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/externals/#api-ResolveExternalsOptions-prop-bundleWorkspaceDeps) is on, and packages bundled into `_dependencies/` are imported from those copies instead. An IIFE or UMD bundle inlines everything except the externals it lists, and each of those needs a global name.
