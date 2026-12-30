# lib-readme-dependency-claims

Report a claim of no dependencies in a publishable library that installs some.

## Rule Details

"Zero dependencies" is a promise about what installing a package brings with it. The rule works out
what the published manifest declares, the way the build writes it:

- the source manifest's `dependencies`,
- less the workspace's own packages, which the build inlines unless a format sets
  `bundleWorkspaceDeps: false`,
- less the third-party packages a format bundles under `bundleAllDeps`, apart from those it
  excludes, a peer and `typescript`,
- with every peer that is not optional.

When that leaves any package, the rule reports each claim of having none in the library's Markdown,
its changelog aside: "zero dependencies", "no runtime dependencies", "dependency-free", "without
external dependencies", "installs no dependencies", "Dependencies: none", a paragraph opening with
"None" under a `Dependencies` heading, and a table row that answers `Dependencies` with `None`. A
phrase written in inline code is quoted, not claimed. The message names what the package installs.

The rule cannot tell which package a sentence is about: a claim about something the library
produces, such as a bundle it emits, reads the same. Name that artefact in the sentence, so the
reader cannot take the claim for the package's.

The rule does not fix.

### Why?

- **Readers rely on it.** A team that picks a package for having no dependencies finds the claim
  false at install.
- **The build decides.** Whether a dependency is bundled or installed depends on the build options,
  which a writer may not check.

## Options

None.

## Examples

### ❌ Incorrect

```markdown
- **Zero dependencies**: self-contained encoding operations
```

**Error**: ``"Zero dependencies" says the package has no dependencies, but installing it installs `tslib`. Say what it depends on, or remove the claim.``

### ✅ Correct

```markdown
- **One runtime dependency**: `tslib`, for the helpers the compiled code calls
```

## When Not To Use It

When a library's documentation makes no promise about its dependencies.
