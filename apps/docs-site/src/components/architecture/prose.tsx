import { markdownToHtml } from '@/lib/markdown'

/** How links and inline code read inside the page's prose, in both themes. */
const PROSE =
  'leading-relaxed text-slate-600 dark:text-slate-300 [&_a]:font-medium [&_a]:text-primary-600 [&_a]:underline-offset-4 hover:[&_a]:underline dark:[&_a]:text-primary-400 [&_code]:rounded [&_code]:bg-slate-100 [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[0.85em] [&_code]:text-slate-800 dark:[&_code]:bg-slate-800 dark:[&_code]:text-slate-200 [&_p+p]:mt-4'

/** Props for {@link Prose}. */
export interface ProseProps {
  /** Markdown, one or more paragraphs */
  markdown: string
  /** Classes for the wrapper, added to the prose styling */
  className?: string
}

/**
 * A passage of the architecture document, rendered by the same pipeline as
 * every other document on the site, so its links are made canonical and its
 * code spans are drawn as they are elsewhere.
 *
 * @param props - See {@link ProseProps}
 * @param props.markdown - The passage
 * @param props.className - Extra classes
 * @returns The rendered passage
 */
export async function Prose({ markdown, className = '' }: ProseProps) {
  return <div className={`${PROSE} ${className}`} dangerouslySetInnerHTML={{ __html: await markdownToHtml(markdown) }} />
}
