/**
 * The vocabulary of maintainer commentary that leaks into documentation: references to internal
 * decisions, plans and phases, agreements, agent and handover notes, temporary or dated remarks,
 * history a reader never saw, and statistics or files of this repository. Shared by the Markdown
 * and the JSDoc rules so both judge text the same way.
 *
 * @module rules/workspace/shared/internal-commentary
 */

import { withoutTrailing } from './trailing.ts'

/** What kind of commentary a phrase is, which decides the advice a report gives. */
export type CommentaryKind = 'decision' | 'plan' | 'agreement' | 'agent' | 'temporary' | 'history' | 'insider'

/** A phrase found in a text. */
export interface CommentaryMatch {
  /** What kind of commentary it is. */
  readonly kind: CommentaryKind
  /** The phrase as written. */
  readonly text: string
  /** Its offset in the text that was searched. */
  readonly index: number
}

/** A pattern and the kind of commentary its matches are. */
interface Pattern {
  /** The kind. */
  readonly kind: CommentaryKind
  /** The expression; global, so every match is found. */
  readonly expression: RegExp
  /** Whether the pattern reads prose only, never a comment in code. */
  readonly proseOnly?: boolean
}

/**
 * Phrases that are commentary wherever they appear in prose or in a comment. Each is narrow on
 * purpose: a word that has an ordinary meaning in documentation (step, session, owner, landed,
 * handover, previously, no longer) is matched only in the construction that makes it internal.
 */
