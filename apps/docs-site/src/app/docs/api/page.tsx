import type { Metadata } from 'next'
import { getPageMetadata } from '@/lib/metadata'
import { redirect } from 'next/navigation'

// why: the static export renders this redirect as a meta-refresh stub page, which search engines should never index; a link someone kept still names where it leads
export const metadata: Metadata = getPageMetadata({
  title: 'API reference',
  description: "The API reference lives on each package's own documentation page; this address forwards to the list of packages.",
  path: '/docs/api/',
  noindex: true,
})

export default function ApiReferencePage() {
  redirect('/docs/libraries')
}
