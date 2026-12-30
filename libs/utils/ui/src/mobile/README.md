# mobile

Detects a mobile browser from its user agent string, so code can switch to touch-friendly behavior without pulling in a user-agent parsing library.

`isMobileDevice()` returns `true` when the [user agent](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/userAgent) names Android, webOS, iPhone, iPad, iPod, BlackBerry, IEMobile or Opera Mini. It also detects iPads on iPadOS 13 and later, whose Safari reports a desktop Mac user agent, by their touch screen. Where there is no [`navigator`](https://developer.mozilla.org/en-US/docs/Web/API/Navigator), it returns `false`.
