# make-publishable

Gives a workspace library what a published package needs: the build and release targets, the manifest fields a registry asks for, a README and an e2e project.

The build target covers the chosen formats, the release targets are publish, version and version-check, the README says how to install the package, and the e2e project has one suite per format that installs the packed tarball into a consumer outside the workspace.

```bash
npx hf generate make-publishable my-utils
npx hf generate make-publishable my-utils \
  --formats=esm,cjs,iife,umd --globalName=AcmeMyUtils
```

Every option, with its default, is listed under [`MakePublishableGeneratorOptions`](https://www.hyperfrontend.dev/docs/libraries/workspace/generators/make-publishable/#api-MakePublishableGeneratorOptions).

A target the project already configures is kept, and the build target gains the formats it lacks. The README replaces only the one the library generator wrote, while nobody has edited it. The browser suites of the e2e project need jsdom installed beside [`@hyperfrontend/testing`](https://www.hyperfrontend.dev/docs/libraries/testing/); the generator prints the command when it is missing.
