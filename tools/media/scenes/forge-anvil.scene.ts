import { anvilStage } from '../src/anvil/stage'
import { defineScriptedScene } from '../src/scene/define-scene'
import { packageIdentity } from './lib/identity'

/** The package's hue and mark. */
const identity = packageIdentity('forge')

/**
 * Three unlike pieces go onto one anvil and leave as the same bar.
 *
 * The package's claim is that a repository on any host is held in one shape,
 * so the frame draws shapes. The anvil is the package's mark, enlarged, with
 * a hammer raised over it. A piece is thrown in from the left and lands
 * over a host's name, and no two pieces are cut from the same family of
 * outline: one is all diagonals, one all right angles, one all curves. Each
 * is thrown up onto the face and struck once: the face lights, sparks fly,
 * the anvil is driven down and rings back, the host's name goes, and what
 * lies on the face is the mark's own filled bar. The bar cools there, from
 * white through amber and violet to the accent, and is thrown to the right.
 * Three unlike things go in and three identical things come to rest in an
 * even row over the one type's name. The loop ends on the
 * frame it starts from: the row complete and the first piece waiting again.
 *
 * Verified on 2026-12-06 against `libs/forge/src/hosts/resolve.ts`
 * (`repositoryAt` takes a remote as text and answers a `RepositoryAddress`
 * or `null`, whichever known host the remote names),
 * `libs/forge/src/address/types.ts` (`RepositoryAddress` is one interface
 * with a host description, a path and a base, and no member that differs by
 * host), `libs/forge/src/hosts/index.ts` and
 * `libs/forge/src/address/index.ts` (both names are exported), and the
 * `hostnames` of `libs/forge/src/github/address.ts`,
 * `libs/forge/src/gitlab/address.ts` and `libs/forge/src/forgejo/address.ts`
 * (`github.com`, `gitlab.com` and `codeberg.org` are each known by name).
 * The three outlines, the hammer and the timing are the scene's own.
 */
export default defineScriptedScene({
  slug: 'forge-anvil',
  asset: 'hero',
  outputs: ['gif', 'still'],
  profile: 'compact',
  hue: identity.hue,
  stage: anvilStage,
  holdMs: 1_600,
  gif: { colours: 56, lossy: 60, maxBytes: 270_000 },
  stills: [{ name: 'poster', atMs: 5_100, format: 'webp', quality: 82, maxBytes: 40_000 }],
  config: {
    mark: identity.mark,
    reader: 'repositoryAt',
    shape: 'RepositoryAddress',
    pieces: [
      { host: 'github.com', outline: 'shard', strikeAtMs: 850 },
      { host: 'gitlab.com', outline: 'steps', strikeAtMs: 2_350 },
      { host: 'codeberg.org', outline: 'pebble', strikeAtMs: 3_850 },
    ],
    restMs: 217,
  },
})
