# component

Wraps an element factory and an optional stylesheet into a function that builds the element once and returns that same element on every call.

`component(create, style?)` is a run-once function. The first call runs the style function, which injects the stylesheet, then builds the element with the creator function and that call's arguments. Every later call returns the same [`ElementMethods`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/element/#api-ElementMethods) object and ignores its arguments. That suits a single instance per page, such as an overlay or a toast container, and not repeated instances such as list rows: for those, call [`createElement`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/element/#api-createElement) directly and inject the stylesheet once yourself.

The remover a [`StyleFn`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/component/#api-StyleFn) returns is discarded, so the styles stay on the page. When they must come off with the element, call [`addStylesheet`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/style/#api-addStylesheet) yourself and keep its remover instead of passing a style function.
