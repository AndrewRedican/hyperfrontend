/**
 * Secure vault for storing encrypted key-value pairs.
 */
export interface Vault {
  /** Encrypts a value and stores it under the label, replacing any value already there */
  readonly write: (label: string, value: string) => Promise<void>
  /** Decrypts the value stored under the label with the vault's password, or resolves to null when there is none */
  readonly read: (label: string, password: string) => Promise<string | null>
  /** Returns the vault's password on the first call and null on every call after it */
  readonly getPassword: () => string | null
  /** Closes the vault for good and clears its values and password from memory; every other member then throws, and closing again does nothing */
  readonly close: () => void
}
