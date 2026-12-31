/**
 * Where the site's feedback pages live: the deletion page and the privacy section that explains feedback.
 *
 * @module lib/feedback/feedback-routes
 */

/** Site-relative route of the page that deletes a report by its code, with the trailing slash the site serves every route under. */
export const FEEDBACK_DELETION_ROUTE = '/privacy/delete-feedback/'

/** Id of the feedback section of the privacy page. */
export const FEEDBACK_PRIVACY_ANCHOR = 'feedback'

/** Link to the feedback section of the privacy page. */
export const FEEDBACK_PRIVACY_HREF = `/privacy/#${FEEDBACK_PRIVACY_ANCHOR}`
