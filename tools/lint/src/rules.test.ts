import { RuleTester } from 'oxlint/plugins-dev';
import { describe, it } from 'vite-plus/test';
import plugin from './plugin.js';

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: 'ts' } } });

tester.run('optional-undefined', plugin.rules['optional-undefined'], {
  valid: [
    'type Options = { signal?: AbortSignal | undefined }',
    'type Options = { value?: unknown }',
    'type Options = { signal: AbortSignal }',
  ],
  invalid: [
    {
      code: 'type Options = { signal?: AbortSignal }',
      output: 'type Options = { signal?: AbortSignal | undefined }',
      errors: [{ messageId: 'optionalUndefined' }],
    },
    {
      code: 'type Options = { fetch?: (request: Request) => Promise<Response> }',
      output: 'type Options = { fetch?: ((request: Request) => Promise<Response>) | undefined }',
      errors: [{ messageId: 'optionalUndefined' }],
    },
  ],
});

tester.run('import-extension', plugin.rules['import-extension'], {
  valid: [
    "import { a } from './a.js'",
    "import * as Lines from '@portable/lines'",
    "export * from '../decode.js'",
    "import data from './fixture.json'",
    "const url = import('./image.png?url')",
  ],
  invalid: [
    { code: "import { a } from './a'", errors: [{ messageId: 'importExtension' }] },
    { code: "export { a } from '../a.ts'", errors: [{ messageId: 'importExtension' }] },
    { code: "const a = import('./a')", errors: [{ messageId: 'importExtension' }] },
  ],
});

tester.run('error-kind', plugin.rules['error-kind'], {
  valid: [
    "class MaxBytesError extends Errors.BaseError { static override readonly kind = 'A.MaxBytesError' }",
    "class BaseError extends Error { static readonly kind: string = 'BaseError' }",
    "class InvalidInputError extends BaseError { static override readonly kind = 'InvalidInput' }",
    'class Parser {}',
  ],
  invalid: [
    {
      code: 'class QueryError extends Errors.BaseError {}',
      errors: [{ messageId: 'errorKind' }],
    },
    {
      code: "class QueryError extends Errors.BaseError { static kind = 'Dns.QueryError' }",
      errors: [{ messageId: 'errorKind' }],
    },
    {
      code: "class TempError extends Error { override name = 'Dmarc.TempError' }",
      errors: [{ messageId: 'errorKind' }],
    },
    {
      code: "class QueryError extends Errors.BaseError { static override readonly kind = 'QueryError' }",
      errors: [{ messageId: 'kindFormat' }],
    },
    {
      code: "class QueryError extends Errors.BaseError { static override readonly kind = 'Dns.Query' }",
      errors: [{ messageId: 'kindFormat' }],
    },
    {
      code: 'const QueryError = class QueryError extends Errors.BaseError {}',
      errors: [{ messageId: 'errorKind' }],
    },
  ],
});

tester.run('no-enum', plugin.rules['no-enum'], {
  valid: ["type Mode = 'read' | 'write'"],
  invalid: [{ code: 'enum Mode { Read, Write }', errors: [{ messageId: 'noEnum' }] }],
});

tester.run('no-private-symbol', plugin.rules['no-private-symbol'], {
  valid: ["const brand = Symbol.for('portable.errors.kinds')"],
  invalid: [{ code: "const brand = Symbol('brand')", errors: [{ messageId: 'noPrivateSymbol' }] }],
});

tester.run('comment-structure', plugin.rules['comment-structure'], {
  valid: [
    '// Short comments are not scored.\nconst a = 1;',
    [
      '// The cache keeps the last page the user opened.',
      '// It drops the page when the user signs out.',
      '// Reads go to the server when the cache is empty.',
      '// The server sends the page and the cache stores it.',
      'const a = 1;',
    ].join('\n'),
  ],
  invalid: [
    {
      code: [
        '/**',
        ' * Flush any modifier still sitting in its 150ms release-debounce window, so a new',
        ' * interaction (a pointer down) starts with correct modifier state instead of a',
        ' * just-released key still being counted as held. A pending timer is exactly',
        ' * "released but still counted as held"; a genuinely-held modifier has no timer',
        ' * (-1) and is left alone.',
        ' *',
        ' * Each modifier is released through the same path its timer would have taken',
        ' * (`_releaseShiftKey` and friends), which dispatches the synthetic `key_up` so',
        ' * stale codes (e.g. `ShiftLeft`) leave `inputs.keys` and tool `onKeyUp` handlers run.',
        ' * We clear every pending modifier atom and timer *first*, then dispatch: a synthetic',
        ' * `key_up` reports all currently-held modifiers, so releasing them one at a time',
        ' * would make each event re-confirm the not-yet-released ones and cancel their flush.',
        ' * @internal',
        ' */',
        'function flush() {}',
      ].join('\n'),
      errors: [{ messageId: 'commentStructure' }],
    },
  ],
});
