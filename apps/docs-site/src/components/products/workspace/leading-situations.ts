/**
 * The Workspace situations shown before the fold, in order: the rerun and
 * the unexplained skip first, because selection is what sets hf apart, then
 * the release, the tool sprawl, the consumer's install and the hooks.
 */
export const WORKSPACE_LEADING_SITUATIONS: readonly string[] = [
  'everything-reruns',
  'unexplained-skip',
  'release-ritual',
  'six-tools',
  'works-here-breaks-there',
  'silent-hooks',
]
