# style

Injects and removes runtime stylesheets, turns style objects into CSS text, and applies style objects to elements.

[`addStylesheet`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/style/#api-addStylesheet) appends a [`<style>`](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/style) element to the document head and returns it together with the function that removes it, so rules added for a widget can leave with it. An optional label names the stylesheet so [`removeStylesheet`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/style/#api-removeStylesheet) can find it by name, and reusing a label throws while its stylesheet is still in the document. The remaining functions turn style objects into CSS text, or inject a rule or a map of rules once. A style value that could end its declaration, as untrusted input containing `}` or `;` could, throws instead of being written.
