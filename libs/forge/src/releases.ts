/** A released version's page, as a host holds it. */
export interface Release {
  /** The tag the release is of. */
  readonly tag: string
  /** The address of its page. */
  readonly url: string
}

/** What a release is created with. */
export interface NewRelease {
  /** A tag that exists on the host. */
  readonly tag: string
  /** The title of the page. */
  readonly title: string
  /** Markdown. */
  readonly notes: string
  /** Whether the host marks the release as not yet stable. */
  readonly prerelease: boolean
}

/** A file for a release, as bytes: an implementation need not share a file system with its caller. */
export interface ReleaseAsset {
  /** The name the file has on the release. */
  readonly name: string
  /** The media type the host serves it as. */
  readonly contentType: string
  /** How many bytes it is. */
  readonly size: number
  /** The bytes, from the start, each time it is called. */
  readonly content: () => AsyncIterable<Uint8Array>
}

/**
 * A page per released version, with files attached. Tags are Git's and are not in it.
 * Every member resolves `null` for a release that is not there and rejects with a `ForgeError` for a call that failed.
 */
export interface Releases {
  /** The release of a tag. */
  find(tag: string): Promise<Release | null>
  /** Creates the release of a tag. The release that exists is answered as it is. */
  create(release: NewRelease): Promise<Release>
  /** Attaches a file to a release, replacing one of the same name. Null where the host's releases hold no files. */
  readonly attach: ((tag: string, asset: ReleaseAsset) => Promise<void>) | null
}
