import { DeletionForm } from '@/components/feedback/deletion-form'
import { Footer } from '@/components/footer'
import { Header } from '@/components/header'
import { FEEDBACK_DELETION_ROUTE, FEEDBACK_PRIVACY_HREF } from '@/lib/feedback/feedback-routes'
import { getPageMetadata } from '@/lib/metadata'
import { FEEDBACK_ORIGIN, SUPPORT_EMAIL } from '@/lib/site'
import Link from 'next/link'

export const metadata = getPageMetadata({
  title: 'Delete feedback you sent',
  description: 'Delete a problem report or suggestion you sent about this site, using the deletion code you were given when you sent it.',
  path: FEEDBACK_DELETION_ROUTE,
})

/** Styling for the page's body copy. */
const BODY = 'mt-3 text-slate-600 dark:text-slate-300'
/** Styling for a link inside the body copy. */
const LINK = 'font-medium text-primary-600 underline-offset-2 hover:underline dark:text-primary-400'

/**
 * The page a visitor deletes their own report from, with the code they were
 * given when they sent it. Linked from the privacy page and from the thanks
 * after a report, and from nowhere busier: out of the way, not hidden.
 * @returns The page.
 */
export default function DeleteFeedbackPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main id="main-content" className="mx-auto w-full max-w-3xl flex-1 px-4 py-16 sm:px-6">
        <h1 className="font-display text-3xl font-bold text-slate-900 dark:text-white">Delete feedback you sent</h1>
        {FEEDBACK_ORIGIN === '' ? (
          <p className={BODY}>
            This deployment takes no feedback, so there is nothing here to delete. For a report sent elsewhere, email{' '}
            <a href={`mailto:${SUPPORT_EMAIL}`} className={LINK}>
              {SUPPORT_EMAIL}
            </a>
            .
          </p>
        ) : (
          <>
            <p className={BODY}>
              When you sent a problem report or a suggestion, you were shown a deletion code. Paste it here to delete that report, and the
              address you gave with it, at once. Ratings carry nothing about who sent them, so they have no code and cannot be picked out to
              delete.
            </p>
            <DeletionForm />
            <p className={`${BODY} text-sm`}>
              Lost the code? It cannot be sent again, because only a digest of it is kept. Email{' '}
              <a href={`mailto:${SUPPORT_EMAIL}`} className={LINK}>
                {SUPPORT_EMAIL}
              </a>{' '}
              with when you sent the report and on which page, and it will be found and deleted by hand.{' '}
              <Link href={FEEDBACK_PRIVACY_HREF} className={LINK}>
                What feedback keeps
              </Link>
            </p>
          </>
        )}
      </main>
      <Footer />
    </div>
  )
}
