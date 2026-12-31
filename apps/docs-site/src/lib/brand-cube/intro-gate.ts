/** Session storage key recording that this browser session has seen the construction. */
export const INTRO_SEEN_KEY = 'hf-cube-intro'

/** The root element's dataset key that hides the resting drawing until the construction starts. */
export const INTRO_ATTRIBUTE = 'cubeIntro'

/** The same marker as an HTML attribute name, for the stylesheet. */
export const INTRO_ATTRIBUTE_NAME = 'data-cube-intro'

/**
 * The script the page runs before the hero is painted. When the construction
 * is going to play it marks the root element, and the hero's stylesheet hides
 * the resting drawing, so a first visit never shows the finished mark and then
 * snaps back to an empty stage. Anything that goes wrong leaves the mark shown.
 */
export const INTRO_GATE_SCRIPT = `(function(){try{var n=navigator.connection;if(!sessionStorage.getItem('${INTRO_SEEN_KEY}')&&!matchMedia('(prefers-reduced-motion: reduce)').matches&&!(n&&n.saveData))document.documentElement.dataset.${INTRO_ATTRIBUTE}='pending'}catch(e){}})()`

/** The Network Information API's data saver flag, where the browser has one. */
interface NetworkInformation {
  /** Whether the reader asked for reduced data use. */
  saveData?: boolean
}

/** A navigator that may expose the Network Information API. */
interface NavigatorWithConnection extends Navigator {
  /** Present in Chromium browsers only. */
  connection?: NetworkInformation
}

/**
 * Whether the construction should play: not yet seen this session, motion not
 * reduced, data saver off. The same rule {@link INTRO_GATE_SCRIPT} applies
 * before paint, kept here for a client navigation, where that script never ran.
 * @returns True to play the construction
 */
export function introWanted(): boolean {
  try {
    const connection = (navigator as NavigatorWithConnection).connection
    return (
      sessionStorage.getItem(INTRO_SEEN_KEY) === null &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches &&
      connection?.saveData !== true
    )
  } catch {
    return false
  }
}

/** When this page load's construction began, shared by every mount of the stage. */
let startedAt: number | null = null

/**
 * When the construction began, starting it now if it should play and has not
 * yet. Every mount of the stage in one page load gets the same answer, so a
 * remount (a retried hydration, a fast refresh, strict mode) continues the
 * construction rather than skipping it, and the session is marked as having
 * seen it the moment it starts.
 * @param now - The current time, from `performance.now()`
 * @param duration - How long the construction lasts, in milliseconds
 * @returns The start time while the construction is still playing, otherwise null
 */
export function claimIntro(now: number, duration: number): number | null {
  if (startedAt === null && introWanted()) {
    startedAt = now
    try {
      sessionStorage.setItem(INTRO_SEEN_KEY, '1')
    } catch {
      // why: storage can be denied; the construction then simply plays again next visit
    }
  }
  return startedAt !== null && now - startedAt < duration ? startedAt : null
}
