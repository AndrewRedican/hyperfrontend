# time

A promise-based pause for async code, and a formatter that prints a millisecond timestamp as a UTC date and time in the browser's language.

`pause(ms)` returns a promise that resolves after the requested duration through `setTimeout`, for delays and backoff between retries. [`timestampToDateTime`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/time/#api-timestampToDateTime) formats a millisecond timestamp as weekday, date and 24-hour time in UTC, in the language `navigator.language` reports, for log lines, debug overlays, and UI labels.
