import { ConsentSettingsButton } from '@/components/consent/consent-settings-button'
import { Footer } from '@/components/footer'
import { Header } from '@/components/header'
import { GA_MEASUREMENT_ID, GOOGLE_ADS_ID } from '@/lib/analytics'
import { getPageMetadata } from '@/lib/metadata'
import { SUPPORT_EMAIL } from '@/lib/site'
import Link from 'next/link'

export const metadata = getPageMetadata({
  title: 'Privacy',
  description:
    'What this site stores and measures, and what Forge, the Git host at git.hyperfrontend.dev, does with the data Google sign-in gives it: what is kept, where, for how long, and who sees it.',
  path: '/privacy/',
})

/** Styling for the privacy page's section headings. */
const SECTION_HEADING = 'mt-10 font-display text-xl font-semibold text-slate-900 dark:text-white'
/** Styling for the headings inside the Forge part of the page. */
const SUB_HEADING = 'mt-8 font-display text-lg font-semibold text-slate-900 dark:text-white'
/** Styling for the privacy page's body copy. */
const BODY = 'mt-3 text-slate-600 dark:text-slate-300'
/** Styling for the privacy page's bulleted lists. */
const LIST = 'mt-3 list-disc space-y-2 pl-6 text-slate-600 dark:text-slate-300'
/** Styling for a link inside the body copy. */
const LINK = 'font-medium text-primary-600 underline-offset-2 hover:underline dark:text-primary-400'

