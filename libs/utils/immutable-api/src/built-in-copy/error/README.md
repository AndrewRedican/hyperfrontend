# error

Factories for `Error` and its standard subclasses, captured when the module is first evaluated, so the errors you throw are genuine instances.

Each factory takes the constructor's arguments: a message and options, and for [`createAggregateError`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/error/#api-createAggregateError) the errors first. Like every `built-in-copy` entry, it holds the originals only if you [import it before untrusted code](https://www.hyperfrontend.dev/docs/guides/harden-code-against-prototype-pollution/).
