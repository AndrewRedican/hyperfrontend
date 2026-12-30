# backend

Detect which Node.js HTTP frameworks a project uses, among Express, NestJS, Fastify, Koa and Hono, and how confident each finding is.

The detectors read only the project's `package.json`, and NestJS's also looks for `nest-cli.json`. [`detectBackendFrameworks`](https://www.hyperfrontend.dev/docs/libraries/project-scope/tech/backend/#api-detectBackendFrameworks) runs them all.
