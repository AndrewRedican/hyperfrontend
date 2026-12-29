import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'

/** Answers worked out during one match, keyed by the state of the match they answer for. */
type Memo = Map<string, boolean>

/**
 * Match path against glob pattern using safe character iteration.
 * Avoids regex, and remembers each partial match it works out, so the time a match takes grows
 * polynomially with the lengths of the path and the pattern, never exponentially.
 *
 * Supported patterns:
 * - * matches any characters except /
 * - ** matches any characters including /
 * - ? matches exactly one character except /
 * - {a,b,c} matches any of the alternatives
 *
 * @param path - The filesystem path to test against the pattern
 * @param pattern - The glob pattern to match against
 * @returns True if path matches pattern
 *
 * @example Matching paths against glob patterns
 * ```typescript
 * import { matchGlobPattern } from '@hyperfrontend/project-scope'
 *
 * matchGlobPattern('src/utils/helper.ts', '\*\*\/*.ts')     // true
 * matchGlobPattern('test.spec.ts', '\*.spec.ts')          // true
 * matchGlobPattern('config.json', '\*.{json,yaml}')       // true
 * matchGlobPattern('src/index.ts', 'src/\*.ts')           // true
 * ```
 */
export function matchGlobPattern(path: string, pattern: string): boolean {
  // why: the path may be native on Windows, so it splits on either separator; a pattern splits on `/` alone, because a backslash in glob syntax is an escape.
  return matchSegments(path.split(/[/\\]/), pattern.split('/'), 0, 0, createMap())
}

/**
 * Return the remembered answer for a state of the match, working it out the first time.
 *
 * @param memo - Answers already worked out during this match
 * @param key - The state being answered
 * @param compute - Works out the answer for the state
 * @returns The answer for the state
 */
function remember(memo: Memo, key: string, compute: () => boolean): boolean {
  const known = memo.get(key)
  if (known !== undefined) return known
  const answer = compute()
  memo.set(key, answer)
  return answer
}

/**
 * Internal recursive function to match path segments against pattern segments.
 *
 * @param pathParts - Array of path segments split by '/'
 * @param patternParts - Array of pattern segments split by '/'
 * @param pathIdx - Current index in pathParts being examined
 * @param patternIdx - Current index in patternParts being examined
 * @param memo - Answers already worked out during this match
 * @returns True if remaining segments match
 */
function matchSegments(pathParts: string[], patternParts: string[], pathIdx: number, patternIdx: number, memo: Memo): boolean {
  return remember(memo, `s${pathIdx}:${patternIdx}`, () => compareSegments(pathParts, patternParts, pathIdx, patternIdx, memo))
}

/**
 * Match path segments against pattern segments from the given positions, without the memo lookup.
 *
 * @param pathParts - Array of path segments split by '/'
 * @param patternParts - Array of pattern segments split by '/'
 * @param pathIdx - Current index in pathParts being examined
 * @param patternIdx - Current index in patternParts being examined
 * @param memo - Answers already worked out during this match
 * @returns True if remaining segments match
 */
function compareSegments(pathParts: string[], patternParts: string[], pathIdx: number, patternIdx: number, memo: Memo): boolean {
  if (pathIdx === pathParts.length && patternIdx === patternParts.length) {
    return true
  }

  if (patternIdx >= patternParts.length) {
    return false
  }

  const patternPart = patternParts[patternIdx]

  if (patternPart === '**') {
    for (let i = pathIdx; i <= pathParts.length; i++) {
      if (matchSegments(pathParts, patternParts, i, patternIdx + 1, memo)) {
        return true
      }
    }
    return false
  }

  if (pathIdx >= pathParts.length) {
    return false
  }

  const pathPart = pathParts[pathIdx]

  if (matchSegment(pathPart, patternPart, memo)) {
    return matchSegments(pathParts, patternParts, pathIdx + 1, patternIdx + 1, memo)
  }

  return false
}

/**
 * Match a single path segment against a pattern segment.
 * Handles *, ?, and {a,b,c} patterns.
 *
 * @param text - The path segment text to match
 * @param pattern - The pattern segment to match against
 * @param memo - Answers already worked out during this match
 * @returns True if the text matches the pattern
 */
function matchSegment(text: string, pattern: string, memo: Memo): boolean {
  return remember(memo, `t${pattern}\u0000${text}`, () => compareSegment(text, pattern, memo))
}

