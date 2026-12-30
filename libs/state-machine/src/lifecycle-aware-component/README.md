# lifecycle-aware-component

An abstract base class that tracks five lifecycle flags of a long-lived object and calls subscribers whenever one of them changes.

A subclass of [`LifecycleAwareComponent`](https://www.hyperfrontend.dev/docs/libraries/state-machine/lifecycle-aware-component/#api-LifecycleAwareComponent) implements [`init`](https://www.hyperfrontend.dev/docs/libraries/state-machine/lifecycle-aware-component/#api-LifecycleAwareComponent-prop-init), [`start`](https://www.hyperfrontend.dev/docs/libraries/state-machine/lifecycle-aware-component/#api-LifecycleAwareComponent-prop-start) and [`stop`](https://www.hyperfrontend.dev/docs/libraries/state-machine/lifecycle-aware-component/#api-LifecycleAwareComponent-prop-stop), each resolving to `'success'`, `'fail'` or `'skipped'`, and raises the initializing, ready, starting, stopping and active flags through its protected setters as the work proceeds. The flags are independent booleans: the base class never calls [`init`](https://www.hyperfrontend.dev/docs/libraries/state-machine/lifecycle-aware-component/#api-LifecycleAwareComponent-prop-init) and enforces no order between them, so the sequence is the subclass's to keep. It shares nothing with the store and the async-process states of this package.

## Behaviour

- **A late subscriber hears the current phase.** A callback registered while its flag is on is called at once with `true`, so code that subscribes after the component became ready does not wait for a change that has already happened. One registered while the flag is off waits for the next change.
- **One call per real change.** A setter given the value its flag already holds notifies nobody.
- **Registration is a set and chains.** Registering the same callback for a flag again does not add it twice, and each registration returns the component. There is no per-callback removal: [`clear`](https://www.hyperfrontend.dev/docs/libraries/state-machine/lifecycle-aware-component/#api-LifecycleAwareComponent-method-clear) removes every callback for all five flags and leaves the flags as they are.

[Make a service safe to use before it is ready](https://www.hyperfrontend.dev/docs/guides/make-a-service-safe-to-use-before-it-is-ready/) builds a complete subclass.
