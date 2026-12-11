/** The key an earlier version of the page kept a reader's token for the CI host under. */
const TOKEN_KEY = 'hyperfrontend-github-token'

/** The prefix of every key an earlier version of the page kept copies of the CI host's answers under. */
const COPIES_PREFIX = 'hyperfrontend-ci:'

/**
 * Removes what earlier versions of the page left in a reader's browser: a token for the CI host's interface, which nothing reads
 * any more and no control is left to clear, and the copies of that interface's answers. A browser that blocks its storage is left alone.
 */
export function forgetEarlierSources(): void {
  try {
    const storage = window.localStorage
    const stale: string[] = []
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index)
      if (key !== null && (key === TOKEN_KEY || key.startsWith(COPIES_PREFIX))) stale.push(key)
    }
    for (const key of stale) storage.removeItem(key)
  } catch {
    // why: storage can be blocked, and what cannot be read cannot have been left behind for this page to send
  }
}