/**
 * Match one path segment against one pattern segment, without the memo lookup.
 *
 * @param text - The path segment text to match
 * @param pattern - The pattern segment to match against
 * @param memo - Answers already worked out during this match
 * @returns True if the text matches the pattern
 */
function compareSegment(text: string, pattern: string, memo: Memo): boolean {
  let textIdx = 0
  let patternIdx = 0

  while (patternIdx < pattern.length) {
    const char = pattern[patternIdx]

    if (char === '*') {
      patternIdx++
      if (patternIdx === pattern.length) {
        return true
      }

      for (let i = textIdx; i <= text.length; i++) {
        if (matchSegmentFrom(text, i, pattern, patternIdx, memo)) {
          return true
        }
      }
      return false
    } else if (char === '?') {
      if (textIdx >= text.length) {
        return false
      }
      textIdx++
      patternIdx++
    } else if (char === '{') {
      const closeIdx = findClosingBrace(pattern, patternIdx)
      if (closeIdx === -1) {
        if (textIdx >= text.length || text[textIdx] !== char) {
          return false
        }
        textIdx++
        patternIdx++
      } else {
        const alternatives = extractAlternatives(pattern.slice(patternIdx + 1, closeIdx))
        for (const alt of alternatives) {
          if (matchSegmentFrom(text, textIdx, text.slice(0, textIdx) + alt + pattern.slice(closeIdx + 1), textIdx, memo)) {
            return true
          }
        }
        return false
      }
    } else {
      if (textIdx >= text.length || text[textIdx] !== char) {
        return false
      }
      textIdx++
      patternIdx++
    }
  }

  return textIdx === text.length
}

/**
 * Helper to match from a specific position.
 *
 * @param text - The full text being matched
 * @param textIdx - The starting index in text to match from
 * @param pattern - The full pattern being matched
 * @param patternIdx - The starting index in pattern to match from
 * @param memo - Answers already worked out during this match
 * @returns True if the text matches the pattern from the given positions
 */
function matchSegmentFrom(text: string, textIdx: number, pattern: string, patternIdx: number, memo: Memo): boolean {
  return matchSegment(text.slice(textIdx), pattern.slice(patternIdx), memo)
}

/**
 * Find closing brace for {a,b,c} pattern.
 *
 * @param pattern - The pattern string to search within
 * @param startIdx - The index of the opening brace
 * @returns The index of the matching closing brace, or -1 if not found
 */
function findClosingBrace(pattern: string, startIdx: number): number {
  let depth = 0
  for (let i = startIdx; i < pattern.length; i++) {
    if (pattern[i] === '{') {
      depth++
    } else if (pattern[i] === '}') {
      depth--
      if (depth === 0) {
        return i
      }
    }
  }
  return -1
}

/**
 * Extract alternatives from {a,b,c} pattern content.
 *
 * @param content - The content between braces (without the braces themselves)
 * @returns Array of alternative strings split by commas at depth 0
 */
function extractAlternatives(content: string): string[] {
  const alternatives: string[] = []
  let current = ''
  let depth = 0

  for (let i = 0; i < content.length; i++) {
    const char = content[i]
    if (char === '{') {
      depth++
      current += char
    } else if (char === '}') {
      depth--
      current += char
    } else if (char === ',' && depth === 0) {
      alternatives.push(current)
      current = ''
    } else {
      current += char
    }
  }

  if (current) {
    alternatives.push(current)
  }

  return alternatives
}

/**
 * Test if path matches any of the patterns.
 *
 * @param path - Path to test
 * @param patterns - Array of glob patterns
 * @returns True if path matches any pattern
 *
 * @example Checking path against multiple patterns
 * ```typescript
 * const ignorePatterns = ['*.log', 'node_modules/**', '*.tmp']
 * const shouldIgnore = matchesAnyPattern('debug.log', ignorePatterns)
 * // => true
 * ```
 */
export function matchesAnyPattern(path: string, patterns: readonly string[]): boolean {
  return patterns.some((pattern) => matchGlobPattern(path, pattern))
}

/**
 * Test if path exactly matches the pattern (no glob).
 *
 * @param path - Path to test
 * @param pattern - Exact pattern to match
 * @returns True if path equals pattern
 *
 * @example Exact path matching
 * ```typescript
 * matchesExact('package.json', 'package.json')
 * // => true
 *
 * matchesExact('src/package.json', 'package.json')
 * // => false
 * ```
 */
export function matchesExact(path: string, pattern: string): boolean {
  return path === pattern
}
