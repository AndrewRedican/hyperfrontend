import type { ForgeTheme } from './theme'
import { FRAME_RULES } from './sheet/frame'
import { PART_RULES } from './sheet/parts'
import { READING_RULES } from './sheet/reading'
import { tokensOf } from './theme'

/**
 * Writes an instance's stylesheet: its theme as custom properties, then Forge's rules, which read those and name no colour or font of
 * their own.
 *
 * @param theme - The instance's theme.
 * @returns The stylesheet.
 *
 * @example The stylesheet of an instance that gave no theme
 * ```typescript
 * sheetOf(DEFAULT_THEME)
 * ```
 */
export function sheetOf(theme: ForgeTheme): string {
  return [tokensOf(theme), FRAME_RULES, PART_RULES, READING_RULES, ''].join('\n')
}
