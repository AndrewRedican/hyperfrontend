import type { PatternSafetyResult } from '../../types/validation'

/**
 * Extracts the upper bound from a quantifier like {n,m}.
 * Returns null if no upper bound is found.
 *
 * @param pattern - The regex pattern to search
 * @returns The upper bound number or null
 */
function extractQuantifierUpperBound(pattern: string): number | null {
  const braceIndex = pattern.indexOf('{')
  if (braceIndex === -1) return null

  const closeIndex = pattern.indexOf('}', braceIndex)
  if (closeIndex === -1) return null

  const content = pattern.slice(braceIndex + 1, closeIndex)
  const parts = content.split(',')
  if (parts.length !== 2) return null

  const upperStr = parts[1].trim()
  if (upperStr === '' || !/^\d+$/.test(upperStr)) return null

  return Number(upperStr)
}

/**
 * Built-in heuristic pattern safety checker.
 * Detects common ReDoS-vulnerable patterns without external dependencies.
 *
 * This is a best-effort implementation that catches obvious cases:
 * - Nested quantifiers, bounded or not: `(a+)+`, `(a*)*`, `([a-z]+){2,}`
 * - Repeated alternation of identical branches: `(a|a)+`
 * - More than one unbounded wildcard: `.*.*`
 * - Very large repetition bounds and very long patterns
 *
 * For stronger protection, use a dedicated library like safe-regex2.
 *
 * @param pattern - The regex pattern string to check
 * @returns Result indicating if the pattern is safe
 * @example Checking pattern safety
 * ```typescript
 * checkPatternSafety('^[a-z]+$')  // => { safe: true }
 * checkPatternSafety('(a+)+')     // => { safe: false, reason: 'Nested quantifiers...' }
 * checkPatternSafety('.*.*')      // => { safe: false, reason: 'Multiple unbounded wildcards...' }
 * ```
 */
export function checkPatternSafety(pattern: string): PatternSafetyResult {
  const MAX_PATTERN_LENGTH = 1000
  if (pattern.length > MAX_PATTERN_LENGTH) {
    return {
      safe: false,
      reason: `Pattern length ${pattern.length} exceeds maximum allowed (${MAX_PATTERN_LENGTH})`,
    }
  }

  if (/\([^()]*[+*]\)[+*]/.test(pattern)) {
    return {
      safe: false,
      reason: 'Nested quantifiers detected - may cause catastrophic backtracking',
    }
  }

  if (/\([^()]*[+*]\)\{\d+,\d*\}/.test(pattern)) {
    return {
      safe: false,
      reason: 'Nested quantifiers with bounds detected - may cause catastrophic backtracking',
    }
  }

  if (/\(([^|()]+)\|\1\)[+*]/.test(pattern)) {
    return {
      safe: false,
      reason: 'Overlapping alternation with quantifier detected - may cause catastrophic backtracking',
    }
  }

  const upper = extractQuantifierUpperBound(pattern)
  if (upper !== null && upper > 10000) {
    return {
      safe: false,
      reason: `Quantifier bound ${upper} exceeds safe threshold (10000)`,
    }
  }

  if (/\.\*.*\.\*|\.\+.*\.\+/.test(pattern)) {
    return {
      safe: false,
      reason: 'Multiple unbounded wildcards detected - may cause polynomial time complexity',
    }
  }

  return { safe: true }
}
