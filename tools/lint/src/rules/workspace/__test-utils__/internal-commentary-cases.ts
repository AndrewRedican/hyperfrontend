/**
 * The regression corpus of the internal-commentary rules: passages that are commentary, each with
 * the phrase a report names and its kind, and passages that only resemble commentary. Real
 * passages come from package documentation; the rest vary them.
 *
 * @module rules/workspace/__test-utils__/internal-commentary-cases
 */

import type { CommentaryKind } from '../shared/internal-commentary.ts'

/** A passage the rules report, and the phrase they name. */
export interface CommentaryCase {
  /** What the case shows. */
  readonly name: string
  /** One line of prose. */
  readonly text: string
  /** The phrase reported, as written. */
  readonly phrase: string
  /** Its kind. */
  readonly kind: CommentaryKind
}

/** A passage the rules leave alone. */
export interface LegitimateCase {
  /** What the case shows. */
  readonly name: string
  /** One line of prose. */
  readonly text: string
}

/**
 *
 */
export const COMMENTARY: readonly CommentaryCase[] = [
  {
    name: 'a numbered decision with a locking verb',
    text: 'Bundle each dependency once per output format. Locked per Decision #38 (overview).',
    phrase: 'Locked per Decision',
    kind: 'decision',
  },
  {
    name: 'a parenthesised decision number',
    text: 'Each worker runs as a forked child process (Decision #39).',
    phrase: 'Decision #39',
    kind: 'decision',
  },
  {
    name: 'a decision named by letter and number',
    text: 'Matches decision D8: the steps run in order.',
    phrase: 'decision D8',
    kind: 'decision',
  },
  { name: 'a bare decision identifier in parentheses', text: 'Default ordered step list (D8).', phrase: '(D8)', kind: 'decision' },
  { name: 'a lettered decision identifier', text: 'The commit runs by default (D15c).', phrase: '(D15c)', kind: 'decision' },
  { name: 'an architecture decision record', text: 'The cache is per process, see ADR-4.', phrase: 'ADR-4', kind: 'decision' },
  {
    name: 'a locking verb without a number',
    text: 'The order was settled by the plan and stays.',
    phrase: 'settled by the plan',
    kind: 'decision',
  },
  {
    name: 'a dotted phase before a measurement',
    text: 'Memory stays bounded (the empirical pre-Phase-11.8 spike was 1.8 GB).',
    phrase: 'pre-Phase',
    kind: 'plan',
  },
  { name: 'a numbered phase', text: 'Turn it on to enable Phase 4.', phrase: 'Phase 4', kind: 'plan' },
  { name: 'a workstream', text: 'The adapters belong to the hosting workstream.', phrase: 'workstream', kind: 'plan' },
  { name: 'a numbered milestone', text: 'Signing arrives with milestone 3.', phrase: 'milestone 3', kind: 'plan' },
  { name: 'a numbered task', text: 'This closes task #12 of the migration.', phrase: 'task #12', kind: 'plan' },
  { name: 'a later pull request', text: 'Retries will follow in a follow-up PR.', phrase: 'in a follow-up PR', kind: 'plan' },
  { name: 'an unimplemented promise', text: 'Streaming is coming soon.', phrase: 'coming soon', kind: 'plan' },
  { name: 'an untested admission', text: 'The Windows path is not yet tested.', phrase: 'not yet tested', kind: 'plan' },
  { name: 'an agreement', text: 'As agreed, the cache never expires.', phrase: 'As agreed', kind: 'agreement' },
  { name: 'a decision taken by people', text: 'We decided to keep the old format.', phrase: 'We decided', kind: 'agreement' },
  {
    name: 'a mandate from the owner',
    text: "Do not modify without the owner's say-so.",
    phrase: "the owner's say-so",
    kind: 'agreement',
  },
  { name: 'a request from a person', text: 'The table is sorted as the user requested.', phrase: 'as the user requested', kind: 'agent' },
  { name: 'a handover note', text: 'See the handover notes for the remaining work.', phrase: 'handover notes', kind: 'agent' },
  {
    name: 'a first-person change report',
    text: 'I have refactored the loader to read lazily.',
    phrase: 'I have refactored',
    kind: 'agent',
  },
  { name: 'a prose TODO marker', text: 'TODO: document the retry policy.', phrase: 'TODO', kind: 'agent' },
  { name: 'a reference to the change at hand', text: 'This pull request moves the parser.', phrase: 'This pull request', kind: 'agent' },
  {
    name: 'a dated remark',
    text: 'At the time of writing, three hosts are supported.',
    phrase: 'At the time of writing',
    kind: 'temporary',
  },
  { name: 'an empty placeholder', text: 'It is empty today; keep it in step with the package.', phrase: 'empty today', kind: 'temporary' },
  { name: 'a temporary workaround', text: 'A temporary workaround pins the version.', phrase: 'temporary workaround', kind: 'temporary' },
  { name: 'material on its way out', text: 'Legacy files that are being phased out.', phrase: 'being phased out', kind: 'temporary' },
  {
    name: 'a setup-time remark',
    text: 'During initial setup when the structure is being developed.',
    phrase: 'During initial setup',
    kind: 'temporary',
  },
  {
    name: 'unchanged behaviour',
    text: 'A project that leaves it unset runs exactly as before.',
    phrase: 'exactly as before',
    kind: 'history',
  },
  {
    name: 'unchanged behaviour, plural',
    text: 'The checks of the tree run as they did before.',
    phrase: 'as they did before',
    kind: 'history',
  },
  { name: 'unchanged compilation', text: 'The call compiles as it did.', phrase: 'compiles as it did', kind: 'history' },
  { name: 'an existing flow', text: 'Workspace packages are inlined per the existing flow.', phrase: 'per the existing', kind: 'history' },
  { name: 'a leftover', text: 'It reports a region left over from before the build.', phrase: 'left over from before', kind: 'history' },
  {
    name: 'what used to carry it',
    text: 'The marks sit where the badges carried them before.',
    phrase: 'carried them before',
    kind: 'history',
  },
  {
    name: 'an episode of this repository',
    text: 'The workspace had already reached the point where settings drifted.',
    phrase: 'had already reached the point',
    kind: 'history',
  },
  {
    name: 'a change that landed',
    text: 'Now that the scanner has landed the rule is fast.',
    phrase: 'Now that the scanner has landed',
    kind: 'history',
  },
  {
    name: 'a measurement of this workspace',
    text: "Measured on this workspace's 2,052 examples, none failed.",
    phrase: 'Measured on this workspace',
    kind: 'insider',
  },
  {
    name: 'a sample nobody can see',
    text: 'The bound sits above the 95th percentile in a sample of nearly a thousand paragraphs.',
    phrase: 'in a sample of',
    kind: 'insider',
  },
  {
    name: 'sampled documentation',
    text: 'Past that width, sampled documentation holds only signatures.',
    phrase: 'sampled documentation',
    kind: 'insider',
  },
  {
    name: 'a share of existing material',
    text: 'Chosen so nine in ten existing headers already comply.',
    phrase: 'nine in ten existing',
    kind: 'insider',
  },
  {
    name: 'bounds read off published material',
    text: 'The bounds are set from the READMEs already published.',
    phrase: 'the READMEs already published',
    kind: 'insider',
  },
  { name: "the repository's own material", text: "This repository's own guides use it.", phrase: "This repository's own", kind: 'insider' },
]

