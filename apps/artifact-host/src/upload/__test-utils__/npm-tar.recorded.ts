// note: What npm 11.16.0 (node-tar 7.5.15) installed from each archive of the corpus through pacote.extract, recorded on linux on 2026-12-07.
// how: rewritten from the workspace root by `HF_TEST_WORKSPACE_ROOT=$PWD node --import file://$PWD/libs/testing/src/hooks/index.ts apps/artifact-host/src/upload/__test-utils__/npm-tar.record.ts` when npm ships another node-tar or a case is added.

/** One installed file: its package path, size and SHA-256. */
export type RecordedFile = readonly [string, number, string]

/** The files npm installed from an archive. */
export interface RecordedFiles {
  /** Each file, in order of its path. */
  readonly files: readonly RecordedFile[]
}

/** The error npm refused an archive with. */
export interface RecordedError {
  /** The code of the error. */
  readonly error: string
}

/** What npm made of one archive: the files it installed, or the code of its error. */
export type RecordedAnswer = RecordedFiles | RecordedError

/** npm's answer for each case of the corpus, by its id. */
export const NPM_TAR_ANSWERS: Readonly<Record<string, RecordedAnswer>> = {
  plain: {
    files: [
      ['index.js', 5, 'ea69fe17051b2d914f8a5fcf5cb9bb722d89ce5a345224e888ec76ea85c10af2'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'npm-long-name': {
    files: [
      [
        'nnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnn.js',
        4,
        'a8f3862b96300e62f5acf41c5c22ff8d224bb8707afa52efe3d98c481942c4c3',
      ],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'npm-split-name': {
    files: [
      [
        'dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd/ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff.js',
        5,
        '6cc370d7784935f6c15a22e38727751f9ee5603420cbe5921b5a6f0530ccb5db',
      ],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'npm-unsplittable-name': {
    files: [
      [
        'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaabbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.js',
        4,
        'f7f49fc699ef91a721522a7e76fa4f3d5dbc4fbf0bacd6cae4299fa450611918',
      ],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'npm-non-ascii': {
    files: [
      ['dé/é.js', 6, 'b930f4a003530edb2b83a0a4f79e5be9d9f0027fcdbf4dbc94140f3d691642b1'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'npm-empty-file': {
    files: [
      ['empty.js', 0, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'prefix-package': {
    files: [
      ['index.mjs', 8, '15792b1dba1acdf6a45a0e29f6a6bd5c0dfa1be2a39407aa6849cd50946e653d'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'review-probe': {
    files: [
      ['one.js', 4, 'a4cae81b6d0480d3ab6b52a6dfb5eae63346252bd00c4df5e27fcf96851bb84e'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'pax-then-directory': {
    files: [
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
      ['x.js', 1, '4b68ab3847feda7d6c62c1fbcbeebfa35eab7351ed5e78f4ddadea5df64b8015'],
    ],
  },
  'pax-path-twice': {
    files: [
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
      ['second.js', 1, '4b68ab3847feda7d6c62c1fbcbeebfa35eab7351ed5e78f4ddadea5df64b8015'],
    ],
  },
  'pax-size-differs': {
    files: [
      ['a.js', 0, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
      ['b.js', 1, 'df7e70e5021544f4834bbee64a9e3789febc4be81470df629cad6ddb03320a5c'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'pax-record-length': {
    files: [
      ['b.js', 1, 'df7e70e5021544f4834bbee64a9e3789febc4be81470df629cad6ddb03320a5c'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'name-after-nul': {
    files: [
      ['a.js', 1, '559aead08264d5795d3909718cdd05abd49572e84fe55590eef31a88a08fdffd'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'prefix-past-475': {
    files: [
      ['a.js', 1, '559aead08264d5795d3909718cdd05abd49572e84fe55590eef31a88a08fdffd'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'type-0-trailing-slash': { files: [['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625']] },
  'zero-block-then-entry': {
    files: [
      ['b.js', 1, 'df7e70e5021544f4834bbee64a9e3789febc4be81470df629cad6ddb03320a5c'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'entry-after-end': { files: [['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625']] },
  'no-end': {
    files: [
      ['b.js', 1, 'df7e70e5021544f4834bbee64a9e3789febc4be81470df629cad6ddb03320a5c'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'bad-checksum-hiding': {
    files: [
      ['hidden.js', 6, '84dc5c33ad8be3722ef34e6880b6331ff9b15d8d7c7b066d5fbaf80e4b0b9937'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'empty-name-hiding': {
    files: [
      ['hidden.js', 6, '84dc5c33ad8be3722ef34e6880b6331ff9b15d8d7c7b066d5fbaf80e4b0b9937'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'link-name-hiding': {
    files: [
      ['hidden.js', 6, '84dc5c33ad8be3722ef34e6880b6331ff9b15d8d7c7b066d5fbaf80e4b0b9937'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'size-1x': {
    files: [
      ['a.js', 1, '559aead08264d5795d3909718cdd05abd49572e84fe55590eef31a88a08fdffd'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'size-leading-spaces': {
    files: [
      ['a.js', 1, '559aead08264d5795d3909718cdd05abd49572e84fe55590eef31a88a08fdffd'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'size-base-256': {
    files: [
      ['a.js', 1, '559aead08264d5795d3909718cdd05abd49572e84fe55590eef31a88a08fdffd'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'size-nul-then-space': {
    files: [
      ['a.js', 1, '559aead08264d5795d3909718cdd05abd49572e84fe55590eef31a88a08fdffd'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'gnu-long-name': {
    files: [
      ['long.js', 1, '8de0b3c47f112c59745f717a626932264c422a7563954872e237b223af4ad643'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'global-pax-path': {
    files: [
      ['a.js', 1, '559aead08264d5795d3909718cdd05abd49572e84fe55590eef31a88a08fdffd'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'global-pax-size-zero': {
    files: [
      ['a.js', 0, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
      ['b.js', 0, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'type-nul': {
    files: [
      ['a.js', 1, '559aead08264d5795d3909718cdd05abd49572e84fe55590eef31a88a08fdffd'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'type-contiguous': {
    files: [
      ['a.js', 1, '559aead08264d5795d3909718cdd05abd49572e84fe55590eef31a88a08fdffd'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'type-unknown': { files: [['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625']] },
  'symbolic-link': { files: [['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625']] },
  'hard-link': { files: [['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625']] },
  'gnu-magic': { files: [['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625']] },
  'duplicate-path': {
    files: [
      ['a.js', 3, 'a1a8a8cbbed4eb53ae62ee4fb0787504087232c29aa4d817757d06b68d0501ca'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  gitignore: {
    files: [
      ['.npmignore', 1, '333e0a1e27815d0ceee55c473fe3dc93d56c63e3bee2b3b4aee8eed6d70191a3'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'npmignore-then-gitignore': {
    files: [
      ['.npmignore', 1, '8ce86a6ae65d3692e7305e2c58ac62eebd97d3d943e093f577da25c36988246b'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'case-collision': {
    files: [
      ['A.js', 5, '9cba1c6593a62cf5e44b2d18a7331e5c20f715ca6f0fa66201ccb31392115e98'],
      ['a.js', 5, '86543edcc2f0f4ccd0057538969b1bff79d03f4e3ce9807194398849359d5db0'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'unicode-collision': {
    files: [
      ['é.js', 3, '8088da219c162b1c3733594fe2015156ee7b84042ea821ad552e9448e8cbbcdd'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
      ['é.js', 3, '13a717cfaf6cf44760af64aa969f88a6a632ba73875cac9628314ff6164c962a'],
    ],
  },
  'file-and-directory': {
    files: [
      ['a', 4, '9ef2faffd23e7fdda264eeeb3114357fcb304142506cbb023c2894ac10f71654'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'dot-dot': { files: [['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625']] },
  'inner-dot-dot': { files: [['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625']] },
  'empty-segment': {
    files: [
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
      ['x.js', 1, '4b68ab3847feda7d6c62c1fbcbeebfa35eab7351ed5e78f4ddadea5df64b8015'],
    ],
  },
  'dot-segment': {
    files: [
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
      ['y.js', 1, '18f5384d58bcb1bba0bcd9e6a6781d1a6ac2cc280c330ecbab6cb7931b721552'],
    ],
  },
  'other-root': {
    files: [
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
      ['x.js', 1, '4b68ab3847feda7d6c62c1fbcbeebfa35eab7351ed5e78f4ddadea5df64b8015'],
    ],
  },
  absolute: {
    files: [
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
      ['package/x.js', 1, '4b68ab3847feda7d6c62c1fbcbeebfa35eab7351ed5e78f4ddadea5df64b8015'],
    ],
  },
  backslash: {
    files: [
      ['a\\b.js', 1, 'df7e70e5021544f4834bbee64a9e3789febc4be81470df629cad6ddb03320a5c'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'reserved-characters': {
    files: [
      ['b.js', 1, '559aead08264d5795d3909718cdd05abd49572e84fe55590eef31a88a08fdffd'],
      ['c?d.js', 1, '6b23c0d5f35d1b11f9b683f0b0a617355deb11277d91ae091d399c655b87940d'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'invalid-utf8': {
    files: [
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
      ['�(.js', 1, '4b68ab3847feda7d6c62c1fbcbeebfa35eab7351ed5e78f4ddadea5df64b8015'],
    ],
  },
  'trailing-dot-and-space': {
    files: [
      ['a.js.', 3, '4bf03efe2ec7be1916ad27a674a99d343b26c5f9c25939d2569676a8257ddb02'],
      ['b.js ', 5, '7ed62da858e13cb37ad0e4669d774a02699d024d49abcf89bf2e14cdd6da0d26'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'gzip-two-members': {
    files: [
      ['index.js', 5, 'ea69fe17051b2d914f8a5fcf5cb9bb722d89ce5a345224e888ec76ea85c10af2'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'gzip-trailing-zeros': {
    files: [
      ['index.js', 5, 'ea69fe17051b2d914f8a5fcf5cb9bb722d89ce5a345224e888ec76ea85c10af2'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'gzip-name-field': {
    files: [
      ['index.js', 5, 'ea69fe17051b2d914f8a5fcf5cb9bb722d89ce5a345224e888ec76ea85c10af2'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'gzip-member-after-end': {
    files: [
      ['index.js', 5, 'ea69fe17051b2d914f8a5fcf5cb9bb722d89ce5a345224e888ec76ea85c10af2'],
      ['package.json', 36, '9ac4da32d5f6308369742468e8279333b38791a0c1339dfa0f38aee68c0bc625'],
    ],
  },
  'gzip-trailing-garbage': { error: 'Z_DATA_ERROR' },
}

/** npm's own archive of the fixed package, which carries its release manifest, as base64 of the `.tgz`. */
export const NPM_OWN_ARCHIVE =
  'H4sIAAAAAAAC/+1ay3LbRhDkmV+xYa4WOTM7+xhV6Z6j76kc9hlRESmGoG0lLn2Qv8M/lgKpUmyCEROrCEcS+kAUFihgZnd7e3vAt+H2pxJyWc/iqTACAMusRvuAHcigGmljAdFaYDUCDdaCGt2OesC7ZhPWI4CnPmeXi3o4PhMgo1qFzeXFKqTfwq/ldNPgCKZXzRhFLTbzRblgEbRkAMaimvmf5ULGowGnQA8je4z/gB3+UzstR/Cc+X/Pp//9+IemLMOiDPx6nXj7oP+fP02vmpO84xj/rd3jPyJoHPS/D5D9Wv7z50+7mfCIGLthsXgx6Iz7d+A/uA7/mc0z1/9ngpBSWW4GQr92/sf5clbntyWfYAk4xn/iLv8tDvzvAz/+MHvXrLfDX5bv1fImD1bgNeH3b8e/XimO6v/+/p8JtscX4P9nqyegh/Sb1fV8kP/B/69nH06FY/zXHf+vmdvj4P978P/ovy4AfHgJeLx+YYb17gE9DMZx/Tf7/LcEeqj/9zL+82HDP/j/MrusZ+tyXUJTplfNzbJH/0+O9L7/J3Q0+P8+8HGs1KRJl2URJucK37Sn7ffAybmaLFeLs01Yn23rQpPtpfdl3cxvlu1VnMIUdq11fl2aybn6eayUUh+3v0pN2n1Fe+d3/EvBNr5tMK3yT86V/N1wGcjYNr6sS9ClQmBIFsFLIsmOqARfUhZLxdhqjc8pcLU+VR0se0EBFpNznWwfeffmH7L/orLWCYfgQDzBSGLnHUWHFcl4ESYvxJaLs5wgR20gEURHRN6ysWhS0rZAAEfm8XgeKv2dYNyBWHz1uYpYncSSd4yxlhKSKzU6LWg5gze+ZtAlohio2psYyRqkVKo5EktZrDZ/TDe3m04sh/ql6AiJmcTXhAlZQo2VkxexNQoxuVAYC1uWKJpTYDEiGJ03FP2xWO5Xwu3y15029kA8toSUIkXjsQRbAMF5G9lzQiE0qYYUKUeDziVbxfmgKSNiqYljSfpIPE/A7GllnU76h7LPbR4xhRBScBQDMYfsvZToBAREm2KEDWcxxUuuWUeyMdfsYmiZ9Hj2L8WGdLrSHOjKFHMQriUlV9gli0hiA5E4DNEXnz0C1BoCOU4mJiOQo4j1NqHVQPddOVbql/Hd+Jv0/8vZ33P9Hxk69X/DQ/2/P/3/z4If523LjrST3d37SjduJ+TdYC2eyf7/QYlP8I6j/r/Lfxy+/w8YMGDAafEXK0ezDwAyAAA='

/** What npm installs from its own archive. */
export const NPM_OWN_INSTALLED: readonly RecordedFile[] = [
  [
    'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.js',
    9,
    'd3ea3ef0a40c61089c29d722ea8ecd962e56f658dca4f68cf3a6489190495ddf',
  ],
  ['bin/fixed.js', 20, 'a59c47872b71f12589942892464e764c0db350c20b72228645615cc36e0a0725'],
  ['dé/é.js', 7, '8f8df9963c9628741bfeeac7efb739164d0858fd03eb1950f385bb26512cef55'],
  ['empty.txt', 0, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
  ['hf-release.json', 1491, '3deb79997b185fed8d39bd778e960ce7c03e3e4185e16cdec3faf4756d31fc2e'],
  ['package.json', 96, '6eaccb2b581ea6e010786b484c19215cfacb2db5177c6f978a32d111efc4bec3'],
  [
    'pppppppppppppppppppppppppppppppppppppppppppppppppppppppppppp/qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq.js',
    6,
    'd1efcbcaaaca72ba244ad889eb79090935e59454d95e89dfd3b26bdfd7badca4',
  ],
  [
    'wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww.js',
    5,
    'cbda94fecc7e47c611296a22971ab8e8d8100ffaa274c5bc590db99686c16302',
  ],
]
