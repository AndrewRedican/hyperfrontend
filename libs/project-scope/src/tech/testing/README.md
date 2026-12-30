# testing

Detect which test runners a project uses, among Jest, Vitest, Mocha, Cypress and Playwright, each with a confidence score.

[`detectTestingFrameworks`](https://www.hyperfrontend.dev/docs/libraries/project-scope/tech/testing/#api-detectTestingFrameworks) runs them all. Each detection's [`type`](https://www.hyperfrontend.dev/docs/libraries/project-scope/tech/testing/#api-TestingFrameworkDetection-prop-type) is `'unit'` for Jest, Vitest and Mocha and `'e2e'` for Cypress and Playwright.
