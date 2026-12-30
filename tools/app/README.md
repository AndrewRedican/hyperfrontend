# @hyperfrontend/app

Executors for hyperfrontend application projects with self-contained dependencies, run through the workspace's `hf` command line.

## Purpose

This plugin lets an application project keep its own `package.json` and `node_modules`, separate from the root workspace dependencies. Use it for:

- Demo applications that showcase hyperfrontend with various frameworks
- Frontend applications with framework-specific dependencies
- Projects that consume published `@hyperfrontend/*` packages from npm

## Executors

### install

Installs dependencies in a self-contained application project. It runs npm in the project's root (the `root` of its `project.json`) and fails when that directory has no `package.json`. Before it starts npm it removes `npm_config_engine_strict` from the environment: `npx` exports the root `.npmrc` settings as `npm_config_*` variables, and that one would override the application's own npm configuration.

```json
{
  "install": {
    "executor": "@hyperfrontend/app:install",
    "options": {
      "ci": true
    }
  }
}
```

| Option   | Type    | Default | Description                                                                                               |
| -------- | ------- | ------- | --------------------------------------------------------------------------------------------------------- |
| `ci`     | boolean | false   | Use `npm ci` instead of `npm install`: a clean install that fails when the lockfile is out of step        |
| `frozen` | boolean | false   | Appends `--frozen-lockfile`, a yarn flag that npm does not act on; use `ci` for a lockfile-strict install |

### build

Builds an application project by running `command` through a shell in the project's root.

```json
{
  "build": {
    "executor": "@hyperfrontend/app:build",
    "dependsOn": ["install"],
    "options": {
      "command": "npm run build"
    }
  }
}
```

| Option    | Type   | Default         | Description                 |
| --------- | ------ | --------------- | --------------------------- |
| `command` | string | `npm run build` | Custom build command to run |

### serve

Serves an application project in development mode. With `port` set, it runs `<command> -- --port <port>`, so the script must accept a `--port` flag.

```json
{
  "serve": {
    "executor": "@hyperfrontend/app:serve",
    "dependsOn": ["install"],
    "options": {
      "command": "npm run dev",
      "port": 3000
    }
  }
}
```

| Option    | Type   | Default       | Description                     |
| --------- | ------ | ------------- | ------------------------------- |
| `command` | string | `npm run dev` | Custom serve command to run     |
| `port`    | number | -             | Port for the development server |

## Example Application project.json

```json
{
  "name": "my-app",
  "projectType": "application",
  "tags": ["type:app", "scope:standalone"],
  "targets": {
    "install": {
      "executor": "@hyperfrontend/app:install",
      "options": {}
    },
    "build": {
      "executor": "@hyperfrontend/app:build",
      "dependsOn": ["install"],
      "outputs": ["{projectRoot}/.next"],
      "options": {
        "command": "npm run build"
      }
    },
    "serve": {
      "executor": "@hyperfrontend/app:serve",
      "dependsOn": ["install"],
      "options": {
        "command": "npm run dev",
        "port": 3000
      }
    }
  }
}
```
