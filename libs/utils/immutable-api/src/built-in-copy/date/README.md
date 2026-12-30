# date

A factory for the `Date` constructor and copies of `Date.now`, `Date.parse` and `Date.UTC`, taken when the module is first evaluated.

[`createDate`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/date/#api-createDate) takes the same arguments as `new Date`. The statics are prefixed, as in [`dateNow`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/date/#api-dateNow), so they do not collide with your own names. Because the clock is captured, a fake clock that a test installs after this module loads does not reach it: install the fake first or mock this module. The dates the factory returns still use the live `Date.prototype` methods.

Like every `built-in-copy` entry, it holds the originals only if you [import it before untrusted code](https://www.hyperfrontend.dev/docs/guides/harden-code-against-prototype-pollution/).
