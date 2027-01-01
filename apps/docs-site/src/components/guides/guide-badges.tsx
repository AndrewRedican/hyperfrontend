import type { GuideIndexEntry } from '@/lib/guides'
import { PILL_ICON_CLASS, PILL_SHAPE_CLASS } from '@/components/guides/pill-shape'

const TYPE_LABELS = {
  tutorial: 'Tutorial',
  'how-to': 'How-to',
  troubleshooting: 'Troubleshooting',
  recipe: 'Recipe',
} as const

const TYPE_STYLES = {
  tutorial: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200',
  'how-to': 'bg-primary-100 text-primary-800 dark:bg-primary-900/50 dark:text-primary-200',
  troubleshooting: 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200',
  recipe: 'bg-violet-100 text-violet-800 dark:bg-violet-900/50 dark:text-violet-200',
} as const

interface GuideTypeBadgeProps {
  /** Diátaxis-aligned guide type */
  type: GuideIndexEntry['type']
}

/**
 * Pill naming a guide's document type, shaped like every other pill in a guide's metadata row.
 * @param props - Component props
 * @param props.type - Diátaxis-aligned guide type
 * @returns The rendered badge
 */
export function GuideTypeBadge({ type }: GuideTypeBadgeProps) {
  return <span className={`${PILL_SHAPE_CLASS} font-medium ${TYPE_STYLES[type]}`}>{TYPE_LABELS[type]}</span>
}

interface GuideComplexityBadgeProps {
  /** How much the guide asks of its reader, as its front matter words it */
  complexity: string
}

/**
 * Neutral pill naming how much a guide asks of its reader, shaped like every
 * other pill in a guide's metadata row.
 * @param props - Component props
 * @param props.complexity - How much the guide asks of its reader
 * @returns The rendered badge
 */
export function GuideComplexityBadge({ complexity }: GuideComplexityBadgeProps) {
  return (
    <span className={`${PILL_SHAPE_CLASS} bg-slate-100 font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-400`}>
      {complexity}
    </span>
  )
}

const VERIFICATION_BADGE_CLASS = `${PILL_SHAPE_CLASS} bg-emerald-100 font-medium text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200`

interface VerificationBadgeProps {
  /** How the guide's code examples are proven to execute */
  verification: GuideIndexEntry['verification']
  /** Show the claim alone and move the version and date it rests on into the tooltip, for lists where the claim is one field among many */
  compact?: boolean
}

/**
 * Badge describing how a guide's code examples were proven correct: extracted
 * from source that ships and runs, or executed against a named package version
 * on a named date. The reader is told which, and how old the claim is.
 * @param props - Component props
 * @param props.verification - How the guide's examples were proven correct
 * @param props.compact - Show the claim alone, with the version and date in the tooltip
 * @returns The rendered badge
 */
export function VerificationBadge({ verification, compact = false }: VerificationBadgeProps) {
  const target = (verification.verifiedAgainst ?? '').replace('@hyperfrontend/', '').replace('@', ' ')
  const label = verification.kind === 'demo' ? 'Code from a running demo' : `Verified · ${target || 'published package'}`
  const explanation =
    verification.kind === 'authored' ? 'Examples were run against this version on this date' : 'Extracted from source that ships and runs'
  const verifiedOn = verification.kind === 'authored' && verification.verifiedOn ? verification.verifiedOn : ''

  if (compact) {
    return (
      <span className={VERIFICATION_BADGE_CLASS} title={`${label}${verifiedOn ? ` · ${verifiedOn}` : ''}. ${explanation}.`}>
        <CheckIcon className={PILL_ICON_CLASS} />
        {verification.kind === 'demo' ? 'From a demo' : 'Verified'}
      </span>
    )
  }

  return (
    <span className={VERIFICATION_BADGE_CLASS} title={explanation}>
      <CheckIcon className={PILL_ICON_CLASS} />
      {label}
      {verifiedOn ? <span className="font-normal opacity-75">· {verifiedOn}</span> : null}
    </span>
  )
}

type IconProps = { className?: string }

function CheckIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path
        fillRule="evenodd"
        d="M16.704 4.153a.75.75 0 01.143 1.052l-8 10.5a.75.75 0 01-1.127.075l-4.5-4.5a.75.75 0 011.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 011.05-.143z"
        clipRule="evenodd"
      />
    </svg>
  )
}