/**
 *
 */
export const LEGITIMATE: readonly LegitimateCase[] = [
  { name: 'a hand-over function', text: 'The command line calls handOver with the invocation.' },
  { name: 'an instance owner', text: "The token is issued to the first owner the settings list, at the owner's request." },
  { name: 'a change request that landed', text: 'A merge request that is locked is being merged and has not landed yet.' },
  { name: 'a feature session', text: 'The frame stays hidden until the next session opens.' },
  { name: 'an HTTP request', text: 'A response that serves no file is matched by its path as requested.' },
  { name: 'a task runner', text: 'The runner retries the task when the task fails.' },
  { name: 'a step of a tutorial', text: 'Step 1: install the package. Step 2: run the command.' },
  { name: 'a decision of the code', text: 'The origin decision is made once per frame.' },
  { name: 'an unverified token', text: 'The id token as the provider sent it, not yet verified.' },
  { name: 'a decision taken earlier', text: 'How the turn ended, as decided then or earlier.' },
  { name: 'a release that lands', text: 'A dependent on an unpublished version breaks until the release lands.' },
  { name: 'a resolution before a change', text: 'The task resolves as it did before the change.' },
  { name: 'a repository counted', text: 'The transfer counted against the repository.' },
  { name: 'previous and no longer', text: 'A previously stored token that is no longer valid is refused.' },
  { name: 'an upgrade note', text: 'Since 2.0 the default is strict; set loose to keep the earlier behaviour.' },
  { name: 'a TODO discussed as a word', text: 'The rule reports a TODO in a comment, in any spelling.' },
  { name: 'a protocol phase without a number', text: 'The handshake phase ends when both keys are known.' },
  { name: 'an instruction to leave a field for now', text: 'Leave the owners list empty for now and fill it after the first sign-in.' },
]
