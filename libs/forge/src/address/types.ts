/** The branch a repository names as its default, whatever its name is. */
export interface DefaultRevision {
  /** Always `default`. */
  readonly kind: 'default'
}

/** A branch or a tag, by its short name. */
export interface NamedRevision {
  /** Whether the name is a branch's or a tag's. */
  readonly kind: 'branch' | 'tag'
  /** The short name: `main`, `v1.2.0`. Never a full ref. */
  readonly name: string
}

/** One commit, by its id. */
export interface CommitRevision {
  /** Always `commit`. */
  readonly kind: 'commit'
  /** The commit's id, whole or shortened. */
  readonly id: string
}

/** A point in a repository's history, with the kind a host needs to write it into an address. */
export type Revision = DefaultRevision | NamedRevision | CommitRevision

/** Which host a repository is on. */
export interface HostDescription {
  /** The key of the software the host runs, or `custom` for addresses a caller formats itself. Opaque to this entry. */
  readonly kind: string
  /** Scheme and authority, a port included when it is not the scheme's own, without a trailing slash. */
  readonly origin: string
  /** Whether issues and change requests share one count (`shared`), have a count each (`separate`), or the host has neither (`none`). */
  readonly numbering: 'shared' | 'separate' | 'none'
}

/** One repository on one host. */
export interface RepositoryAddress {
  /** The host the repository is on. */
  readonly host: HostDescription
  /** Everything below the origin, as the remote gave it: any depth, no leading or trailing slash, no `.git`. */
  readonly path: string
  /** The address of the repository's home page: the origin, a slash, the path. */
  readonly base: string
}

/** The lines of a file an address points at. */
export interface LineRange {
  /** The first line, counted from 1. */
  readonly from: number
  /** The last line, or `null` for the one line `from` names. */
  readonly to: number | null
}

/** A file at a point in history. */
export interface FileTarget {
  /** The point in history the file is read at. */
  readonly revision: Revision
  /** Repository-relative, forward slashes. */
  readonly path: string
  /** Lines to point at. An address of the file's bytes ignores it. */
  readonly lines?: LineRange
}

/** A directory at a point in history. */
export interface DirectoryTarget {
  /** The point in history the directory is read at. */
  readonly revision: Revision
  /** Repository-relative, forward slashes. Empty for the repository's root. */
  readonly path: string
}

/** What a new issue's form is opened with. A host drops what its form cannot take. */
export interface NewIssue {
  /** The title the form starts with. */
  readonly title?: string
  /** The body the form starts with. */
  readonly body?: string
  /** Labels the form starts with, by name. */
  readonly labels?: readonly string[]
  /** The name of a form or template the repository defines. */
  readonly template?: string
  /** Values for a form's own fields, by field id. */
  readonly fields?: Readonly<Record<string, string>>
}

/** An address of a file or a directory, read back. */
export interface ReadAddress {
  /** Whether the address names a file or a directory. */
  readonly kind: 'file' | 'directory'
  /** Repository-relative, forward slashes. Empty for the repository's root. */
  readonly path: string
}

/**
 * The addresses of one repository. An answer of `null` means the host has no such page, or nobody knows its shape.
 * A name, an id and a path are text, not address text: each is written percent-encoded where a character needs it.
 */
export interface WebAddresses {
  /** The repository every address is written for. */
  readonly repository: RepositoryAddress
  /** The address Git clones from over HTTP. */
  clone(): string | null
  /** The page of one commit. */
  commit(id: string): string | null
  /** The page that shows what changed from one point in history to another. */
  compare(from: Revision, to: Revision): string | null
  /** The page that shows a file, at a line or a range of lines when the target names them. */
  file(target: FileTarget): string | null
  /** The page that lists a directory. */
  directory(target: DirectoryTarget): string | null
  /** The address that answers a file's bytes. */
  raw(target: FileTarget): string | null
  /** The page of one issue. */
  issue(id: string): string | null
  /** The form that opens a new issue, filled in with what the host's form can take. */
  newIssue(issue?: NewIssue): string | null
  /** The page of one change request. */
  changeRequest(id: string): string | null
  /** The file or the directory an address of this repository names, or `null` when it names neither or the address cannot say which. */
  read(address: string): ReadAddress | null
}

/** A Git remote or a manifest's repository URL, taken apart without knowing the host. */
export interface ParsedRemote {
  /** How the remote is reached. A `git://` remote is read as `https`. */
  readonly protocol: 'https' | 'http' | 'ssh'
  /** The host's name, in lower case. */
  readonly hostname: string
  /** The port the remote names, or `null`. For an SSH remote it is the SSH port and says nothing about the web. */
  readonly port: number | null
  /** Everything after the host, no leading or trailing slash, no `.git`. */
  readonly path: string
}

/** What a provider's address module exports. */
export interface AddressScheme {
  /** The key the scheme is registered under. */
  readonly kind: string
  /** How the provider counts issues and change requests. */
  readonly numbering: HostDescription['numbering']
  /** Whether a hostname is this provider's: by its own names (`exact`), or by its naming habit, as a self-managed instance has (`likely`). */
  claims(hostname: string): 'exact' | 'likely' | null
  /** The hostnames of the exact claims, for a list. */
  readonly hostnames: readonly string[]
  /** The repository a remote names on this host at a web origin, or `null` when its path is not a repository's. */
  repository(remote: ParsedRemote, origin: string): RepositoryAddress | null
  /** The repository a page's address belongs to. */
  repositoryOfPage(page: URL): RepositoryAddress | null
  /** The addresses of one repository of this provider. */
  addresses(repository: RepositoryAddress): WebAddresses
}

/** The repository a caller writes its own addresses for. */
export interface CustomRepository {
  /** The address of the repository's home page. The origin and the path are read from it. */
  readonly base: string
  /** How the host counts issues and change requests. `none` when left out. */
  readonly numbering?: HostDescription['numbering']
}
