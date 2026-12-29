# state

Returns the initial state, all four lifecycle flags false, which is where every Store and a rootReducer called without a state begin.

Each call to [`createInitialState`](https://www.hyperfrontend.dev/docs/libraries/state-machine/state/#api-createInitialState) returns a new object. A [`Store`](https://www.hyperfrontend.dev/docs/libraries/state-machine/store/#api-Store) always starts from it and takes no state of its own, so the function is for code that runs [`rootReducer`](https://www.hyperfrontend.dev/docs/libraries/state-machine/reducer/#api-rootReducer) or the selectors itself, and for tests.
