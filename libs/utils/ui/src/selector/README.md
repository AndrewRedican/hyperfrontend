# selector

Builds CSS selector strings from tag, id, class, attribute and pseudo-class parts, validating names as you add them.

[`CssSelector`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/selector/#api-CssSelector) throws as soon as an id, class or attribute name is malformed, instead of producing a selector that silently matches nothing, and it escapes attribute values. The base passed to the constructor and the text given to `pseudo()` are taken as written. [`selectById`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/selector/#api-selectById) and the other select functions are shorthand starting points that return a builder; nothing in this entry queries the DOM, so pass `toString()` to [`querySelector`](https://developer.mozilla.org/en-US/docs/Web/API/Document/querySelector) yourself.

Each method appends to the same instance and returns it, so a builder is not a reusable prefix: extending a shared base for two variants changes the base too. Start a new builder for each selector.
