# mobile

Detects a mobile browser from its user agent string, so code can switch to touch-friendly behavior without pulling in a user-agent parsing library.

`isMobileDevice()` returns `true` when the user agent names a mobile platform: Android, webOS, iPhone, iPad, iPod, BlackBerry, IEMobile or Opera Mini. Use it to gate behavior that only makes sense on touch-first devices (gesture listeners, larger hit-targets, mobile-only UI).
