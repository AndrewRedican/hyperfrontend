# selectors

Predicates that read a named lifecycle state, such as retrying or cancelled, out of the four flags, and derivedState to compute every one at once.

Each selector is a pure function of a [`State`](https://www.hyperfrontend.dev/docs/libraries/state-machine/models/#api-State), so it works on any object with the four flags, whichever store holds it. [`derivedState`](https://www.hyperfrontend.dev/docs/libraries/state-machine/selectors/#api-derivedState) returns an object of all ten booleans, [`halted`](https://www.hyperfrontend.dev/docs/libraries/state-machine/selectors/#api-halted) included.

The named states overlap rather than partition the lifecycle, so render from the most specific one first:

- A paused process is also in progress, and so is a retry or a restart.
- [`cancelled`](https://www.hyperfrontend.dev/docs/libraries/state-machine/selectors/#api-cancelled) holds only when there was no earlier outcome: a first run cancelled is both [`cancelled`](https://www.hyperfrontend.dev/docs/libraries/state-machine/selectors/#api-cancelled) and [`notStarted`](https://www.hyperfrontend.dev/docs/libraries/state-machine/selectors/#api-notStarted). Cancelling a retry or a restart leaves [`failed`](https://www.hyperfrontend.dev/docs/libraries/state-machine/selectors/#api-failed) or [`successful`](https://www.hyperfrontend.dev/docs/libraries/state-machine/selectors/#api-successful) on, with [`halted`](https://www.hyperfrontend.dev/docs/libraries/state-machine/selectors/#api-halted).
- [`done`](https://www.hyperfrontend.dev/docs/libraries/state-machine/selectors/#api-done) is on whenever a success or failure is recorded and nothing runs, so it holds beside [`successful`](https://www.hyperfrontend.dev/docs/libraries/state-machine/selectors/#api-successful) or [`failed`](https://www.hyperfrontend.dev/docs/libraries/state-machine/selectors/#api-failed).
