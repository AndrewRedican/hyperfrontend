/**
 * Names a repository on any host and the addresses of its pages: a remote taken apart, the contract a host's address scheme meets, and addresses from a caller's own formatters.
 *
 * @module @hyperfrontend/forge/address
 */
export type {
  AddressScheme,
  CommitRevision,
  CustomRepository,
  DefaultRevision,
  DirectoryTarget,
  FileTarget,
  HostDescription,
  LineRange,
  NamedRevision,
  NewIssue,
  ParsedRemote,
  ReadAddress,
  RepositoryAddress,
  Revision,
  WebAddresses,
} from './types'
export { customAddresses } from './custom'
export { baseOf, originOf, parseRemote } from './remote'
