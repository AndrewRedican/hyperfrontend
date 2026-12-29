import type { Metadata } from 'next'
import { NotFoundView } from '@/components/not-found-view'

// why: the not-found page answers at every unknown address, so it names no canonical address and no card URL of its own, and the root layout's would present it as the home page; its title says what the reader has reached, and Next marks it noindex itself
export const metadata: Metadata = {
  title: 'Page not found',
  description:
    'There is no page at this address. Search the documentation, or follow one of the suggested links to find what you were looking for.',
  alternates: {},
  openGraph: {},
  twitter: { card: 'summary_large_image' },
}

export default function NotFound() {
  return <NotFoundView />
}
