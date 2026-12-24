/**
 * The configuration the service-gateway service is built with: the immutable section holds the structural settings that are fixed when the service is built.
 *
 * The gateway has none: the services behind it, the names they answer for and the keys it sends are variables of its deployment, and the bounds
 * of a forwarded request are its code's.
 */
export default { immutable: {} }
