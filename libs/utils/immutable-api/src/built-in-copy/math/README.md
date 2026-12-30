# math

Copies of the `Math` constants and functions taken when the module is first evaluated, so a script that replaces them later cannot change your arithmetic.

The copy of `Math.random` is the platform generator, not a cryptographic one, and a seeded stub a test installs after this module loads does not reach it. Like every `built-in-copy` entry, it holds the originals only if you [import it before untrusted code](https://www.hyperfrontend.dev/docs/guides/harden-code-against-prototype-pollution/).
