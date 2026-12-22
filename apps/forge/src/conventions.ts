import type { ForgeConventions } from '@hyperfrontend/forge/service'
import { isConventionalCommit, parseConventionalCommit } from '@hyperfrontend/versioning/commits/parse'
import { compare } from '@hyperfrontend/versioning/semver/compare'
import { parseVersion } from '@hyperfrontend/versioning/semver/parse'

/**
 * How this repository writes its history, as the pages read it: a commit's subject is a conventional commit, classed by its type, and a
 * tag is a semantic version, ordered as one. A subject or a tag that is neither is left as Forge finds it.
 */
export const CONVENTIONS: ForgeConventions = {
  classify: (subject) => {
    if (!isConventionalCommit(subject)) return null
    const { type, breaking } = parseConventionalCommit(subject)
    return { type, breaking }
  },
  compareVersions: (one, other) => {
    const left = parseVersion(one)
    const right = parseVersion(other)
    return left.success && right.success ? compare(left.version, right.version) : null
  },
}
