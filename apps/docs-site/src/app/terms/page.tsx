import { Footer } from '@/components/footer'
import { Header } from '@/components/header'
import { getPageMetadata } from '@/lib/metadata'
import { filePage } from '@/lib/repository'
import { SUPPORT_EMAIL } from '@/lib/site'
import Link from 'next/link'

export const metadata = getPageMetadata({
  title: 'Terms',
  description:
    'The terms for using this site and Forge, the Git host at git.hyperfrontend.dev, in plain language: what is offered, what is expected of you, and what is not promised.',
  path: '/terms/',
})

/** Styling for the terms page's section headings. */
const SECTION_HEADING = 'mt-10 font-display text-xl font-semibold text-slate-900 dark:text-white'
/** Styling for the terms page's body copy. */
const BODY = 'mt-3 text-slate-600 dark:text-slate-300'
/** Styling for the terms page's bulleted lists. */
const LIST = 'mt-3 list-disc space-y-2 pl-6 text-slate-600 dark:text-slate-300'
/** Styling for a link inside the body copy. */
const LINK = 'font-medium text-primary-600 underline-offset-2 hover:underline dark:text-primary-400'

export default function TermsPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main id="main-content" className="mx-auto w-full max-w-3xl flex-1 px-4 py-16 sm:px-6">
        <h1 className="font-display text-3xl font-bold text-slate-900 dark:text-white">Terms</h1>
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Last updated 20 December 2026.</p>

        <p className={BODY}>
          These terms apply to this site, <code>www.hyperfrontend.dev</code>, and to Forge, the project&apos;s Git host at{' '}
          <code>git.hyperfrontend.dev</code>, together called &ldquo;the services&rdquo; here. The services are provided by Andrew Redican,
          an individual based in Ireland, who maintains the project (&ldquo;the maintainer&rdquo;). By using them you agree to these terms.
          What the services do with your data is on the{' '}
          <Link href="/privacy" className={LINK}>
            privacy page
          </Link>
          .
        </p>

        <h2 className={SECTION_HEADING}>What the services are</h2>
        <p className={BODY}>
          HyperFrontend is an open-source project. This site documents it. Forge hosts the project&apos;s Git repositories: anyone can read
          and clone the public ones, and people the maintainer makes collaborators can work on them. Both are offered free of charge.
        </p>

        <h2 className={SECTION_HEADING}>Licences</h2>
        <p className={BODY}>
          The project&apos;s source code and documentation are published under the{' '}
          <a href={filePage('LICENSE.md')} target="_blank" rel="noopener noreferrer" className={LINK}>
            MIT License
          </a>
          . Each repository on Forge is under the licence its own files state. These terms do not change any of those licences.
        </p>

        <h2 className={SECTION_HEADING}>Your account on Forge</h2>
        <ul className={LIST}>
          <li>You sign in with a Google account, and Google&apos;s own terms apply to that account.</li>
          <li>
            You must be at least 16 to have an account. Reading and cloning public repositories needs no account, and the project&apos;s
            code may be used by anyone under its licence.
          </li>
          <li>An account is for one person. Do not share it.</li>
          <li>
            Access tokens act as you. Keep them secret, give each one the least scope it needs, and revoke one from your profile page as
            soon as you think it has leaked. You are responsible for what is done with your tokens.
          </li>
          <li>
            An account that has not signed in for 180 days, and holds nothing that keeps it, is deleted automatically, as the privacy page
            describes.
          </li>
        </ul>

        <h2 className={SECTION_HEADING}>What you put on Forge</h2>
        <ul className={LIST}>
          <li>
            Every repository on Forge is one of the project&apos;s: only the maintainer creates repositories, and only people the maintainer
            adds can push. Contributions to the project are made through pull requests on GitHub, under the project&apos;s{' '}
            <a href={filePage('CLA.md')} target="_blank" rel="noopener noreferrer" className={LINK}>
              Contributor License Agreement
            </a>
            , which assigns your rights in them to the maintainer. Anyone the maintainer adds as a collaborator on Forge has signed it
            first.
          </li>
          <li>
            Forge stores what you push, keeps copies of it in its backups, shows it on its pages, serves it to anyone who may read the
            repository, and can mirror it to another Git host.
          </li>
          <li>
            Push only what you have the right to publish under the repository&apos;s licence, and never someone else&apos;s secrets or
            personal data.
          </li>
          <li>
            The name and email address in your commits become part of the repository&apos;s history. In a public repository anyone can read
            them, and Git history is hard to rewrite once others have copied it.
          </li>
        </ul>

        <h2 className={SECTION_HEADING}>Using the services fairly</h2>
        <ul className={LIST}>
          <li>Do not attack, probe or scan the services, or try to get around their limits or the access you were given.</li>
          <li>
            Automated clients keep to the limits: when a request is refused for being too many, wait as long as the answer says before
            trying again.
          </li>
          <li>Do not use the services to host or spread malware, or anything unlawful.</li>
        </ul>
        <p className={BODY}>
          Forge enforces its limits by network address. An address that breaks them, or that asks for paths only attack tools ask for, can
          be blocked automatically, for a time or permanently, on this project&apos;s other services too.
        </p>

        <h2 className={SECTION_HEADING}>Ending access</h2>
        <p className={BODY}>
          You can stop using the services at any time, and ask for your Forge account to be deleted by writing to the address below. The
          maintainer can suspend or remove an account, a token, a collaboration or content that breaks these terms, or when running the
          services requires it.
        </p>

        <h2 className={SECTION_HEADING}>No guarantees</h2>
        <p className={BODY}>
          The services are provided as they are, without any warranty. They may be unavailable, change, or stop altogether, and data on them
          may be lost: keep your own copy of anything you care about. As far as the law allows, the maintainer is not liable for any loss
          that comes from using the services or from not being able to use them. Nothing here takes away rights the law gives you that
          cannot be waived.
        </p>

        <h2 className={SECTION_HEADING}>Governing law</h2>
        <p className={BODY}>
          These terms are governed by the law of Ireland. If you use the services as a consumer, you also keep the protection of the
          mandatory law of the country where you live.
        </p>

        <h2 className={SECTION_HEADING}>Changes</h2>
        <p className={BODY}>
          These terms may change. The date at the top changes with them, and using the services after a change means you accept the new
          terms.
        </p>

        <h2 className={SECTION_HEADING}>Contact</h2>
        <p className={BODY}>
          Write to{' '}
          <a href={`mailto:${SUPPORT_EMAIL}`} className={LINK}>
            {SUPPORT_EMAIL}
          </a>{' '}
          with any question about these terms.
        </p>
      </main>
      <Footer />
    </div>
  )
}
