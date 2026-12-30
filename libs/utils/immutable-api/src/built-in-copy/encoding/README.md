# encoding

Factories for `TextEncoder` and `TextDecoder` and copies of `atob` and `btoa`, captured when the module is first evaluated.

The encoders and decoders the factories return still use their live prototype methods. Like every `built-in-copy` entry, it holds the originals only if you [import it before untrusted code](https://www.hyperfrontend.dev/docs/guides/harden-code-against-prototype-pollution/).
