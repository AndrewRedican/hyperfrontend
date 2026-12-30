# lib-isomorphic-docs

Require every platform's declaration of an isomorphic export to carry the same JSDoc.

## Rule Details

An isomorphic export is one contract with one implementation per platform; [`lib-isomorphic-entries`](./lib-isomorphic-entries.md) describes how a library declares them. Each platform's declaration is documented in full, so IntelliSense and the generated reference show the complete contract whichever entry point a consumer imports. Neither platform's documentation points to the other's.

This rule holds those documents to one text. For each value a mirrored entry's platforms declare separately, it compares, on every platform:

- the JSDoc block leading the declaration, every overload signature included
- the JSDoc blocks of the declaration's members, such as a class's methods

Blocks inside function bodies are implementation notes, and the rule leaves them out. Lines are compared with their indentation trimmed, so a block may sit at any depth.

Platform-specific facts belong in the entry module's header, the comment that carries `@module`. That is where one platform says it uses `node:crypto` and the other says it uses Web Crypto. The contract text stays the same on both.

The rule runs on every TypeScript module that declares an isomorphic export. It skips specs, `test.setup.ts` and `*.types.ts` files.

### Fixes and suggestions

When this platform's declaration has no JSDoc and every mirror that differs offers the same text, the fix copies that text, indented for the declaration.

Otherwise the rule makes no choice between platforms. It offers one suggestion per distinct mirror text, such as "Use the Node.js documentation", and the author picks.

## Examples

### ❌ Incorrect

`src/lib/digest/browser.ts`:

```typescript
/**
 * Hashes data with Web Crypto.
 *
 * @param data - The text to hash
 * @returns The digest in hexadecimal
 */
export async function digest(data: string): Promise<string> {
  // …
}
```

`src/lib/digest/node.ts`:

```typescript
/**
 * Hashes data (Node.js implementation).
 *
 * @param data - The text to hash
 * @returns The digest in hexadecimal
 */
export async function digest(data: string): Promise<string> {
  // …
}
```

### ✅ Correct

Both declarations carry:

```typescript
/**
 * Hashes data.
 *
 * @param data - The text to hash
 * @returns The digest in hexadecimal
 */
```

The browser entry module's header says the browser binding computes the digest with Web Crypto. The Node.js header says that binding uses `node:crypto`.

## Related Rules

- [lib-isomorphic-entries](./lib-isomorphic-entries.md)
- [lib-isomorphic-exports](./lib-isomorphic-exports.md)
- [lib-require-module-header](./lib-require-module-header.md)
