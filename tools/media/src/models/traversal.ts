/** One box of the diagram: what it is, and the line under it. */
export interface TraversalNode {
  /** The box's name. */
  title: string
  /** The line under the name, when the box needs one. */
  note?: string
}

/** One node kind the traversal visits, and how many rule listeners wait on it. */
export interface TraversalKind {
  /** The node kind, as the tree names it, such as `CallExpression`. */
  kind: string
  /** How many rules listen for it, drawn as that many dots. */
  listeners: number
}

/** Everything a scene tells the traversal stage. */
export interface TraversalConfig {
  /** Where the enabled rules are chosen. */
  config: TraversalNode
  /** The rules the configuration enables. */
  rules: TraversalNode
  /** What the edge from the configuration to the rules says. */
  selects: string
  /** The file being linted. */
  source: TraversalNode
  /** The language parser. */
  parser: TraversalNode
  /** The single walk of the tree. */
  traversal: TraversalNode
  /** The node kinds the walk dispatches to, each with its listeners. */
  kinds: readonly TraversalKind[]
  /** What comes out: reports and fixes. */
  output: TraversalNode
  /** What the fix loop's return edge says. */
  loop: string
}
