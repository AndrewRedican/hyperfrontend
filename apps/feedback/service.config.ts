import type { FeedbackSettings } from './src/settings'

/**
 * The configuration the service-feedback service is built with: the immutable section holds the structural settings that are fixed when the service is built.
 *
 * `surfaces` are the sections of the website a rating or a report may be about. `retention` is the published policy: a rating, which names
 * nobody, is kept two years so a page's history can be compared; a report, whose text may say who wrote it, half a year; and a contact
 * address, the one thing a visitor may give to be answered, ninety days. `capacity` bounds the file: past it a submission is refused, so a
 * flood never pushes out what was sent before it. `limits` are generous for a reader who rates a few pages and the site, and tight for a
 * script.
 */
const immutable: FeedbackSettings = {
  tenant: 'hyperfrontend',
  operatorVariable: 'FEEDBACK_OPERATOR_KEY',
  surfaces: ['/', '/architecture', '/articles', '/demos', '/docs', '/solutions'],
  retention: { ratingsDays: 730, reportsDays: 180, contactDays: 90 },
  capacity: { ratings: 100000, reports: 10000 },
  limits: {
    perAddress: { limit: 30, perMs: 3600000, burst: 10 },
    reportsPerAddress: { limit: 6, perMs: 3600000, burst: 3 },
    overall: { limit: 1200, perMs: 3600000, burst: 120 },
  },
}

export default { immutable }
