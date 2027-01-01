/**
 * Canonical absolute origin the docs site is served from, without a trailing
 * slash. Overridable at build time via `NEXT_PUBLIC_SITE_URL` so preview
 * deployments can emit self-referential canonical URLs.
 *
 * The default names the host production actually serves: the apex redirects to
 * `www`, so canonical URLs, share links, and feed ids must not point at it.
 *
 * The env var must be read with dot access: Next only inlines `NEXT_PUBLIC_*`
 * values into client bundles for the `process.env.X` spelling — bracket access
 * compiles to `undefined` in the browser.
 */
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://www.hyperfrontend.dev'

/**
 * Origin of the statistics service that collects npm's download counts,
 * without a trailing slash. The downloads page asks it in the browser and the
 * refresh script asks it at build time, so both read this one constant.
 * Overridable via `NEXT_PUBLIC_STATISTICS_ORIGIN`, which points a local site at
 * a local service; an empty value counts as unset, hence `||`.
 *
 * Read with dot access for the same reason as {@link SITE_URL}.
 */
export const STATISTICS_ORIGIN = process.env.NEXT_PUBLIC_STATISTICS_ORIGIN || 'https://stats.hyperfrontend.dev'

/**
 * Origin of the run-state service, which keeps the state of the pipeline's
 * main runs and draws the build and coverage badges, without a trailing slash.
 * Overridable via `NEXT_PUBLIC_RUN_STATE_ORIGIN`; an empty value counts as unset.
 */
export const RUN_STATE_ORIGIN = process.env.NEXT_PUBLIC_RUN_STATE_ORIGIN || 'https://runs.hyperfrontend.dev'

/**
 * Origin of the feedback service, which takes the ratings and reports visitors
 * choose to send, without a trailing slash. Overridable via
 * `NEXT_PUBLIC_FEEDBACK_ORIGIN`. Unlike the other services an empty value is
 * kept, hence `??`: it switches feedback off, and every feedback control
 * renders nothing, which is how a local or preview build stays off the
 * production service and how a rollout is undone.
 */
export const FEEDBACK_ORIGIN = process.env.NEXT_PUBLIC_FEEDBACK_ORIGIN ?? 'https://feedback.hyperfrontend.dev'

/**
 * Canonical GitHub repository URL, without a trailing slash. Issue, discussion,
 * and source links compose onto it so the coordinates live in one place.
 */
export const REPO_URL = 'https://github.com/AndrewRedican/hyperfrontend'

/**
 * The repository's page on the project's own Forge instance, which mirrors the
 * GitHub repository and serves it for cloning, without a trailing slash.
 */
export const FORGE_REPO_URL = 'https://git.hyperfrontend.dev/hyperfrontend/hyperfrontend'

/**
 * The address the support page invites readers to write to.
 *
 */
export const SUPPORT_EMAIL = 'support@hyperfrontend.dev'

/** Subject a support mail opens with, so a message arrives already identifiable. */
export const SUPPORT_MAIL_SUBJECT = 'HyperFrontend question'
