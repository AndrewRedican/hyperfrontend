# lib-project-readme-media

Hold a publishable library's `readmeMedia` named input to the media records its build reads.

## Rule Details

The build of a publishable library writes the readme the registry shows. It replaces the title with the package banner and every marked region with the visual it names, and to size each one it reads the record the recorder left beside the asset, under `assets/media/<scene>/`. Those records are inputs of the build: recording a scene again changes what the build writes.

The `build` target in `hf.json` names the input `readmeMedia`, which is empty there. Each library fills it in its own `project.json` with the records of the scenes it reads:

```json
{
  "namedInputs": {
    "readmeMedia": ["{workspaceRoot}/assets/media/banner-logging/*.json", "{workspaceRoot}/assets/media/runtimes-logging/*.json"]
  }
}
```

So a record selects the builds that read it and no other. A list kept by hand drifts the day a README gains a region, and a record left out of it is a change the build no longer notices. This rule computes the list the way the build finds its media and reports a `project.json` that says anything else:

1. The banner scene, `banner-<package>`, where `<package>` is the npm name without its scope.
2. The scene of every region the README declares, in the README's order.

Each scene is listed once, as `{workspaceRoot}/assets/media/<scene>/*.json`: the build reads the record named after the asset when there is one and the first record of the scene otherwise, so every record of a scene counts.

### Fix

The fix writes the list, one pattern to a line:

- A `readmeMedia` that says something else is rewritten in place.
- Named inputs without it gain it ahead of the others.
- A project file without named inputs gains them ahead of its `targets`.

Named inputs that are not an object, and a project file with neither named inputs nor targets, are reported and left for a hand. The formatter may then join a short list onto one line.

### Scope

Applies to the `project.json` of every publishable library. A library whose manifest names no package, or that has no `README.md`, is left alone: its build prepares no readme, and other rules report both.

## Examples

### ❌ Incorrect

A README that declares a `runtimes` region naming the scene `runtimes-logging`, with no record listed:

```json
{
  "name": "lib-logging",
  "targets": {
    "build": {},
    "publish": {}
  }
}
```

A list that leaves the region's scene out:

```json
{
  "name": "lib-logging",
  "namedInputs": {
    "readmeMedia": ["{workspaceRoot}/assets/media/banner-logging/*.json"]
  },
  "targets": {
    "build": {},
    "publish": {}
  }
}
```

### ✅ Correct

```json
{
  "name": "lib-logging",
  "namedInputs": {
    "readmeMedia": ["{workspaceRoot}/assets/media/banner-logging/*.json", "{workspaceRoot}/assets/media/runtimes-logging/*.json"]
  },
  "targets": {
    "build": {},
    "publish": {}
  }
}
```

## When Not To Use It

When the build of a library reads no committed media, or when every build is meant to run whenever any record changes.

## Related Rules

- [lib-readme-media-regions](./lib-readme-media-regions.md)
- [readme-media-asset](./readme-media-asset.md)
- [named-input-coverage](./named-input-coverage.md)
