# timers

Wrappers around `setTimeout`, `setInterval`, `queueMicrotask` and the other scheduling globals as they were when the module was first evaluated.

[`requestAnimationFrame`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/timers/#api-requestAnimationFrame) and [`cancelAnimationFrame`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/timers/#api-cancelAnimationFrame) are `undefined` where the runtime has no such global, as in Node.js. Because the timers are captured, fake timers a test installs after this module loads do not reach them or the code that calls them: install the fakes first or mock this module.

Like every `built-in-copy` entry, it holds the originals only if you [import it before untrusted code](https://www.hyperfrontend.dev/docs/guides/harden-code-against-prototype-pollution/).
