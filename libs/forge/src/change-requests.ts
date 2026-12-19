/** The side of a change request that proposes the change. */
export interface ChangeRequestHead {
  /** The short name of the branch the change is on. */
  readonly branch: string
  /** The commit the branch is at. */
  readonly commit: string
  /** Whether the head is in another repository than the base. */
  readonly fork: boolean
}

/** The side of a change request the change is proposed to. */
export interface ChangeRequestBase {
  /** The short name of the branch the change would land on. */
  readonly branch: string
}

/** A proposed change, as a host holds it. */
export interface ChangeRequest {
  /** The host's name for it, as text. */
  readonly id: string
  /** The address of its page. */
  readonly url: string
  /** Its title. */
  readonly title: string
  /** Whether it is still proposed, landed, or was given up. */
  readonly state: 'open' | 'merged' | 'closed'
  /** The side that proposes the change. */
  readonly head: ChangeRequestHead
  /** The side the change is proposed to. */
  readonly base: ChangeRequestBase
  /** The labels it carries, by name. */
  readonly labels: readonly string[]
}

/** What a change request is opened with. */
export interface NewChangeRequest {
  /** The short name of the branch that holds the change, in this repository. */
  readonly headBranch: string
  /** The short name of the branch the change is proposed to. */
  readonly baseBranch: string
  /** The title. */
  readonly title: string
  /** The description, as Markdown. */
  readonly body: string
}

/** What a host's change requests are opened with, beside its environment. */
export interface ChangeRequestOptions {
  /**
   * What the marker of every note starts with, before its key: 1 to 32 lower-case letters, digits, hyphens and colons, the first a letter
   * or a digit. `forge-note:` when omitted, so a note of the key `checks` starts `<!-- forge-note:checks -->`. Notes kept under one prefix
   * are not found under another.
   */
  readonly notePrefix?: string
}

/**
 * The few things asked of a host's proposed changes: which one a branch or a commit belongs to, what it carries, a note kept on it,
 * and opening one. Every member resolves `null` for a change request that is not there and rejects with a `ForgeError` for a call that failed.
 */
export interface ChangeRequests {
  /** Opens one. Rejects `refused` when the host will not, an open one for the same head and base included: a caller asks `find` with both first. */
  open(request: NewChangeRequest): Promise<ChangeRequest>
  /**
   * The open change request whose head is a branch of this repository, never a fork's branch of the same name. One head may have an open one
   * per base: with a base, the one proposed to it; without, the one opened last.
   */
  find(headBranch: string, baseBranch?: string): Promise<ChangeRequest | null>
  /** The change request a host names by an id. */
  get(id: string): Promise<ChangeRequest | null>
  /**
   * The change request whose merge put a commit on its base branch. Null for a commit pushed directly, and where the host cannot say,
   * which may last a few seconds after the merge.
   */
  forCommit(commit: string): Promise<ChangeRequest | null>
  /** Keeps at most one note per key on a change request: replaces it, or removes it when the body is null. */
  setNote(id: string, key: string, body: string | null): Promise<void>
}
