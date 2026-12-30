/**
 * Draws this repository's flat-square badges, from values the serving service already holds and checks.
 *
 * @module @hyperfrontend/badges
 */
export type { BuildStatus, LineCount, SizeHeadline } from './badges'
export type { Badge, Theme } from './draw'
export type { MarkName } from './marks'
export {
  buildBadge,
  contributorsBadge,
  coverageBadge,
  downloadsBadge,
  isomorphicBadge,
  licenseBadge,
  nodeBadge,
  sizeBadge,
  starsBadge,
  treeShakingBadge,
  unpackedBadge,
  versionBadge,
} from './badges'
export { drawBadge, escapeXml, textOn } from './draw'
export { coverageGround, formatBytes, formatCoverage, formatCount } from './format'
export { MARKS } from './marks'
export { advanceOf, FONT_SIZE, textWidth, UNITS_PER_EM } from './widths'