export default function PrivacyPage() {
  const analyticsConfigured = Boolean(GA_MEASUREMENT_ID)
  const adsConfigured = Boolean(GOOGLE_ADS_ID)
  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main id="main-content" className="mx-auto w-full max-w-3xl flex-1 px-4 py-16 sm:px-6">
        <h1 className="font-display text-3xl font-bold text-slate-900 dark:text-white">Privacy</h1>
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Last updated 23 December 2026.</p>
        <p className={BODY}>
          This page describes exactly what this site stores in your browser and what, if anything, it measures, and what{' '}
          <a href="#forge" className={LINK}>
            Forge
          </a>
          , the project&apos;s Git host at <code>git.hyperfrontend.dev</code>, does with the data it holds, including the data Google
          sign-in gives it. It is written against the implementation, not as boilerplate; when the implementation changes, this page changes
          with it. The{' '}
          <Link href="/terms" className={LINK}>
            terms
          </Link>{' '}
          cover the rules for using both.
        </p>

        <h2 className={SECTION_HEADING}>Storage this site always uses</h2>
        <p className={BODY}>
          The site sets no cookies. It uses three <code>localStorage</code> entries, all in the <strong>necessary</strong> category, because
          they only remember choices you made on this device: <code>theme</code> (your light/dark preference),{' '}
          <code>docs-sidebar-collapsed</code> (your sidebar preference), and <code>hf-consent</code> (your privacy choice itself, including
          when you made it). They stay until you change them, withdraw them, or clear your browser storage, and they are never transmitted
          anywhere.
        </p>

        <h2 className={SECTION_HEADING}>Optional measurement and consent</h2>
        {analyticsConfigured ? (
          <p className={BODY}>
            This deployment has Google Analytics 4 configured. It runs under Google Consent Mode v2 in <em>basic</em> mode with two separate
            optional categories: <strong>analytics</strong> (controls Google Analytics measurement: page views and a small set of product
            events such as opening a demo or following a documentation link) and <strong>advertising</strong> (controls Google Ads
            conversion measurement, advertising storage, advertising user data, and ad personalization
            {adsConfigured ? '' : '; no Google Ads account is currently configured, so nothing in this category is active even if granted'}
            ). Both categories default to denied for every visitor, worldwide: the site deliberately applies the conservative default
            globally instead of guessing your legal region. Until you grant a category, the Google tag library is not even loaded: no
            analytics or advertising request leaves the page, cookieless or otherwise. If you grant analytics, Google Analytics may set its
            own identifiers and receives page paths, event names with their fixed parameters (demo slugs, package names, link locations;
            never anything you type), and standard request metadata. You can change or withdraw your choice at any time from the Privacy
            settings control in the footer; withdrawal stops all future optional collection immediately.
          </p>
        ) : (
          <p className={BODY}>
            In this deployment <strong>no analytics or advertising is active at all</strong>. The measurement integration exists in the code
            but is dormant: without a configured measurement ID it renders nothing, loads no Google script, sends no request, and sets no
            identifier, which is also why you see no consent banner. If a future deployment activates Google Analytics or Google Ads, the
            consent experience switches on automatically with both optional categories denied by default, and this page will describe the
            active configuration.
          </p>
        )}

        <h2 className={SECTION_HEADING}>Embedded demos</h2>
        <p className={BODY}>
          The live demos on this site are independent applications embedded through the HyperFrontend protocol. The demo applications
          themselves load no analytics of any kind. Only this site (the host) reports measurement, so a demo session is never counted twice,
          whether it runs embedded in the gallery, in a dialog, in a popup, or not at all.
        </p>

        <h2 className={SECTION_HEADING}>Your controls</h2>
        <p className={BODY}>
          {analyticsConfigured
            ? 'Use the button below (also in the footer of every page) to review, change, or withdraw your consent choice:'
            : 'There is nothing to opt out of right now. If optional measurement is ever activated, a consent banner will ask first, and a persistent Privacy settings control will appear in the footer of every page.'}
        </p>
        {analyticsConfigured ? (
          <div className="mt-4">
            <ConsentSettingsButton className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:border-primary-400 hover:text-primary-600 dark:border-slate-600 dark:text-slate-200 dark:hover:border-primary-500 dark:hover:text-primary-400" />
          </div>
        ) : null}

        <h2 id="forge" className={`${SECTION_HEADING} scroll-mt-24`}>
          Forge, the Git host at git.hyperfrontend.dev
        </h2>
        <p className={BODY}>
          Forge is the Git host this project runs for its own source code at <code>git.hyperfrontend.dev</code>. Anyone can read and clone
          its public repositories without an account. Signing in is needed only to see your profile, to make access tokens for Git, and to
          work on a repository an owner has made you a collaborator of. Sign-in is through Google. This part of the page says what Forge
          receives from Google, what it keeps, where, for how long, and who can see it.
        </p>

        <h3 className={SUB_HEADING}>What Forge asks Google for</h3>
        <p className={BODY}>
          Forge asks Google for two scopes: <code>openid</code> and <code>profile</code>. These are the basic scopes of signing in. Forge
          does not ask for your email address, and asks for no access to your mail, files, contacts, calendar or any other Google service.
        </p>
        <p className={BODY}>
          When you sign in, Google sends Forge a signed statement of who you are (an ID token). Forge checks it and reads two things from
          it:
        </p>
        <ul className={LIST}>
          <li>
            <strong>Your subject:</strong> the permanent id Google gives your account for this app. It is how Forge recognizes you the next
            time.
          </li>
          <li>
            <strong>Your name:</strong> the display name on your Google account, with control characters removed and cut to 100 characters.
          </li>
        </ul>
        <p className={BODY}>
          Anything else in the ID token, such as your profile picture, is ignored and not stored. Google also offers Forge an access token
          for its APIs during sign-in; Forge throws it away without using it, and keeps no Google access or refresh token at all. Forge
          therefore cannot act on your Google account or read anything from it after you have signed in.
        </p>

        <h3 className={SUB_HEADING}>How Forge uses it</h3>
        <ul className={LIST}>
          <li>
            <strong>Your subject</strong> identifies you. Forge derives your profile id from it (a hash of Google&apos;s issuer address and
            your subject), and uses both to decide what you may do: which repositories you can push to, and which tokens are yours.
          </li>
          <li>
            <strong>Your name</strong> is shown on your own profile page and to the instance&apos;s owners. If you push to a repository,
            your name and profile id go into the push event Forge sends to that repository&apos;s webhooks, if it has any.
          </li>
        </ul>
        <p className={BODY}>
          Forge uses Google user data only to sign you in and to run the features described here. It does not sell it, does not use it for
          advertising, does not use it to train AI or machine-learning models, and gives it to no one except as listed under &ldquo;Who can
          see it&rdquo; below. Its handling of data from Google follows the{' '}
          <a
            href="https://developers.google.com/terms/api-services-user-data-policy"
            target="_blank"
            rel="noopener noreferrer"
            className={LINK}
          >
            Google API Services User Data Policy
          </a>
          .
        </p>

        <h3 className={SUB_HEADING}>What Forge keeps</h3>
        <ul className={LIST}>
          <li>
            <strong>Your profile:</strong> Google&apos;s issuer address, your subject, your name, and the times of your first and last
            sign-in. Each sign-in updates the name and the time of the last sign-in.
          </li>
          <li>
            <strong>Your session:</strong> a cookie in your browser, <code>__Host-session</code>, encrypted, marked <code>HttpOnly</code>{' '}
            and <code>Secure</code>, which holds your issuer and subject. It ends after an hour without use, twelve hours after you signed
            in in any case, or when you sign out. A second, short-lived cookie holds the state of a sign-in for at most ten minutes while
            you are at Google.
          </li>
          <li>
            <strong>Access tokens you make:</strong> their name, scopes, creation and expiry times, your profile id and subject. Forge keeps
            only a SHA-256 digest of each token, never the token itself.
          </li>
          <li>
            <strong>Collaborations:</strong> which repositories an owner has made you a collaborator of, and when.
          </li>
          <li>
            <strong>An audit log</strong> of what was done: each sign-in (the time, Google&apos;s issuer address, your subject, your profile
            id, and whether the sign-in made a new profile), each token made, revoked or deleted after it expired (a deleted token&apos;s
            entry keeps the name you gave it), each change of collaborators, each push, and each deletion of a profile (with its issuer
            address and subject). Your name is not in it.
          </li>
        </ul>
        <p className={BODY}>
          Commits carry the name and email address you configured in Git, not your Google account&apos;s. Forge&apos;s pages show a
          commit&apos;s author name and never the email address, but anyone who clones a public repository receives both, as with any Git
          host.
        </p>

        <h3 className={SUB_HEADING}>Where it is kept</h3>
        <p className={BODY}>
          Everything above except the session cookies is kept in one SQLite database on the volume of the Forge instance, which runs on
          Railway, the project&apos;s hosting provider. Once a day Forge writes a backup set to a directory on the same volume. A backup set
          holds a full copy of the database, and so a copy of every profile, token record, collaboration and audit entry in it, along with
          the repositories.
        </p>

        <h3 className={SUB_HEADING}>How long it is kept</h3>
        <ul className={LIST}>
          <li>
            <strong>Your profile</strong> is deleted automatically 180 days after your last sign-in, unless you are one of the
            instance&apos;s owners, hold a token that has not expired, or are a collaborator on a repository. It is kept as long as any of
            those holds. Its expired tokens are deleted with it. You can also delete it yourself at any time (see Your choices below).
          </li>
          <li>
            <strong>A token&apos;s record</strong> is deleted when you revoke the token, when your profile is deleted, and otherwise 30 days
            after the token expired.
          </li>
          <li>
            <strong>The audit log</strong> has no expiry: its entries are kept for as long as the instance runs.
          </li>
          <li>
            <strong>Backup sets</strong> are kept for the last 30 days, plus one for each of the last 12 months. Something deleted from the
            database therefore stays in the backup sets written before the deletion, for up to about a year.
          </li>
        </ul>

        <h3 className={SUB_HEADING}>Who can see it</h3>
        <ul className={LIST}>
          <li>
            <strong>You:</strong> your profile page shows your name, Google&apos;s issuer address, your subject, your profile id, your
            repositories and your tokens.
          </li>
          <li>
            <strong>The instance&apos;s owners</strong>, today the project&apos;s maintainer: through the owner&apos;s interface they can
            list profiles (profile id, issuer, subject, name, time of last sign-in) and read the audit log. With access to the server they
            can read everything stored.
          </li>
          <li>
            <strong>A repository&apos;s webhooks:</strong> a push event names the pusher by profile id and name. Webhooks can only be sent
            to sites the instance&apos;s settings allow, which today is GitHub alone.
          </li>
          <li>
            <strong>Railway</strong> stores the volume and carries the traffic, as the hosting provider.
          </li>
        </ul>
        <p className={BODY}>Nobody else receives data from Forge.</p>

        <h3 className={SUB_HEADING}>What Forge records about every visitor</h3>
        <p className={BODY}>
          Signed in or not, Forge reads the network address each request comes from, to enforce its limits. It counts requests and
          downloaded bytes against the address (an IPv6 address by its /64 range); those counters expire on their own, a day&apos;s download
          count after two days. An address that asks for paths that only attack tools ask for, or that keeps exceeding the limits, is
          reported with the request&apos;s method and path to the project&apos;s shield service, which can block it for a time or
          permanently, on this project&apos;s other services too. Forge&apos;s request logs record the route, the status and the time taken,
          never your address or your account, and are kept for seven days in the project&apos;s log store, which is not reachable from the
          internet.
        </p>

        <h3 className={SUB_HEADING}>How it is protected</h3>
        <p className={BODY}>
          Forge is served only over HTTPS. Session cookies are encrypted and cannot be read by scripts. Tokens are stored only as digests.
          The database, the backup sets and the logs are reachable only by the instance itself and its owners.
        </p>

        <h3 className={SUB_HEADING}>Your choices</h3>
        <ul className={LIST}>
          <li>You do not need an account to read or clone public repositories.</li>
          <li>You can sign out at any time, and revoke any token from your profile page.</li>
          <li>
            You can remove Forge&apos;s access from your Google account at{' '}
            <a href="https://myaccount.google.com/connections" target="_blank" rel="noopener noreferrer" className={LINK}>
              myaccount.google.com/connections
            </a>
            . That stops future sign-ins; since Forge holds no Google token, there is nothing else on Google&apos;s side to withdraw.
          </li>
          <li>
            You can delete your profile yourself from your profile page, at any time, with the &ldquo;Delete my profile&rdquo; form. The
            instance&apos;s owner can also delete it on your request: write to{' '}
            <a href={`mailto:${SUPPORT_EMAIL}`} className={LINK}>
              {SUPPORT_EMAIL}
            </a>
            , which is also where to ask what Forge holds about you. Either way Forge ends your sessions, revokes your tokens, removes your
            collaborations and then deletes your profile with your name. Some things stay: the audit log&apos;s entries, which keep your
            issuer address and subject; the names and email addresses Git wrote into commits, which are the repositories&apos; content;
            webhook deliveries already sent, and your name in deliveries still waiting to be sent, until they are sent or given up; and the
            backup sets written before the deletion, until they expire as described above. Signing in again makes a new, empty profile.
          </li>
        </ul>

        <h3 className={SUB_HEADING}>Children</h3>
        <p className={BODY}>Forge is a tool for software developers and is not directed at children.</p>

        <h3 className={SUB_HEADING}>Changes</h3>
        <p className={BODY}>
          When Forge changes what it does with your data, this page changes before the new behaviour is deployed, and the date at the top
          changes with it.
        </p>
      </main>
      <Footer />
    </div>
  )
}
