# misc

A short, non-cryptographic string hash that turns the same input into the same six characters every time.

[`simpleHash`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/misc/#api-simpleHash) returns six characters from `0-9` and `a-z`, and inputs that differ by one character still land far apart. Six characters hold about two billion values, so collisions become likely past tens of thousands of distinct inputs: use it to shorten keys, not where a collision would do harm.