const PHRASES: readonly Pattern[] = [
  { kind: 'decision', expression: /\bdecisions?\s+(?:#\s*|no\.\s*|number\s+)?[A-Z]{0,2}\d{1,3}[a-z]?\b/gi },
  {
    kind: 'decision',
    // lint-disable-next-line no-unsafe-regex -- each run of spaces sits between two literal words, so no two runs can share a character
    expression: /\b(?:locked|settled|recorded|fixed)\s+(?:per|by|in)\s+(?:the\s+)?(?:decision|plan|overview|proposal)\b/gi,
  },
  // lint-disable-next-line no-unsafe-regex -- the spaces end at a capital D or E, which the word before them cannot supply
  { kind: 'decision', expression: /\((?:decision\s+)?[DE]\d{1,3}[a-z]?\)/g },
  { kind: 'decision', expression: /\bADR[- ]?\d+\b/g },
  // lint-disable-next-line no-unsafe-regex -- each repetition starts at a literal dot, which the digits exclude
  { kind: 'plan', expression: /\b(?:pre|post)-?phase\b|\bphase[- ]\d+(?:\.\d+)*\b/gi },
  { kind: 'plan', expression: /\b(?:milestone|sprint|epic)\s*#?\s*[A-Z]?\d+\b|\bworkstreams?\b/gi },
  { kind: 'plan', expression: /\b(?:task|ticket|step|wave|stage)\s+#\d+\b/gi },
  {
    kind: 'plan',
    expression:
      /\b(?:in|for|until)\s+a\s+(?:later|future|follow-?up|subsequent|next)\s+(?:phase|pr|pull request|change|iteration|pass|session|milestone)\b/gi,
  },
  { kind: 'plan', expression: /\bcoming soon\b|\bnot yet (?:implemented|wired(?: up)?|tested)\b/gi },
  { kind: 'agreement', expression: /\bas (?:agreed|discussed|instructed|mandated)\b/gi },
  { kind: 'agreement', expression: /\b(?:we|they) (?:agreed|decided)\b/gi },
  {
    kind: 'agreement',
    expression: /\b(?:the )?(?:owner|maintainer)s?'s? (?:say-?so|sign-?off)\b/gi,
  },
  {
    kind: 'agent',
    expression: /\bas (?:you|the user|the owner|the reviewer) (?:requested|asked)\b|\bhand-?(?:over|off) notes?\b|\bresume here\b/gi,
  },
  { kind: 'agent', expression: /\bthis (?:ticket|pr|pull request|work item|handover)\b/gi },
  {
    kind: 'agent',
    expression: /\bI (?:have |'ve )?(?:now )?(?:implemented|added|removed|updated|fixed|refactored|renamed|moved|changed)\b/g,
  },
  // why: in a code example the marker is a placeholder the reader fills in, so only the prose marker is commentary
  { kind: 'agent', expression: /(?<=^|[.!?]\s)(?:TODO|FIXME|XXX|TBD)\b|\b(?:TODO|FIXME|XXX|TBD):/g, proseOnly: true },
  { kind: 'temporary', expression: /\bat (?:the|this) time of writing\b|\bas of (?:today|now|this writing)\b/gi },
  { kind: 'temporary', expression: /\b(?:temporary|interim|stopgap) (?:workaround|fix|hack|measure|solution)\b/gi },
  { kind: 'temporary', expression: /\b(?:empty|unused|a stub|a placeholder) today\b|\bbeing phased out\b/gi },
  { kind: 'temporary', expression: /\bduring (?:the )?initial (?:setup|development|implementation)\b/gi },
  {
    kind: 'history',
    expression:
      /\b(?:exactly|just) as before\b|\bas (?:it|they) did before(?=[.,;:)]|$)|\b(?:runs|works|behaves|compiles) as (?:it|they) did\b/gi,
  },
  { kind: 'history', expression: /\bper the existing\b|\bleft over from (?:before|the old|an earlier)\b|\bcarried (?:them|it) before\b/gi },
  { kind: 'history', expression: /\bhad already reached the point\b|\bnow that [^.;:]{1,60}? (?:landed|lands|has landed|is in place)\b/gi },
  {
    kind: 'insider',
    expression:
      /\b(?:measured|sampled|calibrated) (?:on|against|across|over|from) (?:this (?:workspace|repository|repo|monorepo|codebase)|the (?:workspace|repository)'s)/gi,
  },
  {
    kind: 'insider',
    expression:
      /\bin a sample of\b|\bsampled (?:documentation|readmes?|docs|files|projects)\b|\b(?:nine|eight|seven|\d+) in (?:ten|\d+) existing\b/gi,
  },
  {
    kind: 'insider',
    expression: /\bthe (?:readmes?|docs|packages|projects) already published\b|\bthis (?:workspace|repository|repo|monorepo)'s own\b/gi,
  },
]

/** Headings that hold plans, progress or open work rather than documentation. */
const PLAN_HEADING =
  /^(?:future (?:work|executors?|plans?|features?|directions?|rules?)|roadmap|next steps|open (?:questions|issues|work)|to-?do|follow-?ups?|planned (?:work|features?|changes)|implementation (?:plan|notes|status|progress)|work in progress|status of (?:the )?work)$/i

/** A list item opening with a decision identifier as its label: "D8: Step order", "E1a: Empty staging". */
const DECISION_LABEL = /^[DE]\d{1,3}[a-z]?\s*[:.)]/

/**
 * Finds the commentary phrases in a text.
 *
 * @param text - Prose or comment text, as a reader sees it
 * @param inCode - Whether the text is a comment in code rather than prose
 * @returns Every phrase found, in order
 * @example
 * findCommentary('Bundled once. Locked per Decision #38 (overview).')
 * // [{ kind: 'decision', text: 'Locked per Decision', index: 14 }, { kind: 'decision', text: 'Decision #38', index: 25 }]
 */
export function findCommentary(text: string, inCode = false): readonly CommentaryMatch[] {
  const found: CommentaryMatch[] = []
  for (const { kind, expression, proseOnly } of PHRASES) {
    if (inCode && proseOnly === true) continue
    for (const match of text.matchAll(expression)) found.push({ kind, text: match[0], index: match.index })
  }
  return found.sort((a, b) => a.index - b.index)
}

/**
 * Whether a heading's text names plans or open work.
 *
 * @param heading - The heading as a reader sees it
 * @returns True for a heading such as "Future Executors" or "Next steps"
 * @example
 * isPlanHeading('Future Executors') // true
 */
export function isPlanHeading(heading: string): boolean {
  return PLAN_HEADING.test(withoutTrailing(heading.trim(), ' \t:.'))
}

/**
 * Whether a list item's text opens with a decision identifier as its label.
 *
 * @param item - The list item's text as a reader sees it
 * @returns True for "D15c: Commit execution is default-on"
 * @example
 * opensWithDecisionLabel('D8: Step order') // true
 */
export function opensWithDecisionLabel(item: string): boolean {
  return DECISION_LABEL.test(item.trimStart())
}

/**
 * Whether a path or URL names this repository's untracked planning area.
 *
 * @param reference - A path, URL or inline code value
 * @returns True for `_/plan/README.md` or `../../_/notes.md`
 * @example
 * isPlanningPath('_/plans/README.md') // true
 */
export function isPlanningPath(reference: string): boolean {
  return reference.startsWith('_/') || reference.includes('/_/')
}

/** The advice a report gives for each kind of commentary. */
export const ADVICE: Readonly<Record<CommentaryKind, string>> = {
  decision:
    'reads as a reference to an internal decision. Documentation says what the package does and why, not which decision chose it: state the reason as a property of the package, or remove it',
  plan: 'reads as a plan, phase or promise of future work. Document what the package does now; record plans where the project plans its work',
  agreement:
    'reads as an internal agreement or mandate. A reader cannot see the discussion: state the constraint and its reason, or remove it',
  agent: 'reads as working notes from writing the change, not documentation of the result. Remove it',
  temporary:
    'reads as a temporary or dated remark that will go stale. State what is true without a time reference, or record the open work elsewhere',
  history:
    'describes a change a reader never saw. Describe the behaviour as it is; keep history only where it helps someone upgrade, in a migration note',
  insider:
    "refers to this repository, its statistics or its planning files, which a reader of the published documentation does not have. Give the reason in the reader's terms",
}
