import { overlayStage } from '../src/overlay/stage'
import { defineScriptedScene } from '../src/scene/define-scene'
import { packageIdentity } from './lib/identity'

/** The package's hue and mark. */
const identity = packageIdentity('ui-utils')

/**
 * The quick start, run a step at a time beside the page it runs on.
 *
 * An embed that draws over somebody else's page has two jobs: stay on the
 * element it decorates while that element and the page move, and leave
 * nothing behind when it goes. Every call that adds something hands back the
 * function that removes it, so the trays under the page fill one node at a
 * time and empty in the same three calls.
 *
 * The listeners are the following's own: `syncElementDimensions` observes the
 * widget's size and listens for scroll and resize on the window, so the
 * widget growing wakes the observer and the page scrolling wakes the scroll
 * listener. The window never resizes here, so its listener never lights.
 * `show` runs after the following starts so the fade happens in place.
 *
 * Verified against `libs/utils/ui/src/style/stylesheets.ts`
 * (`addStylesheet` returns the element and its remover),
 * `libs/utils/ui/src/element/create-element.ts` (`attachTo`, `show` and
 * `detachFromParent` on the returned wrapper) and
 * `libs/utils/ui/src/element/sync-element-dimensions.ts` (the size and
 * position copied on every observed resize and every scroll or resize of the
 * window, all three removed by the returned function) on 2026-12-30.
 */
export default defineScriptedScene({
  slug: 'ui-utils-overlay',
  asset: 'hero',
  outputs: ['gif', 'still'],
  profile: 'compact',
  hue: identity.hue,
  stage: overlayStage,
  holdMs: 1_800,
  gif: { colours: 56, lossy: 50, maxBytes: 900_000 },
  stills: [{ name: 'poster', atMs: 5_900, format: 'webp', quality: 82, maxBytes: 70_000 }],
  config: {
    mark: identity.mark,
    packageName: 'ui-utils',
    file: 'overlay.ts',
    showMs: 200,
    widget: '#third-party-widget',
    overlay: 'div.hf-hint',
    stylesheet: 'style#hf-hint',
    hostHead: 'link',
    hostBody: 'main',
    listeners: [{ name: 'ResizeObserver', wakesOn: 'resize' }, { name: 'scroll', wakesOn: 'scroll' }, { name: 'resize' }],
    listenersLabel: 'listening',
    steps: [
      { atMs: 600, effect: 'style', code: ['const [, removeStyles] =', "  addStylesheet(rules, 'hf-hint')"] },
      { atMs: 1_400, effect: 'create', code: ["const hint = createElement('div', attrs)"] },
      { atMs: 2_000, effect: 'attach', code: ['hint.attachTo(document.body)'] },
      { atMs: 2_700, effect: 'track', code: ['const stopTracking =', '  syncElementDimensions(widget, hint.ref)'] },
      { atMs: 3_500, effect: 'show', code: ['hint.show(200)'] },
      { atMs: 4_200, untilMs: 5_300, effect: 'resize', code: ['// … the widget grows'] },
      { atMs: 5_600, untilMs: 6_700, effect: 'scroll', code: ['// … the page scrolls'] },
      { atMs: 7_300, effect: 'untrack', code: ['stopTracking()'] },
      { atMs: 8_000, effect: 'detach', code: ['hint.detachFromParent()'] },
      { atMs: 8_700, effect: 'unstyle', code: ['removeStyles()'] },
    ],
  },
})
