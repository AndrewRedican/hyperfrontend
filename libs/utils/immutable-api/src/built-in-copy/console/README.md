# console

Console methods bound to the original `console` when the module is first evaluated, so output still reaches it after something replaces those methods.

Each copy is already bound, so it can be passed around as a callback. Like every `built-in-copy` entry, it holds the originals only if you [import it before untrusted code](https://www.hyperfrontend.dev/docs/guides/harden-code-against-prototype-pollution/).
