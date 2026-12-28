import type { DocumentDescriptor } from '../document-model'

/**
 * The downloads page as a document: what its Markdown counterpart is published under, and what an assistant is told it is.
 *
 * The route carries no trailing slash, as every document route does, so the
 * counterpart is `/docs/downloads.md`.
 */
export const DOWNLOADS_DOCUMENT: DocumentDescriptor = {
  route: '/docs/downloads',
  title: 'Downloads',
  subject: 'the npm download statistics of the HyperFrontend packages',
  kind: 'page',
}

/** One line describing the page, for the `llms.txt` entry. */
export const DOWNLOADS_SUMMARY =
  'npm download history of every published HyperFrontend package: totals, growth, rankings and releases, with how the figures are collected and what they cannot tell you.'
