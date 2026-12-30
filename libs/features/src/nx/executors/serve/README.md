# serve

Run the hyperfrontend dev servers from an Nx target with the serve executor,
which wraps the SDK's headless `hf dev`.

It stays alive until a shutdown signal, then closes the servers. Despite its
name it runs the dev server, not the `hf serve` production server.

## Usage

```json
{
  "targets": {
    "serve": {
      "executor": "@hyperfrontend/features:serve",
      "options": { "config": "./hf-dev.config.json" }
    }
  }
}
```
