/**
 * Window event announcing that a document's heading anchors are in the DOM.
 *
 * Prose rendered from markdown arrives with its heading ids already written,
 * and the copy-link anchors beside them are attached in a client effect once
 * it has mounted, which also moves each heading into the flex layout the
 * anchor sits in. Anything that measures headings therefore reads them again
 * once that effect has run. The component that attaches the anchors says so
 * when it is done, which is cheaper and more honest than polling.
 *
 * Pages whose headings are rendered by components never fire it, and never
 * need to: their anchors exist before any listener runs.
 */
export const CONTENT_ANCHORS_EVENT = 'hyperfrontend:content-anchors'
