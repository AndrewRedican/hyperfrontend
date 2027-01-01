import { describe, expect, it } from 'vitest'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { buildReportUrl } from './report-a-problem'

/**
 * The body a new-issue address opens the form with.
 *
 * @param url - The address
 * @returns The Markdown the issue form opens with
 */
function bodyOf(url: string): string {
  return createURL(url).searchParams.get('body') ?? ''
}

describe('buildReportUrl', () => {
  it('seeds what the reader already wrote under the first question', () => {
    expect(bodyOf(buildReportUrl({ subject: '/docs', route: '/docs', description: 'Step 3 fails.' }))).toContain(
      '**What is wrong or out of date?**\n\nStep 3 fails.\n'
    )
  })

  it('leaves out writing that would make the address longer than GitHub opens', () => {
    expect(bodyOf(buildReportUrl({ subject: '/docs', route: '/docs', description: 'x'.repeat(8000) }))).not.toContain('xxxx')
  })

  it('opens the same form as before when nothing was written', () => {
    expect(bodyOf(buildReportUrl({ subject: 'Quick Start', route: '/docs/quick-start' }))).toBe(
      '**Page:** `/docs/quick-start`\n\n**What is wrong or out of date?**\n\n\n\n**What did you expect instead?**\n'
    )
  })
})
