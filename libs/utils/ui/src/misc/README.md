# misc

A string hash that turns any input into a short, deterministic six-character key, for IDs and cache keys that need no cryptographic strength.

[`simpleHash`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/misc/#api-simpleHash) runs a 32-bit shift-and-add hash over the string's character codes and returns it in base 36, cut or padded to six characters.
