# time

A promise-based pause for async code, and a formatter that prints a millisecond timestamp as a UTC date and time in the browser's language.

`pause(ms)` resolves after the given number of milliseconds. [`timestampToDateTime`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/time/#api-timestampToDateTime) formats a timestamp as weekday, date and 24-hour time in UTC, in the language [`navigator.language`](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/language) reports, or the runtime's default where there is no [`navigator`](https://developer.mozilla.org/en-US/docs/Web/API/Navigator).
