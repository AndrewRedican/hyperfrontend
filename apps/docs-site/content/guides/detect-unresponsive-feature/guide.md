# How to detect and handle an unresponsive feature

Notice a failing feature within seconds, tell the visitor something honest, measure how well the connection is performing, and recover when the feature comes back.

An embedded feature is someone else's runtime living in your page. It can hang, crash, lose its renderer process, or sit in a background tab where the browser throttles its timers to a crawl, and none of that announces itself. Two signals answer two different questions, and either can be healthy while the other is not: the [`@hyperfrontend/features`](/docs/libraries/features) watchdog says the feature's frame is alive, your own contract events say it is doing its job. Watch both. The snippets come from the [heartbeat demo](https://demo-heartbeat-production.up.railway.app/host/), whose host keeps the two in separate panels.

## 1. Open the session

<!-- snippet: create-shell -->

The watchdog starts judging when the session opens, whether you got there through [`createShell`](/docs/libraries/features/host#api-createShell) or a generated shell package.

## 2. Stamp the product traffic you observe

Product silence is judged from timestamps you record yourself.

<!-- snippet: product-beats -->

Derive any displayed rate from the events you actually received, never from the feature's configured target.

## 3. Subscribe to the SDK's judgement

<!-- snippet: sdk-status -->

Each transition hands you a [`HeartbeatStatus`](/docs/libraries/features/host#api-HeartbeatStatus) snapshot. Give each of its four [states](/docs/libraries/features/host#api-HeartbeatState) a different move:

- `healthy`: clear whatever warning you raised.
- `unobservable`: say "can't judge right now", never "offline". Silence carries no information here: a page is hidden and [throttled timers](https://developer.mozilla.org/en-US/docs/Web/API/Page_Visibility_API) make the quiet meaningless, or watching has just resumed and no beat has arrived yet.
- `suspect`: decide per product. Report it verbatim when connection state is the product; do not demote a working embed on suspicion alone.
- `gone`: drop the session-scoped state you inferred from beats.

## 4. Judge product silence separately

Product silence is yours to define, from two inputs: the feature's own admission through a contract event, and silence measured against the last cadence you observed.

<!-- snippet: product-silence -->

![The heartbeat demo's host page while the heart is held: the ECG trace runs flat, the FLATLINE flag lights, the bpm tile drops to 0 and a skull rises over the heart, while the Connection panel below keeps reading healthy with 0 missed beats](/media/heartbeat-flatline-host/hero.gif)

## 5. Measure the round trip

Latency on top of state tells you how well the connection is performing, not just whether it is up. Send a probe on an interval and have the feature echo the send time back, so the difference covers the whole path.

<!-- snippet: ping-declaration -->

Declaring [`respondsWith`](/docs/libraries/features/host#api-ActionDescription-prop-respondsWith) names the reply action so the contract validates the pairing. What resolves the host's [`request`](/docs/libraries/features/host#api-ShellHandle) is the feature registering a handler for the probe.

<!-- snippet: latency-probe -->

Skip the probe while [`isOpen`](/docs/libraries/features/host#api-ShellHandle-prop-isOpen) is false, and handle rejection: requests reject when the channel closes before the reply arrives.

## 6. Reset your judgement when the session closes

A session that closes takes your product judgement with it, so reset everything you inferred from beats. Mid-session closes are often reloads: the SDK adopts the new document and traffic resumes, so stale judgement must not bleed into the new session.

<!-- snippet: reset-on-close -->

A `suspect` feature that resumes beating needs no reset at all. The next beat ends the episode and the watchdog re-arms.

<!-- snippet: close-and-reopen -->

## Check it worked

Your host must walk these transitions without you touching the feature's code:

- Stop the feature's product traffic while leaving the frame alive. Your product-silence flag raises; the SDK state stays `healthy` with zero missed beats.
- Switch to another tab for a few seconds and come back. The state goes `unobservable`, then `healthy`.
- Close, then reopen. The state walks to `gone` and back to `healthy`.

## Limits

- `suspect` needs visible silence, and returning to visibility grants a fresh miss budget, because throttled beats need time to resume. A feature that died while the visitor was on another tab stays `unobservable` for up to about three seconds after they return, and only then goes `suspect`; `healthy` is never announced along the way, because the watchdog only speaks it on an actual beat.
- The watchdog runs a fixed cadence of one beat a second against a budget of three. For a different silence budget, run your own deadline over product events, and set an [`onUnresponsive`](/docs/libraries/features/host#api-ShellOptions-prop-onUnresponsive) [policy](/docs/libraries/features/host#api-UnresponsivePolicy) to choose what the shell does when the budget trips.
- A same-origin feature shares the host's thread, so a busy spin freezes the host page with it and no watchdog anywhere gets to run. `suspect` earns its keep with cross-origin features, which browsers typically isolate into their own processes.
