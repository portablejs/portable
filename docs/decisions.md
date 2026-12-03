# Decisions

This file logs the decisions we made while building the packages. Each entry lists the options we considered and the reason for the choice. The newest entries come first. To change a decision, edit its entry.

## The websockets conformance tests run in workerd through @cloudflare/vitest-plugin

**Options:**

- keep only the checks in `tools/workers/src/checks.ts`
- a `workers` Vitest project for websockets only, using @cloudflare/vitest-plugin, which supports Vitest 5
- the same project for every package's conformance tests

**Trade-offs:** workerd stores a `highWaterMark` as a 32-bit integer, which makes `Number.MAX_SAFE_INTEGER` wrap to -1. The websockets check missed this bug because it calls the package only once. Its read was already pending when the message arrived, so the queue never held a message. Because of the bug, 12 websockets conformance tests fail in workerd. Running those tests in workerd also found a second bug. workerd drops a chunk whose `size` is less than 1, so websockets loses an empty message, as docs/papercuts.md describes.

When we ran every package's conformance tests in workerd, tests failed in timers, charset, rdap, and other packages. We have to find the cause in each package before the project can include it.

The plugin has vitest as a peer dependency. As the vite-plus README recommends, `pnpm-workspace.yaml` overrides every `vite` with @voidzero-dev/vite-plus-core. It also overrides every `vitest` with the version that vite-plus bundles. The site then builds with vite-plus-core too. Without the overrides, pnpm installs a second copy of vitest for the plugin, and every test file fails in workerd. The plugin depends on a beta of Miniflare 5, while `tools/workers` uses Miniflare 4.

**Chosen:** a `workers` project for the websockets conformance tests. `pnpm test:workers` runs it after the checks, and CI runs both in the same job. Add a package to the project once its conformance tests pass in workerd. Then remove its check from `checks.ts` if the conformance tests cover the same platform APIs.

## HTTP picks a stream's framing from the type the codec's `encode` returns

**Options:**

- stream only when the codec's `contentType` is `application/json`
- stream newline-delimited messages when the codec returns strings, and answer a stream with `-32603` when it returns bytes
- frame bytes with a length prefix
- a `framing` option on `handler` and `http` that takes an encoder and a decoder `TransformStream`

**Trade-offs:** if streaming depended on an exact `contentType` match, a header value would decide whether results stream. A custom JSON codec with another media type couldn't stream at all. Newlines can't frame bytes, because CBOR and protobuf can write byte 10 inside a message. Every other rpc transport streams results with any codec. Without byte framing, HTTP would be the only transport where a method can't return a stream if the codec returns bytes. A length prefix works for any bytes. Connect and gRPC already use a 5-byte envelope of a flags byte and a 32-bit big-endian length. No current use needs a `framing` option, and we can add one later without changing the defaults.

**Chosen:** if the codec returns strings, a stream is sent as `application/x-ndjson`, with one message per line. If it returns bytes, the stream is sent as `application/vnd.portable.rpc-stream; codec="<the codec's contentType>"`. Each message follows Connect's 5-byte header, with the flags set to 0.

No standard media type covers a length-prefixed message stream. `application/connect+cbor` would suggest the Connect protocol, which also ends a stream with a trailer message. RFC 6648 deprecates the `x-` prefix. The `codec` parameter shows in devtools what each message holds, without a second field on `Codec`. A `+cbor` suffix would claim that the whole body parses as CBOR, which isn't true because of the 5-byte headers.

`handler` encodes one probe message to find out whether the codec returns strings or bytes. There is no `framing` option yet. We can add one when a format needs another framing.

## `Rpc.connect` takes a stream of connections to detect dropped ones

**Options:**

- `open` and `close` events on the object that `WebSockets.connect` returns, with a count of the writes passed to each socket, which `Rpc.connect` compares with its own count
- a marker message in `readable`
- an `onClose` callback that you wire to `Rpc.reset(remote)`
- a stream of connections, each with its own `readable` and `writable`, which `Rpc.connect` accepts in place of one transport

**Trade-offs:** a write to the `writable` from `connect` resolves both when the socket sends it and when it is queued for the next connection. rpc can't tell a lost request from a queued one unless websockets reports which writes each socket sent. Events need the write count. They also fire outside the message stream, so rpc could reject a response as lost while it is still buffered in `readable` when `close` fires. A marker message is ordered with the data, but it changes the type of `readable` for every websockets user. A callback works only if you remember to wire it.

In a stream of connections, each connection's `readable` ends after its last message. rpc then sees the drop after every response that arrived before it. This design needs no counter, and it follows the AGENTS.md rule to return streams instead of events. It adds `WebSockets.connections` and widens the input of `Rpc.connect`.

**Chosen:** a stream of connections. `WebSockets.connections` enqueues a pair when its socket is ready. Each pair's `readable` delivers the messages it holds before it ends. A write to a closed connection rejects without sending. `connect` joins the pairs and queues writes between them, as before. `Rpc.connect` sends on the newest transport and holds calls between transports. When a transport's `readable` ends, `Rpc.connect` rejects the calls written to it.

## oxfmt formats Markdown

**Options:**

- keep ignoring `**/*.md`
- format Markdown with the repo's oxfmt options
- format it with `proseWrap: 'never'` for `*.md` files only

**Trade-offs:** while Markdown was ignored, nothing checked the line width or style of the TypeScript examples in the READMEs. Some of their lines grew to 126 columns. oxfmt pads the cells of every Markdown table so that its columns line up. The padding grew AGENTS.md from 44 KB to 60 KB.

With `proseWrap: 'never'`, oxfmt pads a table only when the padded table fits in 100 columns, so AGENTS.md would stay at 44 KB. But if an edit then makes a padded table wider than 100 columns, the padding disappears from every row. `never` would also need an override for `*.md`, because oxfmt applies `proseWrap` to YAML too. In `.github/workflows/changesets.yml`, it joined the folded `if:` into one line.

oxfmt reads `__proto__` outside a code span as bold syntax and rewrites it to `**proto**`. The two test names in PARITY.md files that contain it now put it in a code span. When `response.body!` starts a chain of `.pipeThrough` calls, oxfmt puts `response` on its own line and `.body!.pipeThrough(…)` on the next. The two examples with that chain now store the first step in a variable.

**Chosen:** format Markdown with the repo's oxfmt options. Tables that line up are easier to read in the source, and that matters more than the extra bytes. `pnpm check` and the pre-push hook check Markdown, and pre-commit formats staged Markdown. `pnpm readme` formats the READMEs after `scripts/readme-stats.ts` rewrites their tables. CHANGELOG.md files stay ignored, because changesets writes them. `site/scripts/snippets.mjs` still formats the code blocks on the site to 72 columns.

## Each package has a generated API report in `api.md`

**Options:**

- review the public API from the generated site pages, which `site/scripts/api.mjs` writes and aren't checked in
- run api-extractor, which writes a `<package>.api.md` report from the built declaration files
- write our own script over the TypeScript checker that writes `packages/<name>/api.md` from source

**Trade-offs:** the site pages include JSDoc, examples, and option tables, so their diff would mix comment changes with signature changes. They're generated only during a site build and aren't checked in. api-extractor needs `pnpm build` first and bundles its own TypeScript version. It also warns about missing release tags, which the repo doesn't use. Our own script runs on source in about two seconds. That speed comes from `isolatedDeclarations`, which lets `ts.transpileDeclaration` emit each file on its own.

**Chosen:** `scripts/api-report.ts`, run by `pnpm api`. Each report has one TypeScript block per public entry point. The declarations are sorted by name and have no JSDoc, so a report changes only when a signature changes. `tools/lint/src/apiReport.test.ts` fails on a stale report, and the pre-push hook runs it.

## npm releases publish when the "Version packages" pull request is merged

**Options:**

- keep publishing from a maintainer's machine
- publish from a workflow started by hand on `main`, after the version bumps are merged
- run changesets/action on every push to `main`, as the wevm repos do, which opens a "Version packages" pull request and publishes when it is merged

**Trade-offs:** publishing by hand needs an npm token or a logged-in machine, and the packages get no provenance. A workflow started by hand needs only `contents: read` and `id-token: write`. But then you run `pnpm changeset:version` yourself and push the bumps. ox runs changesets/action in one job with `contents: write`, `pull-requests: write`, and `id-token: write`. The job that holds the OIDC token can therefore also push to the repository. wagmi, viem, and abitype split it into two jobs. A changesets job opens the pull request without an OIDC token, and a release job publishes. The release job still needs `contents: write` to create tags and GitHub releases. changesets/action runs on every push to `main`, and verify.yml ran on those pushes already.

**Chosen:** the wagmi split, in `changesets.yml`. It calls `verify.yml` first, so each push to `main` runs the checks once. Following [arktypeio/arktype#1709](https://github.com/arktypeio/arktype/pull/1709), the release job runs in the `npm` environment, which deploys only from `main`. Each package's npm trusted publisher requires that environment. Both jobs commit through the GitHub API, so no checkout keeps credentials.

npm can only add a trusted publisher to a package that already exists. `pnpm reserve` therefore publishes a 0.0.0 placeholder of each new package and adds its trusted publisher. The workflow then publishes the first real version with provenance, instead of a machine publishing it without. The placeholders stay in each package's version list. The release job waits for the `NPM_TRUSTED_PUBLISHING` repository variable, so it can't run before the trusted publishers exist. The publish script no longer runs the tests, because `verify.yml` runs them before every release. This setup replaces `release.yml`, which had to be started by hand.

## `Log.configure` sets the output options, and `Log.enable` takes only patterns

**Options:**

- keep `Log.enable(patterns, options)`, which leaves the patterns unchanged when you pass `undefined`, so that `Log.enable(undefined, { console: false })` changes only the output
- require `patterns`, and move `console`, `time`, and `context` to a `Log.configure(options)`

**Trade-offs:** AGENTS.md rules out a positional that accepts `undefined`, and `enable(undefined, …)` hides what the call does. `configure` adds one export. Switching from debug still needs only `enable`. `persist` stays on `enable`, because it writes the patterns. `log.isEnabled(level)` now requires its level instead of defaulting to `'debug'`, because an optional positional breaks the same rule.

**Chosen:** `Log.enable(patterns, { persist })` and `Log.configure({ console, time, context })`. `tools/lint/src/publicApi.test.ts` now also rejects an optional positional in a public function, or one that accepts `undefined`. It makes two exceptions. `Compress.crc32` copies `zlib.crc32`. `Exif.parseDate` takes a tag value that is `undefined` when the tag is missing.

## @portable/sockets has types and a Node adapter, with no default per runtime

**Options:**

- a main entry whose `connect` picks `cloudflare:sockets`, `node:net`, or Deno's API by export condition
- a main entry with only the `Sockets.Connect` and `Sockets.Socket` types, with drivers taking a `connect` option, and the Node adapter in a `/node` subpath

**Trade-offs:** with an export condition per runtime, drivers don't need a `connect` option. But each runtime's build of every driver then needs its own tests. `cloudflare:sockets` also doesn't resolve outside workerd, so a bundler for another target would fail on it. A `connect` option costs you one import, and smtp already had one. `connect` from `cloudflare:sockets` already has the `Sockets.Connect` type. Bun and Deno run `node:net` and `node:tls`, so the Node adapter also works on them. The `cloudflare:sockets` types require `allowHalfOpen`, so `Sockets.Options` requires both fields, and a driver always passes them. We left out the WinterTC draft's `sni` and `alpn` options, because the `cloudflare:sockets` types have neither.

**Chosen:** types in the main entry, and `connect` and `create` in `@portable/sockets/node`. smtp takes `Sockets.Connect` and re-exports it as `Smtp.Connect`. The Node adapter verifies certificates for `startTls()` and sends SNI, which @arrowood.dev/socket doesn't. `create({ ca, rejectUnauthorized })` builds a `connect` for a private CA or a test server.

Runs in workerd under Miniflare showed behavior that the draft leaves open. For example, `closed` stays pending after both sides end. The README lists these differences. The adapter keeps Node's behavior instead of copying workerd's. Miniflare connects through a local proxy, and Cloudflare's network may behave differently.

## The sockets Node adapter's tests are named `*.conformance.test.ts`

**Options:**

- `*.conformance.ts`, which also runs in browsers and in the worker harness
- `*.test.ts`, which runs only in Node
- `*.conformance.test.ts`

**Trade-offs:** the tests need `node:net` and `node:tls` servers, so they can't run in a browser. They should still run on Bun and Deno, because the adapter is the `connect` for those runtimes. The browser project and the worker harness run only `*.conformance.ts`. `pnpm test:bun` and `pnpm test:deno` select files by the word `conformance`.

**Chosen:** `*.conformance.test.ts`. As with `@portable/streams/node`, `./node` is a plain export, and `tools/workers/src/run.ts` leaves it out of the Worker bundle. A workerd check tests the main entry, which has only types. The check uses `connect` from `cloudflare:sockets` as a `Sockets.Connect`.

## @portable/binary readers and writers are objects on a shared prototype

**Options:**

- a class, as smart-buffer has
- an object of closures made by `createReader`
- an object whose methods live on one shared prototype and read their state from a `Symbol.for('portable.binary.reader')` property

**Trade-offs:** AGENTS.md allows classes only for errors and platform subclasses. Protocol parsing usually needs a new reader for every packet, and the closure version allocates about 25 functions for each reader. Methods on a prototype need `this`. As with `DataView`, `const { uint8 } = reader` therefore doesn't work.

**Chosen:** the shared prototype. `createReader` and `createWriter` allocate one object and one state object.

## @portable/binary throws a `RangeError` for an out-of-range value

**Options:**

- wrap the value, as `DataView.setUint8(0, 256)` does
- throw a `RangeError`, as `Buffer.writeUInt8(256)` does

**Trade-offs:** wrapping writes a different number than the one passed and gives no sign of it. The check costs one comparison per write, and the benchmarks show no difference.

**Chosen:** a `RangeError` for a value that is outside the type's range or not an integer. A value of the wrong type gets a `TypeError`. If a chunk is too long for its prefix, `FrameEncoderStream` errors the stream with `Binary.InvalidInputError`, because that chunk is malformed input.

## @portable/binary varints have three encodings and two result types

**Options:**

- one varint type per protocol, such as protobuf `int32` and `sint32` and Minecraft `VarInt`
- an `encoding` option of `'unsigned'`, `'zigzag'`, or `'signed'` (SLEB128), with `varint` returning a number and `bigVarint` a bigint

**Trade-offs:** protocols disagree on negative numbers. Minecraft writes a negative `VarInt` as its 32-bit two's complement in 5 bytes. Protobuf writes a negative `int32` sign-extended to 64 bits in 10 bytes. Both convert the value and then write it as an unsigned varint. If `varint` returned `number | bigint`, you would have to check the type of every result.

**Chosen:** the `encoding` option and two methods. `varint` reads and writes safe integers. It throws `Binary.InvalidInputError` for a larger value, so it never returns a rounded number. To read a Minecraft `VarInt`, call `reader.varint() | 0`. To write one, call `writer.varint(value >>> 0)`. To write a negative protobuf `int32`, call `writer.bigVarint(BigInt.asUintN(64, BigInt(value)))`.

## @portable/binary frame lengths count only the frame's bytes

**Options:**

- a length that counts only the bytes after the prefix, as it-length-prefixed and Minecraft use
- an option for a length that includes the prefix, as the PostgreSQL wire protocol uses
- an option for a header before the length

**Trade-offs:** each option adds a case to the decoder and its tests. PostgreSQL also puts a type byte before the length, so it would need both the inclusive length and the header option.

**Chosen:** only the first. For other layouts, read the header with a `Reader` from your own buffered bytes.

## @portable/log reads `process.env.DEBUG` and polls `localStorage`

**Options:**

- read patterns only from `enable()`
- also read `localStorage.debug`, `process.env.DEBUG`, and `import.meta.env`, as debug does

To detect a change to `localStorage.debug` made in the same tab, we considered no detection, a check of the time on every log call, and a 1 second interval.

**Trade-offs:** the package rules forbid `process`, but most debug users turn logging on with `DEBUG=app:* node server.js`. Reading `globalThis.process?.env` uses no Node API, and it does nothing where `process` doesn't exist. Browsers fire `storage` only in other tabs. In a prototype, checking the time on every call cost about 40 ns per call, and a disabled call costs less than that. AGENTS.md asks for a `signal` on anything that holds a timer. The interval, however, runs for the life of the page and takes no `signal`.

**Chosen:** read all three sources. In a browser, also listen for `storage`, and check `localStorage.debug` once a second. The package reads `localStorage` only when `document` exists, so no timer runs in Cloudflare Workers, Node, Bun, or Deno. Deno has a `localStorage` too, but it persists across runs and would override `DEBUG`.

## @portable/log loggers are objects with one method per level

**Options:**

- a callable logger like debug's, `log('x')`, plus `log.warn` and `log.error`
- an object with `debug`, `info`, `warn`, and `error` methods

For debug-level output, we considered `console.debug` and `console.log`.

**Trade-offs:** a callable logger is easier to migrate to, but a bare `log()` call hides its level. Chrome hides `console.debug` output unless its Verbose level is on, and debug's users complain about this. `console.log` prints at the Info level in browsers.

**Chosen:** an object with a method for each level, so every call states its level. `debug` calls go to `console.log`. `warn` and `error` print even when no pattern matches, so you see a library's warnings without setup.

## @portable/log keeps its state on `globalThis`

**Options:**

- module-level variables
- one object stored under `Symbol.for('portable.log/1')` on `globalThis`

**Trade-offs:** one app can have two copies of the package installed, as AGENTS.md describes for `workspace:*` dependencies. With module-level state, `Log.enable` and `Log.subscribe` from one copy would not reach loggers created by the other. With a shared object, a later release that changes the state's shape must use a new key.

**Chosen:** the shared object. The key ends in `/1`, so a release with a different shape can use `/2`.

## What a review pass fixes

**Options:**

- fix every finding that a review reports
- fix only findings above a threshold, and stop when a pass reports none
- limit passes to polish, or also review the design of each package and of the family

**Trade-offs:** a reviewer always finds something. Without a threshold, repeated passes fix inputs that no caller sends. One pass can also undo the choice an earlier pass made, so the passes never end. A review limited to polish would leave a weak design in place for as long as the packages are used. They are meant to be used for many years, and an API costs least to change before the first release.

**Chosen:** a pass fixes these problems, in this order of priority:

1. wrong behavior that a caller can hit
2. an API or package design that makes common use harder, slower, or larger than it needs to be, compared with the best library for the job and with the platform API
3. an API that a coming platform or TypeScript feature, such as `Symbol.asyncDispose` or Temporal, would force to change in a breaking way
4. a break from a rule in AGENTS.md or a decision in this file
5. docs, READMEs, or JSDoc that disagree with the code
6. code or prose that can be shorter or simpler without losing a fact, a reason, or a test
7. two packages that do the same thing in different ways

A redesign or a rewrite is in scope when it fixes one of these. A pass skips inputs that don't come up in real use. It also skips renames and rewrites that only swap one acceptable form for another. It doesn't add new packages, but lists them for a person to choose from instead. A pass may change an entry in this file if it has a reason that the entry didn't weigh, and it rewrites the entry with that reason. It doesn't undo a change from an earlier pass unless the change broke something. Passes stop when one finds nothing to fix.

## PEM import is public in @portable/web-crypto

**Options:**

- keep the copies in dkim and oauth1
- move one to `@portable/web-crypto/internal`
- make it a public `WebCrypto.importPem`

**Trade-offs:** WebCrypto imports only DER. It imports RSA only as PKCS #8 or SubjectPublicKeyInfo, while `openssl genrsa` writes PKCS #1. You need this code to sign a JWT or a request with a key file, so it belongs next to `importSeed` and `publicKeyOf`. Both copies matched only `PRIVATE KEY` and `RSA PRIVATE KEY`. Neither read a public key or a block with text before it. A public function has to set usages and errors for every algorithm, not only for the one a package uses.

**Chosen:** `WebCrypto.importPem(algorithm, pem, { extractable, usages, signal })`. It takes the algorithm first, like `importSeed`, and reads the first of the four key blocks. It gives default usages for the signing, RSA-OAEP, and key-agreement algorithms. Any other algorithm needs `usages`. A malformed block rejects with `InvalidInputError`. An SEC 1 EC key, an encrypted key, or a certificate rejects with `UnsupportedError`. dkim tries RSA and then Ed25519, instead of reading the PKCS #8 OID. `./internal` exports `pkcs1ToSpki` for dkim's DNS keys.

## `Sse.connect` takes `attempts`

**Options:**

- keep `reconnectIf` only
- add `attempts`, with the meaning that `WebSockets.connect` gives it

**Trade-offs:** without a cap, you can stop after a few tries only with a counter inside `reconnectIf`. Timers and websockets already take `attempts`, and `attempts: 3` should mean the same thing in all three packages.

**Chosen:** `attempts`, which defaults to `Infinity`, must be at least 1, and counts the first try. An accepted response resets the count, and the end of its body counts as a failure, so `attempts: 1` never reconnects. When the attempts are used up, `reconnectIf` isn't called. The stream then errors with the last error, or closes after a normal end.

## One dispose helper in `@portable/errors/internal`

**Options:**

- keep a copy in each of queue, rpc, smtp, timers, and websockets
- move one to a shared package's `./internal` entry

**Trade-offs:** the copies had drifted. smtp's type had another name. Disposing a queue left the promises of running tasks pending, while aborting its `signal` rejected them. errors is the only package that queue, rpc, smtp, timers, and websockets all depend on already, or can depend on without a cycle.

**Chosen:** `withDispose`, `withAsyncDispose`, `asyncDisposeSymbol`, `DisposeMethod`, and `AsyncDisposeMethod` in `@portable/errors/internal`. Disposing a queue, a WebSockets pair, or an rpc remote does the same as aborting the `signal` it was created with, with an `AbortError`. It settles when the teardown is done, so a queue rejects running tasks at once on disposal. Disposing an `Smtp.Client` calls `close()`, and disposing a debounced function calls `cancel()`. Safari has no `Symbol.asyncDispose`. There you tear these objects down by aborting the `signal`, or with `close()` for `Smtp.Client` and `cancel()` for a debounced function.

## Instants are converted by @portable/timers

**Options:**

- a converter copied into each package
- one in `@portable/errors/internal`
- `Timers.Instant` and a converter in `@portable/timers/internal`

**Trade-offs:** ten packages take an instant, and mail had its own `Mail.Instant`. With a copy per package, each one could check for `epochMilliseconds` differently. mail used `instanceof Date`, which fails for a `Date` from another realm. errors holds error classes, while timers already holds the time types `Delay` and `Backoff`. Its only dependency is errors, so no package gets a dependency cycle.

**Chosen:** `Timers.Instant` is the public type. `toEpochMilliseconds` and `toDate` in `@portable/timers/internal` read `epochMilliseconds` when it is a number. Otherwise they call `Date.prototype.getTime`, which works across realms. They throw a `TypeError` for any other value. For a time outside the range of `Date`, such as an invalid `Date` or a NaN `epochMilliseconds`, they throw a `RangeError`.

Before that check was shared, webhooks accepted any timestamp when `now` was invalid, because a NaN skew is never larger than the tolerance. Each of the other packages checked it or skipped it in its own way. Only mail re-exports the type, because its `date` is a field of `Mail.Message`. If a package passes a value to caller code, as rate-limit's `Store` `now` and a webhooks `Scheme`'s `timestamp` do, the value stays a `Date`.

## Package manifests are checked by a test

**Options:**

- review each `package.json` by hand
- a lint rule over JSON files
- a test that reads every package's manifest, test package, changeset, and README

**Trade-offs:** pnpm links every workspace package into every other. If the source imports a @portable package that is missing from `dependencies`, the type checks and every test still pass. The import fails only when someone installs the published package. Pass 1 found that exif imported @portable/streams without listing it. Before the test, we checked the field order, the `exports` shape, and the README's first lines only by reading them. oxlint has no rule for `package.json`. A test can resolve imports with `ts.preProcessFile` and compare them with the manifest.

**Chosen:** `tools/lint/src/packages.test.ts`. For each package, it checks these things:

- the field order of `packages/mail/package.json`, and the published fields
- one `exports` entry per file in `src/exports/`, with the `src`, `types`, and `default` paths
- `dependencies` lists exactly the @portable packages that the source imports, each as `workspace:*`
- `test/package.json` is a private `@portable/<name>-test` package
- `.changeset/<name>-initial.md` exists if the package has no `CHANGELOG.md` yet
- the README's first lines, its "Why use this over" section, and a link from the root README

The dependency check counts type imports too, because the declaration files import them as well. The README must start with the package name and the runtimes sentence. smtp's description and README list the runtimes that have a TCP socket API instead, because browsers have none.

## Long-lived objects have `Symbol.asyncDispose` where the runtime has it

**Options:**

- a `close()` method only
- `close()`, plus `[Symbol.asyncDispose]` set behind a check for the symbol
- wait until every supported runtime has the symbol
- a polyfill of the symbol

**Trade-offs:** Chrome 134, Firefox 141, Node 24, Bun, and Deno have `Symbol.asyncDispose` and `await using`, and Safari 26 doesn't. With the key, `await using client = await Smtp.connect(options)` closes the client when the block exits, even when it throws. Today that takes a `try`/`finally` around every use. Adding the key later wouldn't break callers. Until then, though, you would still need the `finally` in runtimes that have the symbol. A polyfill patches a global, which the runtime baseline forbids.

If a type always declares `[Symbol.asyncDispose]`, it fails to compile in a project whose TypeScript lib doesn't declare the symbol, unless the project sets `skipLibCheck`. If the type reads the key from `SymbolConstructor` instead, it resolves to no key in that project. In a project whose lib declares the symbol, it resolves to the method. Package code can't use `using` itself, because with `target` ES2022 `tsc` turns it into calls to tslib helpers. `importHelpers` with no tslib installed fails the build, and we want that failure as a check.

**Chosen:** if an object holds a socket, timer, listener, or running task, you tear it down with `close()` or by aborting the `signal` it was created with. smtp's `signal` only limits connecting, so `Smtp.Client` has `close()`. Where `Symbol.asyncDispose` exists, the object has `[Symbol.asyncDispose]()` with the same teardown. A sync teardown, such as a debounced function's `cancel`, uses `Symbol.dispose`. The key's type is read from `SymbolConstructor`, so it appears only when the caller's lib declares the symbol. `DisposableStack`, `AsyncDisposableStack`, and `SuppressedError` are restricted globals in package code until Safari has them. The helper that sets the key is in `@portable/errors/internal`, as "One dispose helper in `@portable/errors/internal`" describes.

## Instants accept Temporal, and results stay `Date`

**Options:**

- `Date` only
- `Date | Temporal.Instant`
- `Date | { readonly epochMilliseconds: number }`
- results as `Temporal.Instant`

**Trade-offs:** Chrome 144, Firefox 139, Node 26, and Deno have Temporal, and Safari doesn't. With `Date` only, if you use Temporal, you have to wrap every `now` or `expiresAt` in `new Date(instant.epochMilliseconds)`. A type that names `Temporal.Instant` needs TypeScript's `esnext.temporal` lib. In a project without that lib, our declaration files would cause a type error. An object type with `epochMilliseconds` needs no lib, and both `Temporal.Instant` and `Temporal.ZonedDateTime` match it. A `Date` doesn't have the property, so a package can tell the two apart without `instanceof`, which fails for a `Date` from another realm.

Widening an option's type later doesn't break callers, but changing a result from `Date` to `Temporal.Instant` does. A result also has to work in Safari, so results stay `Date`. If a package later returns Temporal values, it will add a field or a function next to the `Date` one.

**Chosen:** instants in options have the type `Date | { readonly epochMilliseconds: number }`. One shared helper converts them to milliseconds, as "Instants are converted by @portable/timers" describes. Instants in results stay `Date`. `Exif.parseDate` returns a `Date` for a value with no time zone, and reads the value as UTC. A `Temporal.PlainDateTime` would describe that value exactly. A Temporal variant would therefore be a new function, not a change to `parseDate`.

## `WebCrypto.Hash` stays the four SHA-1 and SHA-2 names

**Options:**

- add SHA-3 and other new hashes to `Hash`
- give them a separate type

**Trade-offs:** `Hash` is the parameter type of `Digest` and `Hmac`, which callers implement, often with a `Record<Hash, …>` of noble functions. Widening `Hash` would break those implementations. Widening the parameter of `WebCrypto.digest`, `hmac`, and `hkdf` breaks no one.

**Chosen:** a separate type for new hashes, which `digest`, `hmac`, and `hkdf` will accept once engines ship them. The `Hash` JSDoc says so.

## `Png.decode` takes `maxPixels`

**Options:**

- no limit
- `maxPixels`, with no limit by default
- a finite default, such as sharp's 268,402,689 pixels

**Trade-offs:** `rawSize` already rejects a header that claims more pixels than deflate's 1032:1 ratio allows. But a valid 1.2 MB file of a 1-bit 100000×100000 image still decodes to 40 GB of RGBA. A finite default would protect you without any setup, but it would reject some valid large images. "Decoders that buffer input take a size limit, with no limit by default" weighs the same trade-off.

**Chosen:** `maxPixels`, which defaults to `Infinity`. `decode` checks it against `width * height` when it reads `IHDR`, before it decompresses or allocates anything. A larger image throws `Png.MaxPixelsError`, which is named after the option and stores `maxPixels`.

## `Csv.decode` types rows by the header names

**Options:**

- keep `Record<string, string>` for every header
- type rows by an array `header`, with `Record<name, string>`
- also make the keys optional when `relaxColumnCount` is set
- split `decode` into one function for arrays and one for objects, as AGENTS.md asks when an option changes the result type

**Trade-offs:** with `Record<string, string>`, a misspelled column such as `row.emial` type-checks and reads `undefined`. Narrowing the type after the first release would break code that indexes a row with a plain `string`, so we have to choose now. With `relaxColumnCount`, a short row leaves the missing keys out. `Record<name, string>` would then claim keys that aren't there.

`header` already changed the row type before this, through a `const` generic. papaparse and csv-parse users know the form `Csv.decode(text, { header: true })`. The AGENTS.md rule exists to prevent overloads keyed on an option's value. A generic inferred from the option has one signature, and its result type follows from the value you wrote.

**Chosen:** keep one `decode` and one `DecoderStream`, as an exception to the two-functions rule. When you pass `header` as an array literal, the row type is `Record<name, string>`, and `relaxColumnCount: true` makes it `Partial`. The row type stays `Record<string, string>`, or its `Partial`, in three cases. One is when `header` is `true`, and another is when it's a `string[]` variable. The third is when `relaxColumnCount` is typed as a plain `boolean`.

## Byte inputs stay `Uint8Array` only

**Options:**

- keep `Uint8Array` as the only byte input, and throw a `TypeError` for anything else
- accept any `ArrayBuffer`, `SharedArrayBuffer`, or view, as `TextDecoder` does

**Trade-offs:** if packages accepted any buffer or view, you could pass the `ArrayBuffer` from `crypto.subtle` without wrapping it in a `Uint8Array`. Most byte input comes from `response.bytes()` or `blob.bytes()`, which already return a `Uint8Array`. Given a buffer or a view, a package can't tell which of its bytes you meant. If you pass `view.buffer`, the package reads the whole buffer and not only the bytes in the view. If you pass an `Int16Array` of audio samples, the package reads two bytes per sample in the platform's byte order. Neither mistake throws an error, so you get a wrong result without any sign of it.

When you write the conversion yourself, such as `new Uint8Array(view.buffer, view.byteOffset, view.byteLength)`, your code shows which bytes the package reads. Every package would also have to convert its input. @noble/hashes and ox also take only `Uint8Array`.

**Shared memory:** `assertUint8Array` rejects a bare `SharedArrayBuffer`, as it rejects an `ArrayBuffer`, but it accepts a `Uint8Array` over one. TypeScript types a plain `Uint8Array` as `Uint8Array<ArrayBufferLike>`. To exclude shared memory, a parameter would have to be typed `Uint8Array<ArrayBuffer>`. Your variable typed `Uint8Array` would then fail to type-check. Another thread can change shared bytes while an async function or a stream reads them. If you pass shared memory, don't write to it until the function returns, its promise settles, or the stream has read the chunk. `crypto.subtle`, `Blob`, `fetch`, `CompressionStream`, and `WebSocket.send` throw for shared memory. Packages therefore pass bytes to them through `toBufferSource`, which copies a view of a `SharedArrayBuffer`.

**Chosen:** `Uint8Array` only. `assertUint8Array` in `@portable/bytes/internal` throws a `TypeError` for any other value, so JavaScript code gets an error instead of a wrong result. Packages test for bytes with `isUint8Array` instead of `instanceof Uint8Array`, because `instanceof` returns false for a `Uint8Array` from another realm. A package can start accepting more types later without breaking callers. If it stops accepting a type after a release, though, callers that pass that type break. A `Uint8Array` can still start partway into a larger buffer. Each package's `test/inputs.conformance.ts` therefore passes one and checks that every function reads only the bytes in its range.

## Multi-member gzip decoding searches for each member's end

**Options:**

- try each `1f 8b 08` position in turn as the end of the current member
- parse the deflate blocks to find where a member ends
- binary search the positions, using whether `DecompressionStream` throws `TruncatedError` or `InvalidInputError` for a prefix of the input

**Trade-offs:** trying each position decodes the member once per position. When a member's stored blocks repeated `1f 8b 08`, a 240 KB input took 53 s in Node. Finding the end by parsing deflate means writing a Huffman decoder beside the platform one. In all three browsers, Node, Bun, and Deno, decoding a prefix that ends inside the member fails with `TruncatedError`. Decoding a prefix that runs past the member's end fails with `InvalidInputError`. Every position before the end gives the first error, and every position after it gives the second, so `decode` can binary search the positions.

**Chosen:** `Compress.decode` tries the 1st, 2nd, 4th, and 8th position. It doubles the index each time until a prefix runs past the member's end. Then it binary searches between the last two positions it tried. A valid file still needs one decode per member, and the crafted input above takes less than half a second. If a runtime reported the two errors the other way round, the search would miss the end. `decode` would then throw, and it would never return wrong output.

## Transitive dev dependencies with advisories are overridden

**Options:**

- wait for miniflare, zile, mailauth, and smtp-server to release with newer dependencies
- add `overrides` in `pnpm-workspace.yaml`

**Trade-offs:** those packages pin exact versions of undici, sharp, tinypool, and nodemailer that have advisories. They release on their own schedule. Only tests and tooling use them, but `pnpm audit` reported 30 advisories, and a new advisory would be easy to miss among them. An override can break the package that pinned the version. The tests, the workerd checks, and the build therefore have to pass after each one.

**Chosen:** override each one to its next patched release in the same major. Remove an override once the package that pinned the version depends on a patched one. The ip and private-ip advisories remain, because neither package has a fixed release. We can't drop either of them. ip's oracle tests compare against ip on purpose, and private-ip is a dependency of tangerine, which dns's tests use.

## Public API conventions are checked by a test, not a lint rule

**Options:**

- lint rules for `@example` JSDoc, `is`, `has`, and `can` names, and positional booleans on every exported function
- the same rules, with a disable comment on each internal helper
- a test that reads each package's entry points with the TypeScript checker

**Trade-offs:** a lint rule sees one file. It can't tell a public export from a helper that one module exports to another. The lint version reported 45 positional booleans, almost all of them in internal helpers. One was image-size's `u16(input, offset, bigEndian)`, where an options object would add an allocation to every read. The test resolves `export *` and aliases, and skips `./internal`. But it runs a TypeScript program over every package, which takes a few seconds.

**Chosen:** `tools/lint/src/publicApi.test.ts`. It allows the standard boolean names `contains`, `equal`, `is`, `needsRehash`, `timingSafeEqual`, and `verify`. We renamed internal helpers such as `canFitDns`, `isInNetwork`, and `hasMacro` anyway. The other conventions hold in every file, so they are lint rules in `tools/lint/src/plugin.ts`. They cover `?: T | undefined`, `.js` imports, and error `kind`, and they ban enums and `Symbol()`.

## `prefer-satisfies` allows annotations that widen on purpose

**Options:**

- report every `const name: Type = value`, and use `let` or a function with a return type where the inferred type is wrong
- report every one, and add a disable comment where the annotation is needed
- skip the cases where the annotation widens the type on purpose

**Trade-offs:** rewriting all 834 annotations left 79 type errors. Most of them came from five cases:

- a lookup table indexed with a string
- an object whose properties are written later
- a `JSON.parse` result typed `unknown`
- an object whose methods refer to the object itself
- exported constants, whose annotation is the public type

A `let` for a constant that never changes is noisier than the annotation, and so is a disable comment at each site. The rule sees only syntax. It can't tell that an alias such as `Script` has an index signature, so in that case the annotation spells out `Record<string, Handler>`.

**Chosen:** the rule skips these cases:

- `unknown`, `unique symbol`, `Record`, and index-signature types, also inside `Partial` or `Readonly`
- objects that the code writes a property of, or that refer to themselves
- exported constants
- an initializer that is a plain identifier or member access
- an empty collection, such as `[]` or `new Map()`

`[] satisfies Uint8Array[]` infers `never[]`. The rule first required `new Array<Uint8Array>()`, which read worse than the annotation.

## Workers runs a smoke check in CI, not the conformance tests

**Options:**

- @cloudflare/vitest-pool-workers, pinned to Vitest 4 in its own package
- bundle each conformance file with Vitest's runner and run it in workerd
- bundle every package into one Worker and run one hand-written check per package

**Trade-offs:** the Vitest 4 pool means two Vitest versions in one repo. Bundling Vitest's runner and `expect` for workerd needs a new harness. `tools/worker` can't run in workerd, because it imports test files from the Vite server. One Worker with a check per package is about 400 lines and runs in seconds. It catches failures that happen only in workerd.

Its first run found that queue and timers created an `AbortController` at the top level of a module, which workerd refuses. Neither of them could load on Workers, and neither could sse or websockets, which depend on timers. The run also found that websockets passed `highWaterMark: Infinity`. workerd rejects that value, although the Streams spec allows it. The checks cover one call per package, so a behavior difference outside those calls still goes untested.

**Chosen:** `pnpm test:workers` and a blocking `test-workers` CI job. Replace them with a Workers test project once the Vitest pool supports Vitest 5.

## Streams gets `toBlob` but no `toResponse`

**Options:**

- add both
- add `toBlob` only
- add neither

**Trade-offs:** `new Response(stream).blob()` reads only a `ReadableStream`, and takes no limit or signal. It also ran 1.7× slower than collecting the chunks into `new Blob(chunks)`. A `toResponse(source, init)` would only wrap `new Response(Streams.fromIterable(source), init)`. It would add an export without adding a behavior.

**Chosen:** `Streams.toBlob(source, { maxBytes, type, signal })`, with the same chunk rules as `toBytes`. To get a `Response`, pass `fromIterable(source)` to `new Response`.

## Bun and Deno run the conformance tests in CI without blocking

**Options:**

- a Workers job through Miniflare
- run Vitest itself on Bun and Deno
- wait for @cloudflare/vitest-pool-workers to support Vitest 5

**Trade-offs:** when Vitest itself runs on Bun or Deno, every test file runs there with no new harness. `pnpm test:bun` and `pnpm test:deno` run the same command locally. A Workers job needs a bundle of each test file and a runner inside workerd. The Web Worker harness doesn't provide those, because it imports test files from the Vite server.

The first runs failed 2 tests on Bun and 19 on Deno. The runtimes' `DecompressionStream` and Deno's `BroadcastChannel` caused all of them, as docs/papercuts.md describes. If the job blocked on them, CI would stay red until Bun and Deno fix them. Changing the tests to expect each runtime's behavior would hide the differences.

**Chosen:** a `test-runtime` job for Bun and Deno with `continue-on-error`, so its failures show in the run without failing it. Make it blocking once the papercuts are fixed or worked around. Workers got its own job, which the entry above describes.

**Update:** compress and png now work around the `DecompressionStream` bugs, and the rpc test keeps a `BroadcastChannel` open. Every conformance test now passes on Bun and Deno. The `test-runtime` job no longer has `continue-on-error`, so a failure there fails the run. The workarounds are in compress and png, not in the tests. The packages therefore return the same output and throw the same errors on Bun and Deno as on Node. compress runs each check only where a probe shows that the runtime needs it. png decodes again only after a write fails, so Node and browsers don't do the extra decoding.

## AGENTS.md states the parameter, naming, and `fetch` rules

**Options:**

- fix each signature that broke the conventions, and leave the rules as they were
- write each fix down as a rule in AGENTS.md

**Trade-offs:** AGENTS.md said "one optional options object last". It didn't say how many required positionals may come first, or in what order. `WebPush.send(subscription, payload | undefined, options)` and `Random.string(length, alphabet?)` therefore met the rule as written. Without a written rule, the next package would have the same exceptions. A rule can forbid a signature that suits one package better. Every package is still at 0.0.0, though, so the breaking fixes cost nothing now.

**Chosen:** the rules are in AGENTS.md, under API conventions. Parameters follow ox in three ways. Copy a platform signature where one exists. Make the converted value positional, with options after it. Put inputs with distinct roles in one object.

A namespace is the package name, capitalized, and never shadows a global. A package's main factory is `create`. A boolean function starts with `is`, `has`, or `can` unless a standard name exists. `Ip.validate` therefore became `Ip.canParse`, named after `URL.canParse`.

dns and rdap called `fetch` with `(url, init)`, and rpc took `typeof fetch`, so no single wrapper worked with all three. A `fetch` option now takes one `Request`, as sse and web-push already did. The rules for the clock, units, crypto, encoder streams, and result types each have their own entry above.

## Decoders that buffer input take a size limit, with no limit by default

**Options:**

- no limit
- a limit that is off by default
- a finite default, such as 1 MiB

**Trade-offs:** `Jsonl.DecoderStream`, `JsonStream.DecoderStream`, and `MimeHeaders.parseHeaders` buffered input until a line, value, or header block ended. Untrusted input without a line break therefore made the buffer grow without limit. `Lines`, `Csv`, and `Compress` already took `maxLength` or `maxBytes`, with `Infinity` as the default. A finite default protects you without any setup. But any number we choose rejects some valid large record, and the three older packages would have needed the same breaking change.

**Chosen:** `maxLength` on all three, defaulting to `Infinity` like the older decoders, each with its own `MaxLengthError`. `ImageSize.parseStream` and `Exif.parseStream` keep their finite `maxBytes` defaults. `ImageSize.parseStream` reads only the start of a file and stops. `Exif.parseStream` skips the image data instead of holding it. `MimeStream.DecoderStream` and `MimeStream.splitHeaders` dropped mailsplit's finite defaults of 1 MiB of headers and 1,000 parts, and use `Infinity`. If you read untrusted mail, set `maxHeaderBytes`, `maxBoundaryLineBytes`, and `maxParts`.

## Every function that reads the clock takes `now`

**Options:**

- keep the per-package names: `signedAt` in dkim and arc, `timestamp` in oauth1 and webhooks, and no option in rate-limit, spf, and web-push
- name the option after what it sets
- call it `now` everywhere

**Trade-offs:** `signedAt` says what the time is used for. But to fix the clock, a test had to know a different name in each package. rate-limit, spf, and web-push read `Date.now()`, with no way to pass a time. The verifiers already called the option `now`.

**Chosen:** `now` on every function that reads the clock. Later the option also accepted a Temporal instant, as "Instants accept Temporal, and results stay `Date`" above describes. The functions are `Dkim.sign`, `Arc.seal`, `OAuth1.sign`, `Webhooks.sign`, `Spf.check`, `WebPush.send`, and `WebPush.toRequest`. A rate limiter's `take` and `headers` take it too.

Instants are `Date` in options and results, so `RateLimit.Result.resetAt` is a `Date`. Durations are milliseconds unless the wire format sets the unit. `Webhooks.verify`'s `tolerance` is therefore now `300_000`, while `WebPush`'s `ttl` stays in seconds. The rdap lookups also take `now`, which they compare with the time when the bootstrap files were cached.

**`Timers.poll` lost its `timeout`.** `AbortSignal.timeout` already limits the whole call. AGENTS.md allows a `timeout` option only when it limits one step of many, such as one retry attempt. `retry`, dns, and websockets keep their per-attempt `timeout`.

## `attempts` counts the first try everywhere

**Options:**

- `retries` everywhere
- `attempts` everywhere
- keep both

**Trade-offs:** `Timers.retry` took `attempts`, which includes the first try. `WebSockets.connect` took `retries`, which doesn't. `retries: 3` therefore allowed four connections where `attempts: 3` allowed three. `retries` matches reconnecting-websocket's `maxRetries`. But most people read "3" as three tries, which is what `attempts: 3` gives, while `retries: 3` gives four.

**Chosen:** `attempts`, at least 1. We also renamed the websocket package to @portable/websockets. Its namespace is `WebSockets`, so that it doesn't shadow the global `WebSocket`, and it was the only namespace that differed from its package name.

## @portable/web-crypto defines the pluggable crypto types

**Options:**

- keep a crypto function type in each package
- define them in @portable/web-crypto and re-export them
- define them in @portable/errors or another package that every package already depends on

**Trade-offs:** webhooks took `hmac(key, data)`, and oauth1 took `digest(algorithm, data)`. dkim, arc, and mail-auth took `hash: () => { update, digest }`. `Crypto.Hash` was an algorithm name, and `Dkim.Hash` was a hasher object. Defining the types in web-crypto adds a dependency to three packages. But `WebCrypto.digest` and `WebCrypto.hmac` already have those types.

**Chosen:** `WebCrypto.Digest`, `WebCrypto.Hmac`, and `WebCrypto.Hasher`, with the algorithm first in both functions. Each package re-exports the one it takes, under an option with the same name. We renamed the package from crypto to web-crypto, because `import * as Crypto` shadows the global `Crypto` class in browsers, Node, Bun, and Deno.

## Verdict types keep their top-level names

**Options:**

- rename every result type to `fn.ReturnType`
- rename only results that live in a function's namespace
- keep all names

**Trade-offs:** `Spf.Result`, `Dkim.Result`, `Dmarc.Result`, `Arc.Result`, and `MailAuth.Result` are values that you store and pass on. `Dmarc.check` takes an SPF and a DKIM result, and `MailAuth.Result` holds all four. Methods of a long-lived object also return `Smtp.Result` and `RateLimit.Result`, and a method has no namespace to hold a `ReturnType`. `Dkim.verify.ReturnType` would be an array. To name one signature's result, you would write `Dkim.verify.ReturnType[number]`.

**Chosen:** `WebPush.send.Result` and `Webhooks.verify.Result` became `ReturnType`. The verdict types kept their names, as domain types like `MimeHeaders.Address` do. AGENTS.md says when each applies.

## Encoder streams emit bytes

**Options:**

- every `EncoderStream` and `*Stream()` function emits `Uint8Array`
- they all emit `string`
- each package picks

**Trade-offs:** Base64, QuotedPrintable, Csv, and Jsonl emitted strings. Charset, MimeStream, Sse, and Mail emitted bytes. A `Response` body or a socket's writable needs bytes. Code that used the string encoders therefore had to add a `TextEncoderStream`, and @portable/mail and @portable/rpc had code to handle both kinds of chunk. The platform's `TextEncoderStream` and `CompressionStream` emit bytes.

**Chosen:** bytes everywhere. The one-shot `encode` functions still return a string. Output goes to a body more often than it is read as text. If you want base64 text, pipe the output through `TextDecoderStream`.

## One @portable/errors package, branded with `Symbol.for`

**Options:**

- keep an `errors.ts` in each package
- share the classes through an internal package
- publish @portable/errors

For the checks, we considered `instanceof`, comparing `name` strings, and a brand under a `Symbol.for` key.

**Trade-offs:** 26 packages defined about 55 classes, and classes with the same name had different constructors. `TruncatedError` took `(message?, options?)` in base64, `(options?)` in compress, and nothing in exif. `ResponseError` had three unrelated shapes. If you piped `Streams.limitBytes` into `Compress.DecoderStream` and then `Exif.parseStream`, you needed three checks for one condition.

zile doesn't bundle, so an internal package would still be published and installed. A public package lets you check a kind from any package. `instanceof` fails when two copies of a package are installed. Duplicates are more likely with our packages, because `workspace:*` publishes exact versions, which npm can't dedupe. Comparing `name` matches any library that happens to use the same string.

**Chosen:** a public @portable/errors. Each error stores the kinds of its class chain under `Symbol.for('portable.error')`. `Errors.is(error, 'MaxBytes')` reads it, and so does each class's `Symbol.hasInstance`. From any copy, `instanceof Errors.MaxBytesError` then matches every package's error, and `instanceof Compress.MaxBytesError` matches only compress's. The symbol key and the kind strings are a protocol that later versions must keep. An error with only a message takes `(message?, options?)`, as `Error` does. An error with other fields takes one object.

## The worker harness runs a stalled file again in WebKit

**Options:**

- drop WebKit from the worker suite
- stop calling `releaseLock()` in @portable/streams
- run a file again in a new worker when its WebKit worker stops responding
- leave the suite as it is

**Trade-offs:** the hang is a deadlock inside WebKit's `releaseLock()`, as papercuts.md describes, so no change to our packages fixes it. The stream collectors in @portable/streams release the lock, because callers and tests expect `stream.locked` to be `false` after a collector finishes. Removing the call would change behavior in every runtime to avoid a WebKit bug. Dropping WebKit would lose the only check that the packages work in a WebKit worker. Without a change, about one WebKit run in three hung.

A second attempt costs 60 s. It passes unless the deadlock happens twice in the same file. If a package bug loops forever, the file still fails, because the second attempt stalls too. The retry applies only in WebKit, so Chromium and Firefox fail at the first stall.

**Chosen:** run the file once more in WebKit, and print the stall with `console.warn`. If the second attempt stalls too, the file fails. WebKit runs with `JSC_useConcurrentJIT=false` and `JSC_numberOfGCMarkers=1`. A deadlocked worker then doesn't block the threads that the page and the next workers need. Remove the retry and the options when WebKit fixes `releaseLock()`.

## CI tests Node 24 and 26, not 22

**Options:**

- keep `engines` at `>=24`, and test 24
- lower it to `>=22`, and test 22, 24, and 26
- keep `>=24`, and test 24 and 26

**Trade-offs:** on Node 22.23, 15 Node tests fail. Five compress tests fail because you would see different behavior. Node 22's `DecompressionStream` ignores bytes after the end of the stream, so `Compress.decode` accepts trailing data and a second gzip member. The other ten fail because Node 22 differs from the specs or from Node 24. Its `TextDecoder` and `domainToASCII` disagree with the WHATWG specs. It calls a WebCrypto error `InvalidAccessException`. Its streams pass a cancellation to the source one tick later than Node 24 does. Node 22 reaches end of life in April 2027.

Node 26.12 passes every test. It is the only Node version with native `Uint8Array.toBase64` and `fromHex`. It therefore runs the tests that compare the base64 and hex fallbacks with the native API, which Node 24 skips.

**Chosen:** keep `>=24`, and test 24 and 26. Supporting Node 22 would need our own check for trailing data in compress, and Node 26 runs the native base64 and hex comparisons. CI runs only on pushes to `main` and on `workflow_dispatch`.

## The prose review is a repo skill, not an edit to `interrogate`

**Options:**

- add a prose pass to the vendored `interrogate` skill
- add a repo-owned `prose-review` skill, and have AGENTS.md call for it

**Trade-offs:** `.agents/pstack/README.md` says not to edit the vendored copies. The next upstream update would overwrite a change to `interrogate`. `interrogate` also sends reviewers the whole diff, and the prose reviewer should read only the prose.

**Chosen:** `.agents/skills/prose-review/SKILL.md`, linked from `.claude/skills/prose-review`. It is the only skill in `.agents/skills/` that isn't a symlink into `.agents/pstack/`. AGENTS.md says to run it before you finish a change that adds or edits prose. When `interrogate` runs, AGENTS.md says to run this skill as well.

## `@example` on values, not types

**Options:**

- an `@example` on every export
- on functions, classes, and constants only

**Trade-offs:** AGENTS.md required an `@example` on every public export. But about 100 exported types had JSDoc without one, and an example for `Mailbox` would repeat the `parseAddresses` example. Error classes are values that you use in `instanceof`, so their example shows the call that throws them.

**Chosen:** functions, classes, and constants have an `@example`, error classes included. Types have JSDoc without one.

## Bad arguments throw `TypeError` or `RangeError`, bad data throws `InvalidInputError`

**Options:**

- `InvalidInputError` for everything, including options
- built-in errors for everything you pass
- built-in errors for arguments and options, and `InvalidInputError` for the data being processed

**Trade-offs:** most packages already threw `TypeError` and `RangeError` for options, and the platform does the same. With a single `InvalidInputError` for both, catching malformed messages would also catch your own configuration mistakes. The packages disagreed at the edges. For a PEM key that doesn't parse, dkim threw `TypeError` and oauth1 threw `InvalidInputError`. For an unknown or malformed option value, base64, csv, smtp, web-push, and webhooks threw `TypeError`. dkim, arc, and mime-headers threw `RangeError` for the same mistake.

**Chosen:** the third. A wrong type or a missing value throws `TypeError`. A right type with a value the function doesn't accept throws `RangeError`, and so do keys and secrets that don't parse. Malformed data throws `InvalidInputError`. AGENTS.md states the rule. oauth1 no longer exports `InvalidInputError`, because its only use was a key that doesn't parse. jsonl and json-stream keep the `TypeError` that `JSON.stringify` throws for values it can't serialize.

## `maxBytes` counts bytes and `maxLength` counts string length

**Options:**

- keep each package's name
- name every limit `maxLength`
- name it by unit

**Trade-offs:** `Compress.decode` took `maxLength` for a limit in bytes. lines, csv, and sse use `maxLength` for UTF-16 code units. streams, exif, image-size, and password use `maxBytes` for bytes. If you know `Streams.toBytes(stream, { maxBytes })`, you would guess wrong in compress.

**Chosen:** name it by unit. compress's option is now `maxBytes`, and its error is `Compress.MaxBytesError`. AGENTS.md states the rule.

## Stream transforms use `Streams.abortable`, and promise helpers stay private

**Options:**

- keep a private copy of the 30-line transformer helper in each package
- move it to a new shared or internal package
- export it from streams

**Trade-offs:** nine packages had identical copies, and sse wrote the same logic out by hand. A separate shared package would add a package whose only job is one helper. Exporting it from streams makes it public API. base64, charset, csv, json-stream, jsonl, lines, mime-stream, quoted-printable, and sse now depend on streams. But streams is `sideEffects: false`, so their bundles take only `abortable`. If you write your own transforms, you can use it too.

dkim, dmarc, spf, timers, password, oauth1, and webhooks have promise helpers that race work against a signal. These helpers only stop the caller from waiting, while the DNS query or the PBKDF2 keeps running. A public "abortable promise" would therefore claim more than it does.

**Chosen:** export `Streams.abortable(transformer, { signal })`, and keep the promise helper out of the public API. One `abortable(work, signal)` in `@portable/timers/internal` replaced the seven private copies. timers already holds the helpers that wait, such as `sleep` and `poll`. bytes was the other candidate, but it has no code that handles a signal. dmarc and password depend on timers for it.

## arc reuses dkim through `@portable/dkim/internal`

**Options:**

- copy dkim's tag parser, canonicalization, key lookup, and signing into arc
- export them from dkim's main entry
- add an `./internal` subpath export to dkim

**Trade-offs:** a copy would drift from dkim. The AMS is a DKIM signature with a different tag set, so we would have to make every fix twice. Exporting the helpers from the main entry would make them public API. Anyone can import a subpath, but its doc comment says that it is not public and can change in any release.

**Chosen:** `@portable/dkim/internal`. arc depends on @portable/dkim with `workspace:*`, which pnpm publishes as the exact version. A change to the internal modules is therefore released together with arc.

arc also has an `./internal` subpath, so that `MailAuth.authenticate` can split the message once. It then computes the body hashes for DKIM, the ARC-Message-Signature, and the new seal in one pass. `Dkim.verify` and `Arc.verify` each split into a `planVerify` step and a `finish` step. `planVerify` returns the body hashes that the check needs. `Arc.seal` split into `createSealer` in the same way.

Before this, `authenticate` buffered the message, and canonicalized and hashed the body three times. With one pass, it takes less than half the time on a 250 KB message. It also reads a stream without buffering it, and rejects invalid seal options before it reads the message.

**Reviewed:** the consistency pass kept the subpath. The alternatives are a copy that drifts or a public API that nobody else needs. AGENTS.md now says when a package may add an `./internal` subpath, and that only Portable packages import it.

## arc has only RFC 8617 behavior

**Options:**

- mailauth's lenient default, with a `strict` option
- strict only

**Trade-offs:** the lenient mode accepts what the ARC drafts allowed. Examples are an AMS without `c=` signed relaxed, ARC-Seal syntax errors, and `i=0x1`. RFC 8617 validators fail those chains anyway. If you forward mail and trust a lenient pass, you seal a chain that the next hop fails. A strict-only validator may fail chains from old sealers written for the drafts.

**Chosen:** strict only, with no option. In ValiMail's draft suite, the cases `ams_fields_h_empty` and `ams_fields_c_na` expect `fail`. mailauth's strict mode also returns `fail` for them.

## `Arc.seal` options

**Options:**

- mailauth's `cv` (any case), `i`, `algorithm`, and `bodyHash`
- fewer options, derived from the message and the key

**Trade-offs:** an explicit instance or algorithm can only produce a set that is wrong or that fails. Examples are a gap in the chain, or `a=rsa-sha256` with an Ed25519 key. Sealing from a precomputed body hash saves reading the body twice. But `MailAuth.authenticate` already reads the message once for both.

**Chosen:** `chainValidation` takes the lower-case values that `verify` returns. It is required once the message has ARC fields. `seal` takes the instance from the message and `a=` from the key. The AMS always uses relaxed/relaxed, which is the only canonicalization that RFC 8617 sealers use in practice. Options that would produce a broken set throw instead of returning warnings.

## dkim keeps its own header splitter

**Options:**

- switch dkim's `splitMessage` to `MimeStream.splitHeaders`
- keep dkim's

**Trade-offs:** `splitHeaders` doesn't turn bare LF into CRLF. dkim and arc read bare-LF messages as CRLF, as mailauth does. Switching would need a normalizing pass in front of it.

**Chosen:** keep dkim's splitter.

## mailauth leaves out BIMI, Received-SPF, and trustReceived

**Options:**

- port all of mailauth's `authenticate`
- port the SPF, DKIM, DMARC, and ARC checks, with Authentication-Results and sealing only

**Trade-offs:** BIMI needs SVG Tiny PS validation and VMC certificate chains. Each of them is bigger than the rest of the package. Received-SPF repeats the `spf=` result that Authentication-Results already contains, and RFC 8601 replaces it for new code. `trustReceived` takes the client address from a Received field, which any earlier hop can write. An SMTP server always knows the real address.

**Chosen:** leave all three out. If you need BIMI, call a BIMI library with `result.dmarc`.

## `authenticate` reports a refused seal in `sealSkipReason`

**Options:**

- let `Arc.InvalidInputError` reject `authenticate`
- return the results without a seal, and the reason in a field

**Trade-offs:** AGENTS.md says errors are thrown, never returned. But RFC 8617 section 5.1 says to deliver a message unsealed in some cases. One case is when its newest ARC-Seal says `cv=fail`. Another is when the message has 50 sets or no From field. A rejection would throw away the SPF, DKIM, DMARC, and ARC results that you still need to deliver it.

**Chosen:** `sealSkipReason`, next to `dmarcSkipReason`. `dmarcSkipReason` reports a DMARC check that `authenticate` skipped, in the same way. Invalid seal options still throw.

## `authservId` must be a token

**Options:**

- quote a value that isn't a token, as mailauth's default mode does
- throw, as its strict mode does

**Trade-offs:** RFC 8601 allows a quoted authserv-id. But if a reader splits the field on `;`, it reads `"mx.example; dkim=pass"` as a result. An authserv-id is configuration, so a bad one is a bug to fix once.

**Chosen:** throw a `RangeError`. The option is required, because runtimes other than Node have no `os.hostname()`.

## Fuzzing with fast-check, not a coverage-guided fuzzer

**Options:**

- fast-check property tests
- a coverage-guided fuzzer, such as Jazzer.js
- keep each package's hand-rolled seeded loops

**Trade-offs:** Jazzer.js instruments code and finds deep paths through a parser faster. But it runs only in Node, and needs a native module and its own runner. Its targets would also run outside Vitest. fast-check runs in Vitest in Node and in browsers. It shrinks a failure to a small input and prints a seed that replays it. The seeded loops had neither shrinking nor replay, and each package wrote its own.

**Chosen:** fast-check, through `fuzz()` in @portable/fuzz, a private workspace package in `tools/fuzz`. `tools/fuzz` holds the run count and the replay settings in one place. Mutated real fixtures make up for the missing coverage feedback. They reach the code past the header checks, which random bytes rarely pass. fast-check is a dev dependency of each test package, so no published package depends on it.

**Run counts:** `pnpm test` and the git hooks run 100 runs per property. `pnpm fuzz` loads `.env.fuzz` and runs 10,000. `FUZZ_RUNS` overrides both.

## A time limit on each fuzz run

**Options:**

- no limit, as before
- fast-check's `timeout` parameter alone
- a limit in `fuzz()` that also times sync runs

**Trade-offs:** without a limit, a parser with a quadratic slowdown passes slowly. A stream that never closes waits for Vitest's test timeout, which `pnpm fuzz` raises to an hour. fast-check's `timeout` covers only async properties, and most properties are sync. Timing a sync run can't stop an infinite loop, but it catches a run that finishes slowly. Any timing check can fail on a loaded machine. The 2-second limit is therefore more than 20 times the slowest run in the Node suite, which takes under 100 ms.

**Chosen:** `fuzz()` passes `timeout` to fast-check for async properties. It also times every run itself, and fails one that takes longer than 2 seconds. A property can pass its own `timeout`.

## `Spf.check` rejects with `signal.reason`

**Options:**

- keep returning a `temperror` result when `signal` aborts
- reject with `signal.reason`, as the `signal` rule in AGENTS.md says
- return `temperror` only when the reason is a `TimeoutError`, and reject otherwise

**Trade-offs:** returning `temperror` on abort matches the time limit in RFC 7208 section 4.6.4. But if you abort because your client went away, you get a result that you have to throw away. spf would also stay the only package that doesn't reject. If `check` branched on the reason's type, `AbortSignal.timeout` and `AbortSignal.any([timeout, request.signal])` would behave differently. You couldn't see the difference from the types.

**Chosen:** reject with `signal.reason`. To get the RFC behavior, catch the `TimeoutError` and report `temperror`, as the README says. `check` also passes the signal to each resolver call as `{ signal }`. `Dns.Resolver`'s methods now declare that optional argument, so `Dns.create()` cancels its in-flight `fetch` calls. `node:dns/promises` ignores the argument.

## `Streams.fromIterable` and `toAsyncIterable` take no signal

**Options:**

- give every function in @portable/streams a `signal`
- give it only to the collectors, the combinators, and the transforms used with `pipeThrough`

**Trade-offs:** `fromIterable` and `toAsyncIterable` return a stream or iterator that does nothing until it is read. Cancelling it, or leaving the `for await` loop, already cancels the source. `concat` and `merge` took their sources as rest parameters, which left no place for an options object. They now take an array, so an options object with `signal` can follow it. Every other function that holds readers works the same way. The change breaks no one, because nothing is released yet.

**Chosen:** `toBytes`, `toBlob`, `toText`, `toJson`, `toArray`, `concat`, `merge`, `map`, `filter`, `tap`, `batch`, `limitBytes`, `transform`, and `tee` take `signal`. `fromIterable` and `toAsyncIterable` don't, and the README says how to cancel them.

## @portable/charset's root exports

**Options:**

- keep `encode`, `EncoderStream`, `utf8`, `load`, `normalizeLabel`, `isSupported`, `UnsupportedError`, and the types `Charset` and `CharsetName`
- drop `isSupported`
- also rename the `Charset` type

**Trade-offs:** `isSupported` matched iconv-lite's `encodingExists`, but it was `normalizeLabel` plus one comparison. `normalizeLabel` returned `'replacement'`, which has no encoder in this package, so callers needed both. `CharsetName` repeats the package name as `Charset.CharsetName`. `Charset.Charset` repeats it too, but it is the type of the package's main value, as `Hex.Hex` is in ox. Every other name for it, such as `Table` or `Codec`, says less.

**Chosen:** `isSupported` is gone, and `normalizeLabel` returns `undefined` for replacement labels. It therefore returns a name for exactly the labels that the package can encode. `CharsetName` is now `Name`, and it no longer includes `'replacement'`. `Charset.Charset` stays.

## Webhooks schemes are objects of functions

We redesigned schemes because a branch per vendor inside `verify` and `sign` became hard to maintain as we added vendors.

**Options:**

- keep `scheme: 'stripe'` strings, with a branch per vendor
- a scheme object with declarative fields that the package interprets, such as `encoding: 'hex'`, a header name, and a prefix string
- a scheme object of plain functions

**Trade-offs:** declarative fields are shorter to write. But every new vendor quirk becomes another field for us to interpret and maintain. Plain functions push hex or base64 decoding and the header format into each scheme. A preset is then about 20 lines instead of 5, but the package code doesn't change when a vendor does.

**Chosen:** plain functions. Each scheme has these functions:

- `parse(headers)` returns `{ signatures, timestamp?, id? }`, with signatures as bytes and the timestamp as a `Date`.
- `payload({ id, timestamp, body })` returns the signed bytes or text.
- `headers({ signature, id, timestamp })` writes the headers for `sign`.
- the optional `key(secret)` decodes a string secret.

`verify` and `sign` keep the HMAC, the length check with a constant-time compare, several secrets, and the tolerance. We won't add vendors beyond the four presets, and the README shows how to write one.

**Presets are root exports,** `Webhooks.standard`, `Webhooks.stripe`, `Webhooks.github`, and `Webhooks.slack`, not a `schemes` subpath. They are plain objects. When code imports only `verify`, a bundler keeps `standard`, the default, and drops the other three, as a Rolldown build confirmed.

**Standard Webhooks is the default `scheme`,** because it is the only published spec, and Svix, Resend, and Clerk use it. The `svix` scheme is gone. `standard` reads the `svix-` headers when the `webhook-` headers are missing.

**`sign` gives every scheme a `crypto.randomUUID()` id by default.** The Standard Webhooks id therefore changed from `msg_…` to a UUID. GitHub signatures now come with an `x-github-delivery` header, as GitHub's own deliveries do.

## @portable/rpc API

**Per-call options go through `Rpc.call(remote.method, params, { signal })`.** We also considered three other designs. Options as a last argument would clash with a method whose last parameter is an object, and with optional parameters. A marker object built by `Rpc.options()` would need an extra optional parameter after every parameter list in the remote's types, and TypeScript can't add one after a rest parameter. A `remote.with({ signal })` view would clash with a method named `with` on the API. `Rpc.call` takes the proxy's method itself. The params are then typed from the API, and the proxy reserves no names. The same function sends params by name for MCP and LSP. To close everything, pass a connection-wide `signal` to `connect`.

**Bidirectional use is `connect(transport, { methods })`, not `provide` and `connect` called separately on one transport.** A `ReadableStream` has one reader. Two calls would therefore need a hidden registry keyed by transport, and their options could disagree. birpc also takes the local functions and the channel in one call. `Rpc.provide(transport, methods)` is `connect` with `methods`, for a side that serves methods and calls none.

**`Rpc.provide(transport, methods)`, not `Rpc.serve(api, transport)`.** Most transports are workers, ports, and windows, and "serve" suggests network I/O. The transport comes first, as in `connect`, and `methods` matches penpal's option name. We kept `connect` because comlink, penpal, and post-me all use it.

**Server methods get cancellation through `Rpc.withContext(fn)`, which passes `{ signal, request }` as the first argument.** We also considered three other designs. `this` as the context breaks class instances, and methods that call `this.other()`, which comlink users rely on. A context argument after the params arrives in place of an optional parameter when the caller passes fewer arguments. A `Rpc.context()` getter works only before the first `await`. The wrapper is opt-in per method. The method's type on the remote leaves out the context argument.

**A stream ends with the normal JSON-RPC response to its request,** not a separate `$/stream/end` notification. Every request then still gets exactly one response. A JSON-RPC peer that doesn't know streams sees a request that completed with `null`. The server announces the stream with `$/stream { id }`, so `await remote.watch()` can resolve to a `ReadableStream` before the first value. Credit starts at zero, and the client grants 256 as soon as it sees `$/stream`. That costs one round trip at the start of each stream, and it bounds what the server sends ahead. HTTP responses use the response body's backpressure instead of credit.

**`Rpc.http(url)` returns a remote, not a transport.** HTTP is one request and one response, so a transport would POST every credit and cancel message. As a client, it batches calls made in the same tick, and it aborts a request when every call in it is cancelled. It never sends credit. It and `Rpc.handler` always use JSON, because NDJSON framing needs text lines.

**The server sends a thrown error as `-32603` with the error's `message`.** json-rpc-2.0 sends code `0`, which the specification doesn't define. Sending the message keeps the error handling of comlink, birpc, and penpal users working. To hide a message, throw a `RemoteError` yourself.

**Methods are own properties of the API object or class methods.** The server never calls names in `Object.prototype`, or names that start with `rpc.`. When no key matches the whole name, the server splits the name at the dots and calls the nested method. Keys such as `'tools/list'` and `'a.b'` therefore work.

**No Standard Schema validation.** It would add a wrapper per method, and a dependency on the schema's types, for something that a method does in one line. The README says to validate inside the method.

**`Rpc.window` takes one `origin` string, which is required.** It uses `'*'` only when you pass it. penpal accepts lists and regular expressions, but `postMessage` itself takes one string as `targetOrigin`. Each side posts a hello every 100 ms until the other side answers or `signal` aborts. `Rpc.window` has no handshake timeout option, because the conventions leave timeouts to `AbortSignal.timeout` on each call.

**No transfer lists.** comlink's `transfer()` and penpal's `Reply` with transferables need the codec to return a transfer list next to the message. The identity codec also still structured-clones.

**`connect` posts to and listens on ports and windows directly instead of through the transport's streams.** `Rpc.port` and `Rpc.window` register a private fast path that `connect` uses. The `{ readable, writable }` pair stays for other uses. Through the streams, a stream of 1,000 values was about 50% slower than birpc. A `DataCloneError` in a `WritableStream`'s `write` also errors the stream permanently, so one unclonable argument broke every later call. Now that call rejects, and the connection keeps working.

**The credit window is 256 values, granted again when 64 have been read.** With a window of 32, the credit round trip every 16 values cost about 15% of a 1,000-value stream.

## `WebCrypto.derToRawEcdsa` accepts only strict DER

**Options:**

- accept what ecdsa-sig-formatter's `derToJose` accepts: BER lengths, extra leading zeros, and negative or empty INTEGERs
- accept only DER

**Trade-offs:** a lenient parser converts a few more signatures from broken signers. It also gives one signature several encodings. If an INTEGER is oversized, `derToJose` drops its non-zero top byte and returns a different signature. Wycheproof flags all of these as invalid.

**Chosen:** strict DER. Every Wycheproof case flagged `BerEncodedSignature`, `InvalidEncoding`, or `MissingZero` throws `InvalidInputError`. The README lists what `derToJose` accepts and we reject.

## `WebCrypto.importSeed` returns a non-extractable private key by default

**Options:**

- extractable by default, which needs one `importKey`
- non-extractable by default, which imports the key a second time after reading its public key

**Trade-offs:** the second import makes `importSeed` about 40% slower. On Node, it runs 8,100 calls a second instead of 12,900. Any code that holds an extractable key can export it.

**Chosen:** non-extractable. A key can't be exported unless you pass `extractable: true`, which also skips the second import.

## `WebCrypto` keeps the function names from the package plan

**Options:**

- `derToRawEcdsa`, `rawToDerEcdsa`, and `publicKeyOf`, as docs/packages.md names them
- names built from the `encode`, `decode`, `parse`, and `format` verbs in AGENTS.md

**Trade-offs:** both sides of the ECDSA conversion are bytes. Neither direction is an `encode` or a `decode` of a value, and `decodeDer` would hide which form comes out. Names such as `derToRawEcdsa` give both the input form and the output form.

**Chosen:** the names from docs/packages.md. WebCrypto has no way to cancel a call. Each async function still takes `signal`, and checks it before and after the `crypto.subtle` call.

## `WebCrypto.hmac` and `WebCrypto.hkdf` take key bytes, not a `CryptoKey`

**Options:**

- also accept an imported `CryptoKey`, so that you can reuse it
- take bytes or a string only

**Trade-offs:** a reused key saves one `importKey` per call. But a `CryptoKey` stores its own hash, which could disagree with the `hash` argument. If you reuse a key, you can call `crypto.subtle.sign` directly.

**Chosen:** bytes or a string only. `hmac` caches the keys it imports. Signing again with the same secret then skips `importKey`, so you don't need to pass a `CryptoKey`.

## @portable/rdap API

**`domain(name)`, `ip(address)`, and `asn(number)`, each returning a plain normalized object with `raw`.** We left out node-rdap's `nameserver()` and `entity()`. A domain result already lists its nameservers and entities. A client can route an entity handle to a server only for the eight RFC 8521 tags.

**Four error classes.** `InvalidInputError` and `UnsupportedError` are the shared names. `UnsupportedError` means the bootstrap file has no server. `NotFoundError` is separate from `ResponseError`, because "is this name registered?" is the most common question you ask. A rejected `fetch` passes through unchanged. @portable/dns wraps it in `QueryError` to copy Node's error codes, but RDAP has no such codes to copy.

**Lookups follow registrar referrals by default, and report a failed referral in `referral.error` instead of rejecting.** Registrar servers fail more often than registries, and the registry's answer is still correct. The other option was to reject. A `.com` lookup would then fail whenever the registrar's server is down.

**The merged result takes entities from the registrar and everything else from the registry.** The merge also keeps registry entities in roles that the registrar has no entity for. Taking the whole registrar response was simpler. But registrars report their own expiration dates, and the registry is the authority for them. For example, MarkMonitor's expiration for `google.com` is a day earlier than Verisign's.

**Bootstrap files are cached for 24 hours in a `WeakMap` keyed by the `fetch` function, with no TTL option.** A module-level cache leaked bootstrap files between tests that pass different fetches. node-rdap needs `flushCaches()` for that. 24 hours is IANA's `max-age`. Concurrent lookups share one request. The request is aborted only when every lookup that waits for it has aborted.

**The result flattens entities depth first and takes the first value of each jCard property.** A registrar's abuse contact is nested inside the registrar entity, and you look for it with `roles.includes('abuse')`. An entity's other emails and phone numbers are only in `raw`.

**A date without a time zone is read as UTC.** `new Date('2020-01-02T03:04:05')` uses the machine's zone, so the same response gave different `Date`s on different machines.

**IP addresses and prefixes use @portable/ip, and domains use the URL-based `hostToAscii` from `@portable/idna/internal`.** Full `Idna.toAscii` would add about 15 kB gzipped of mapping tables. The URL host parser applies the same UTS #46 mapping with the runtime's tables. As `Ip.parseCidr` does, the lookup clears a prefix's host bits before the query.

## @portable/web-push sends aes128gcm only, with no GCM keys

**Options:**

- support aesgcm and GCM API keys, as web-push does
- aes128gcm and VAPID only

**Trade-offs:** aesgcm is the draft encoding from before RFC 8291, and every current browser accepts aes128gcm. GCM shut down in 2019, and FCM's legacy server keys did in 2024. web-push's GCM branches can't send anything today.

**Chosen:** aes128gcm and VAPID only. `vapid` is a required option of each call instead of module state.

## `WebPush.send` returns `{ kind: 'gone' }` for 404 and 410, and throws for other errors

**Options:**

- throw for every non-2xx, as web-push does
- return every status as a result
- return 404 and 410 as a result, and throw for the rest

**Trade-offs:** a gone subscription is routine, and you must always handle it by deleting the subscription. It belongs in the result type, where TypeScript shows it. Other statuses, such as 400, 403, 413, 429, and 5xx, mean the send failed, and AGENTS.md says errors are thrown.

**Chosen:** `{ kind: 'sent', status } | { kind: 'gone', status }`. For the rest, `send` throws `ResponseError` with `status`, `headers`, and `body`. A malformed subscription throws `InvalidInputError`, which you can also treat as a reason to delete it.

## `WebPush.toRequest` returns a `Request`

**Options:**

- only `encrypt`, as docs/packages.md listed
- a plain object in the style of `generateRequestDetails`
- a `Request`

**Trade-offs:** if you send through your own transport, you need the VAPID header and the other headers as well as the body. `encrypt` alone isn't enough. You can pass a `Request` to any `fetch`, put it on a queue after `arrayBuffer()`, or give it more headers.

**Chosen:** export both `encrypt` and `toRequest`. `send` calls `toRequest`, then `fetch`.

## `WebPush` reuses a VAPID token for an hour

**Options:**

- sign a new JWT for every message, as web-push does
- reuse it per push service origin

**Trade-offs:** Apple's documentation asks senders not to refresh tokens more often than once an hour. Reuse also skips an ECDSA signature per message. A reused token has at least 11 hours left, and RFC 8292 allows up to 24.

**Chosen:** reuse for an hour, keyed by audience, subject, and keys, and keep up to 64 tokens.

## `WebPush` rejects payloads over 3993 bytes and `http:` endpoints

**Options:**

- follow web-push, and send whatever you give it
- check against the RFC limits

**Trade-offs:** RFC 8291 §4 requires push services to accept a 4096-byte body, which leaves 3993 bytes of payload. FCM and Apple reject larger ones. An endpoint comes from a browser. An `http:` endpoint is therefore either a mistake, or it points the server at an internal address. If `send` rejects `http:`, a local test push service needs `https:` or a `fetch` that rewrites the URL.

**Chosen:** throw `InvalidInputError` for a non-`https:` endpoint. For a larger payload, throw `WebPush.MaxBytesError`, with `maxBytes` 3993. You delete a subscription on `InvalidInputError`, so a payload error has to be a different class. Otherwise a long notification would delete valid subscriptions.

## @portable/web-push benchmarks against direct WebCrypto calls

**Options:**

- require being within 25% of web-push
- compare with the same WebCrypto calls made directly, and show web-push for reference

**Trade-offs:** web-push uses synchronous `node:crypto`. On Node, every WebCrypto call goes through the thread pool, and an encryption needs 9 of them. The same work is therefore about 2.5 times slower one at a time, and 1.2 times slower in a batch of 64. No change to the package can close that gap without a JavaScript AES-GCM and ECDH. AGENTS.md doesn't allow those without a dependency. The webhooks benchmarks made the same call for `node:crypto` HMAC.

**Chosen:** the 25% assertions compare with direct WebCrypto calls, and the README shows web-push's numbers.

## @portable/rate-limit: GCRA and a compare-and-set store

**Algorithm options:**

- GCRA
- a token bucket
- fixed or sliding windows, as rate-limiter-flexible has

**Trade-offs:** a token bucket stores two numbers per key: the tokens and the last refill time. A store must therefore update both atomically. A window is one counter, but it lets a client make twice the limit across a boundary. GCRA allows exactly what a token bucket of size `burst` allows when it refills at `limit / period`. It stores one number, the time when the key's allowance is full again.

**Chosen:** GCRA. With one number, a store needs only `get` and a compare-and-set by value. Memory, a Durable Object, and a Redis Lua script all support that. Comparing values instead of versions is safe, because `take` computes its result from the value alone. An unchanged value therefore means an unchanged decision.

**Store shape:** `get(key)` and `set(key, value, { expected, ttl })`, rather than an atomic `increment` with a TTL. An increment fits a counter, not GCRA. Workers KV supports neither, so its recipe ignores `expected`. Both methods may return a plain value, so the memory store skips two `await`s per `take`. That change took `take` from 1.9× slower than rate-limiter-flexible's memory limiter to 8% slower.

**Units:** `period` and `retryAfter` are milliseconds, as `AbortSignal.timeout` takes. `headers` rounds them up to the seconds that the draft asks for. `resetAt` is a `Date`, like every instant in the repo. Unlike a count of seconds from now, it doesn't go stale.

**A cost larger than `burst`** resolves with `allowed: false` and `retryAfter: Infinity` instead of throwing. Costs often come from request sizes, and the response is a 429 either way. In that case, `headers` leaves out `Retry-After`.

**Float rounding:** a TAT near `Date.now()` has a resolution of about 0.0002 ms. Summing an inexact `period / limit` could therefore deny the last request of a burst. `take` allows each request up to `min(0.01 ms, interval / 2)` early.

**Left out:** `blockDuration`, key prefixes, queues that wait for allowance, and a `delete`. The README shows how to build each one with `take`.

## `JsonStream.DecoderStream` and `JsonStream.encodeStream`

**Options for the writer:**

- keep `encode`
- `encodeStream`
- an `EncoderStream` class

**Trade-offs:** every other `encode` returns a string or bytes. After `Base64.encode`, you wouldn't expect `JsonStream.encode` to return a `ReadableStream`. Everywhere else, `EncoderStream` is a `TransformStream` used with `pipeThrough`, but this function takes one value, not a stream of them. `Jsonl.EncoderStream` is the transform for many values. To use the name `encodeStream`, we extended the `Stream` suffix rule to a function that returns a stream, as well as one that reads one.

**Chosen:** `encodeStream(value)`. AGENTS.md now says that the suffix marks a variant whose bytes or text are a stream, in either direction. `parseStream` and `encodeStream` therefore mirror each other.

**The reader is `DecoderStream`, not `ParserStream`.** AGENTS.md keeps `parse` for packages that only read, and json-stream also writes. With the default `paths: ['$']`, it emits every top-level value, as `Jsonl.DecoderStream` does for each line.

**`InvalidInputError` and `TruncatedError` extend the @portable/errors classes,** as in every other package, and so does `Jsonl.InvalidInputError`. They used to extend `TypeError`. Catching `TypeError` to find bugs in your own code then also caught bad input.

## Build @portable/bytes instead of pointing to uint8array-extras

We added this entry on 2026-10-18, after an audit of three apps that use Portable. All three write hex encoding, concatenation, and a constant-time compare by hand. Portable had six private `concat` copies, plus hex and compare code in webhooks. uint8array-extras has no constant-time compare and no strict hex parsing. The no-outside-dependencies rule also keeps our packages from depending on it. The package stays small. base64 remains in @portable/base64, and random bytes come from `crypto.getRandomValues`.

## `LineStream` is `Lines.DecoderStream`

**Options:**

- keep `LineStream`
- `Lines.DecoderStream`
- `Lines.SplitterStream`

**Trade-offs:** `LineStream` describes itself when read alone, and echoes Deno's `TextLineStream`. But you would write `Lines.LineStream`, which repeats the package name. `SplitterStream` avoids that and still says what the transform does. `DecoderStream` gives the same name to every transform that turns bytes into values, as `Base64`, `QuotedPrintable`, and `Jsonl` already do. But it has no `EncoderStream` to pair with. "Decode" also says less about a string input, which is only split.

**Chosen:** `Lines.DecoderStream`. If you've used `Jsonl.DecoderStream`, you can guess it. The transform does decode, because byte chunks go through `TextDecoder` with the `encoding` option. AGENTS.md now says that a transform from bytes or text to values is a `DecoderStream`.

## README package stats

**Each README has a benchmark table and a stats table instead of one speed column.** The columns are our package, then the replaced libraries, then a platform API. `scripts/readme-tables.ts` maps each row to a benchmark test by name. Where one row compares other variants, such as base64's 76-column rows, it maps a column to a different task name.

**Both tables have one row per library.** The first layout had a column per library and a row per benchmark. A package compared with nine libraries got a table ten columns wide, which scrolled sideways on the docs site. Most cells were dashes, because each library runs only some of the benchmarks. The benchmark table now has a row for each benchmark's name that spans the table. Below it is a row for each library that ran the benchmark, fastest first. Each row has operations per second, the speed relative to our package, and a bar. A Markdown table has no cell that spans columns, so the benchmark table is HTML. The stats table stays Markdown. It puts each library's version in its own column instead of a "Version compared" row. `scripts/readme-render.ts` renders both tables.

**The bars are one SVG stretched by `width`.** `site/public/readme/benchmark-bar.svg` is a 1×1 rectangle with `preserveAspectRatio="none"`. Each bar is an `<img>` of it, with a width of up to 160 pixels. Bars of `█` characters left gaps between blocks. The partial blocks, `▏` to `▉`, rendered taller and shifted in GitHub's font. GitHub strips `data:` URLs and inline `<svg>`, so the bar is a file. The READMEs load it from `https://portablejs.com/readme/benchmark-bar.svg`. npm and JSR resolve a relative image path differently from GitHub, or not at all.

An SVG in an `<img>` can't read the page's text color. Its `currentColor` is therefore set to GitHub's text colors with a `prefers-color-scheme` query. `site/scripts/gen.mjs` replaces each image with an inline `<svg>` filled with `currentColor`. On the site, the bars then follow the text color in light and dark mode. Both draw the bar at 40% opacity, so it reads lighter than the numbers beside it. Our package's row has the same color and weight as the others.

**The tables leave out code written by hand,** such as a retry loop with `try`/`catch` or a merge built on `TransformStream`. That code can be written many ways, so its speed says little about the package. A call to a library or a single platform API, such as `Buffer` or `node:readline`, is different. The benchmarks keep these tasks where an assertion checks that our package isn't slower than them.

**Benchmarks run one package at a time.** `scripts/bench.ts` starts one `vp test bench` per package and writes `.bench/<package>.json`. One failed assertion or slow package then doesn't lose the other reports, and you can rerun a single package. Vitest 5 ignores `benchmark.outputJson`, so the reports come from the JSON reporter.

**A failing speed assertion doesn't stop the tables.** `scripts/bench.ts` still writes the report, and `pnpm bench` exits with 1. In the run that produced the current tables, two benchmarks failed their 25% assertions. They were mail's "1 MB attachment in memory" and web-push's "signs a VAPID JWT". We kept them in the tables, because they measure a real gap.

**Assertions compare the same kind of work.** Node web streams cost about 1 µs per chunk, against 0.2 µs for Node object streams. Streams' merge and map therefore assert against the same work written with `TransformStream`. The README shows merge2, merge-stream, and through2 as faster. raw-body uses a 50% delta, because it joins Node Buffers with `Buffer.concat` in C++.

**Slow libraries run fewer iterations.** stream-json takes 0.5 to 1.2 s per run, so its benchmark passes `{ iterations: 8 }`. The async-retry benchmark sets `minTimeout: 0` and `maxTimeout: 0`, because async-retry always waits on `setTimeout`.

**The benchmarks leave out some libraries that the README names:**

- @microsoft/fetch-event-source uses `window` and `document`.
- better-sse and hono's SSE helper need a Node response or a Hono context.
- whoiser and whois-json speak WHOIS over TCP port 43.
- bottleneck schedules jobs, and has no allow-or-deny call to compare with a rate limiter.
- dohjs takes no `fetch` to inject.

**Runtime dependencies count every package installed with the published package,** Portable packages included. The script finds them by walking `dependencies` through `node_modules`.

**Coverage is no longer part of `pnpm readme`,** because the root README's package table has no coverage column.

**Bundle size is measured with Vite's `build` from vite-plus.** It bundles with rolldown, so no new dependency is needed. `scripts/bundle-size.ts` builds one entry per column, from the column's `imports` in `scripts/readme-tables.ts`. Those are the imports in the README's usage example, or the library's equivalents. The script runs from the package's `test/` directory, so it bundles the same upstream versions that the tests install. It resolves @portable packages to the built `dist/`.

The build uses Vite's browser conditions and `browser` fields, and minifies the output. The size is the gzip, at level 6, of all output chunks. Node built-ins are left external and listed in the stats table, with `Buffer` when the output uses it. The size therefore leaves out whatever a browser polyfill would add. An optional peer, such as @noble/hashes, is counted only in the column that imports it.

## Crypto defaults to WebCrypto, with no `/core` entry

We decided this for @portable/webhooks and @portable/oauth1, and docs/architecture.md now states it as the rule.

**Options:**

- @noble/hashes in every runtime, the earlier default
- export conditions that give browsers, Cloudflare Workers, and Deno a WebCrypto build, and give Node and Bun a noble build, as octokit and Stripe do
- WebCrypto in every runtime, with the `hmac` or `digest` option for passing noble instead

**Trade-offs:** noble HMAC-SHA256 adds about 3.0 kB gzipped to a browser bundle, and needs an optional peer. Node's WebCrypto HMAC is about 7× slower than noble's. Export conditions avoid both costs. But they give each runtime different code, which tests in one runtime don't cover.

**Chosen:** WebCrypto everywhere, because it is the platform API and we expect Node's implementation to get faster. Neither package has a noble dependency or peer any more. `/core` existed to keep the noble default out of bundles, so it is gone. The option is now the only way to pass another function. A browser bundle of `verify` from webhooks is 4.7 kB gzipped, and one of `sign` from oauth1 is 5.1 kB. Neither has noble code.

**On Node:** with the default, a webhooks verification is 1.6× faster than Stripe's `constructEventAsync`, and about 1.8× slower than standardwebhooks. An oauth1 GET header is about 5× slower than oauth-1.0a with `node:crypto`. With noble passed in, both are faster than the library they replace. Some upstream libraries hash in JavaScript or `node:crypto`, and the benchmarks assert against the noble path for them. Where the upstream library uses WebCrypto, they assert against the default.

**`WebCrypto.hmac` caches imported keys.** It holds up to 16 keys of at most 256 bytes, keyed by the hash and the key bytes. It clears the cache when it is full. The cache started in webhooks. There, verifying without it was 2.9× slower on Node, and an HMAC in Chromium took 12 µs instead of 6 µs. It moved into `WebCrypto.hmac` so that oauth1 and any other caller get it too. webhooks now uses `WebCrypto.hmac` as its default.

## @portable/mime-headers API

**Two verb pairs.** Encoded words use `encodeWord`, `encodeWords`, and `decodeWords`, because RFC 2047 is an encoding of text. Structured values use `parseValue` and `formatValue`, and `parseAddresses` and `formatAddresses`, because the text is a syntax that people read and write. AGENTS.md now has a rule for the `parse` and `format` pair. We also considered one `encode` and `decode` pair for everything. It would hide that `parseAddresses` discards comments and whitespace.

**Charsets come from a `CharsetEncoder` that you pass,** not an optional dependency on @portable/charset. Decoding uses `TextDecoder`, which covers every charset a mail client meets. Only encoding into a legacy charset needs a table. Every `Charset.Charset` has an `encode(text)` method, so you can pass a charset from @portable/charset as it is. The package stays free of dependencies.

**No dependency on @portable/quoted-printable.** RFC 2047 Q encoding writes `_` for a space, and has a smaller set of safe characters than quoted-printable. Sharing the encoder would need options that only this package uses.

**Strict address parsing is an option on `parseAddresses`,** not a separate validator. Here, email-addresses' strict RFC 5322 mode and addressparser's lenient mode share one grammar. The option only rejects what the lenient parser repairs.

**Different from upstream:** `parseAddresses` removes quotes around a local part. It keeps only the first address of `<x@evil.com @good.com>`, and accepts UTF-8 addresses as RFC 6532 allows. `formatValue` writes RFC 2231 continuations for long parameters.

## @portable/spf API

**`Spf.check({ ip, sender, helo }, { resolver, receiver, signal })`, named after RFC 7208's `check_host()`.** We passed over `verify`, because in webhooks it throws on failure, and an SPF `fail` is a result, not an error. `check` rejects only for an invalid `ip`.

**The resolver is required, with no default.** A default of `Dns.create()` would save one line. But the resolver decides which server sees the client's IP through `%{i}` in `exists` lookups. Mail servers usually have their own resolver. A default would also put DNS-over-HTTPS code into Node bundles. `Spf.Resolver` is a `Pick` of five `Dns.Resolver` methods, so `node:dns/promises` and small test fakes both match it.

**RFC 7208 behavior only.** There is no lenient mode like mailauth's default, and no options for the lookup limits. A syntax error anywhere gives `permerror`. Empty answers and `EBADNAME` count as void lookups.

**No Received-SPF or Authentication-Results headers.** The result's `identity` and `domain` are enough for @portable/mail-auth to build them.

## @portable/dns API

**`Dns.create({ endpoints, fetch, timeout })` returns Node's method names,** such as `resolve4`, `resolveTxt`, `resolveMx`, and `reverse`. It also has `query(name, type)` for the whole decoded packet. The function was first named `createResolver`. The `Resolver` type has the one-argument methods, which `node:dns/promises` also has, so SPF, DMARC, and DKIM accept either. If you move from Node, you change only the line that builds the resolver.

**`QueryError` copies Node's `code`, `syscall`, `hostname`, and message.** Existing handling of `ENOTFOUND` and `ENODATA` therefore keeps working. An abort rejects with `signal.reason`, as `fetch` does.

**GET requests with ID 0,** so that responses can be cached and browsers send no CORS preflight. A truncated response is an error, and the resolver tries the next endpoint.

**No cache, `ttl` option, `resolveAny`, or `resolveTlsa`,** because `query()` covers them.

**Different from Node:** the resolver decodes TXT as UTF-8 and returns only records on the question's CNAME chain. It gives `ENODATA` for a CNAME-only answer.

## @portable/oauth1 API

**`sign(request, options)` returns a new signed `Request`, and `authorization(request, options)` returns only the header value.** The alternatives were oauth-1.0a's `authorize` and `toHeader`. Inputs are `Request` objects, so `sign` signs exactly the URL and body that `fetch` sends. Reading the body costs about 10 µs per POST.

**The option is `signatureMethod`, defaulting to HMAC-SHA1,** because `method` reads as the HTTP method. oauth-1.0a defaults to PLAINTEXT.

**The pluggable functions are `hmac`, a `WebCrypto.Hmac`, for the signature, and `digest` for the body hash.** Every package that takes pluggable crypto works this way.

**The defaults are `WebCrypto.hmac` and `WebCrypto.digest`,** as for every package. The decision above explains why.

**The signed form POST benchmark allows 50%.** Reading the body and building a second `Request` in undici costs more than oauth-1.0a's string handling. Hashing is not the gap.

**No HTTP client.** `fetch` follows redirects with the old signature, and the README shows how to sign again.

**`timestamp` is a `Date`,** as in `Webhooks.sign` and every result in this repo. It was a number of seconds, so the same option name took different types in two packages that are often used together.

## @portable/webhooks API

**One `verify(input, { scheme, secret })`,** not a function per provider. There is then one result type, one error class, and one set of options. `sign` mirrors it and returns the provider's headers. The `scheme` string later became a scheme object, as "Webhooks schemes are objects of functions" describes.

**The default is `WebCrypto.hmac`, which caches imported keys,** as the decision above describes. Commit 6950f78 briefly made @noble/hashes the default, which is 1.6× faster than standardwebhooks on Node. You can still pass it as `hmac`.

**`verify` returns `{ body, id, timestamp }` as text, not parsed JSON.** Slack commands and GitHub form deliveries aren't JSON. The `id` lets you drop replays.

**One `VerificationError` with a `code`, instead of the shared error names.** The codes are `missing-header`, `malformed-header`, `signature`, and `timestamp`. Every failure maps to the same 4xx. Mistakes in the call throw `TypeError` or `RangeError`. The signature is checked first, so `timestamp` always means a genuine but stale message.

**The tolerance applies in both directions,** while Stripe and Slack accept any future timestamp. There is no SHA-1 for GitHub, because GitHub always sends SHA-256.

**Benchmarks assert only against WebCrypto or pure-JS implementations.** On Node, libraries on `node:crypto` are 3 to 8× faster than any web-standard HMAC, so the README lists them for reference.

## Tests are a separate workspace package in `packages/<name>/test/`

**Options:**

- `src/_test/` inside each package, the first layout
- a sibling `test/` directory with its own `package.json`

**Trade-offs:** a separate package keeps upstream libraries, their `@types`, and Node types out of the published `package.json`. It also makes tests import the package by name through its `exports` map. It adds one workspace package per package. Tests can still import unexported code by path.

**Chosen:** `test/`, named `@portable/<name>-test`. Shared tools stay in the root: Vitest, TypeScript, Playwright, and @types/node. `tsconfig.test.json` type-checks every test directory, which `tsc -b` didn't do before.

## @portable/json-stream API

**`DecoderStream({ paths })` emits `{ path, value }` for values at JSONPath expressions, and `encodeStream(value)` returns a `ReadableStream<Uint8Array>`.** Line-delimited JSON moved to its own package, @portable/jsonl, with `Jsonl.DecoderStream` and `Jsonl.EncoderStream`. Developers look for line-delimited JSON as its own problem. Its own package can also use `DecoderStream` and `EncoderStream`, as the other codecs do. The package is named for JSON Lines, `.jsonl`, because OpenAI, Hugging Face, and agent transcripts use that name. NDJSON is the older name, and the ndjson npm package and Elasticsearch still use it. JSON Lines and NDJSON describe the same format.

**No runtime dependency on lines, and only `Streams.abortable` from streams.** Splitting on `\n` inline is faster. `encodeStream` needs its own pull source, so that cancelling can interrupt a pending read.

**Functions in the value are thunks,** called when the writer reaches them. Work such as a query then starts only when it is needed. `JSON.stringify` drops functions instead.

**The decoder builds each matched value with `JSON.parse` on the matched slice.** That is faster, and it parses exactly like `JSON.parse`. The decoder reports a syntax error inside a match when that value ends, not at the bad character.

**`encodeStream` always writes streams and async iterables as arrays.** There is no `cycle` option. A circular structure or a BigInt fails as it does in `JSON.stringify`.

## @portable/png API

**Async `decode` and `encode` use `DecompressionStream` and `CompressionStream`, and `decodeSync` and `encodeSync` require a zlib function,** such as fflate's or `node:zlib`'s. The alternative was one function with mixed return types or overloads.

**Output is always 8-bit RGBA.** `encode` takes `{ width, height, data }`, so you can pass a canvas `ImageData` or a decode result as it is. 16-bit precision is lost, and there is no 16-bit or palette writing.

**No compression level option,** because `CompressionStream` has none. You set a level inside your own `deflate`.

**Rows are filtered by the smallest signed-byte sum,** as libpng does.

**The `DecompressionStream` decode benchmark allows 50%.** Node's `DecompressionStream` hands zlib one 16 KiB chunk at a time to the thread pool. That adds 10 to 25 ms on a 1024×1024 image. With `node:zlib`, our decoder is faster than pngjs, at 28 ms against 37 ms in the README table.

**Different from pngjs on purpose:**

- A `tRNS` pixel keeps its color with alpha 0.
- Gray output uses BT.709 luma.
- Bytes after `IEND` are ignored.
- If a header claims more pixels than the data holds, `decode` throws before it allocates. pngjs tried to allocate 40 GB.

## @portable/charset API

**Charset objects imported from subpaths, plus `load(label)` for labels known only at runtime.** A registry keyed by string would pull every table into every bundle. `encode` from the root is 1.0 kB gzipped, and one single-byte charset adds 0.6 kB. The largest family is gbk or big5, at 18 kB.

**Where iconv-lite disagrees with WHATWG, the package uses the WHATWG label mapping.** `latin1`, `ascii`, and `iso-8859-1` encode as windows-1252, and `gb2312` encodes as GBK. That is how browsers and `TextDecoder` read them back.

**`encode` writes `'?'` for an unmappable character by default,** as iconv-lite does. A `'?'` can't inject markup into CSV or email. The other options are `'html'`, `'error'`, and a function.

**No `decode`,** because `TextDecoder` covers it. There are no base64, hex, or binary codecs either, because other packages cover them.

**Tables are packed varints.** gb18030 is therefore 17 kB gzipped, against iconv-lite's 32 kB. Each charset costs 128 kB of memory after first use.

**Phase 2, not built yet:** DOS code pages such as cp437 and cp850, UTF-7, UTF-32, and CESU-8.

## @portable/base64 API

**Three decode modes.** `'loose'`, the default, and `'strict'` match the `lastChunkHandling` of the platform's `fromBase64`. `'mime'` follows RFC 2045 and libbase64. It skips unknown characters, reads both alphabets, and never throws. We didn't make libbase64's lenient behavior the default, because characters dropped without a sign hide corrupt data, as base64-js #81 shows.

**The package uses native `toBase64` and `fromBase64` when the runtime has them.** Node 24 doesn't, so Node runs the JavaScript fallback. Chromium's tests check the fallback against the native methods on over 1,000 inputs. The stream decoder always uses the JavaScript code, to avoid a second path to test.

**Plain encode and decode have no 25% benchmark assertion against libbase64 and `Buffer`.** Both call C++ `Buffer`, which is about 6× faster than our JavaScript on Node. The comparisons with base64-js, js-base64, and libbase64's wrapping and streams are asserted, and we win them.

**`omitPadding` defaults to false even for base64url,** as on the platform, unlike `Buffer` and js-base64. **Wrapping is off by default.**

**The oracle is libbase64 1.3.3,** because 1.4.x is less than a day old. The cases come from 1.4.1's tests.

## @portable/dns-packet API

**`encode(packet, { compress, framing })` and `decode(bytes, { framing })` are the whole API.** `framing: 'tcp'` replaces `streamEncode` and `streamDecode`. We dropped `encodingLength`, writing at an offset, and `encode.bytes`, because `encode` returns an array of the exact size.

**Compression is off by default.** Queries rarely gain anything from it, and dns-packet's default made output depend on name order.

**Code tables and flag bits are internal.** Packets carry a `flags` object of booleans. Unnamed codes use RFC 3597 names, such as `TYPE65534`. An unknown name throws.

**TXT decodes to `Uint8Array[]`,** which keeps binary and DNS-SD data intact. @portable/dns can turn it into text.

**CAA `flags` is the whole byte, and SVCB and HTTPS stay raw bytes.** DNSSEC-signed data therefore re-encodes exactly.

**No subpath for decode-only use.** Encode and decode together are 7.4 kB minified and gzipped.

**Addresses are parsed and formatted by @portable/ip.** `encode` passes each A, AAAA, and CLIENT_SUBNET address to `Ip.parse`. It wraps the error in `InvalidInputError`, with the original as `cause`. `inet_aton` reads `010.0.0.1` as octal 8, so it throws here, as it does everywhere else in the family. A zone throws too, because DNS can't carry one. `decode` formats addresses with `Ip.format`, so an IPv4-mapped address is `::ffff:192.0.2.1`. RFC 5952 section 5 recommends that form, and Node's `resolve6` writes it.

With a parser of its own, the package was 7.0 kB. But the two parsers had already drifted apart. The package read `010.0.0.1` as 10.0.0.1, and wrote mapped addresses in hex. @portable/dns already bundles ip, so it gets smaller.

## @portable/quoted-printable API

**The oracle is libqp 3.0.1, copied into `test/fixtures/`.** 3.0.1 fixes output that depended on chunks, split UTF-8 sequences, and a boundary injection. But it was published hours ago, and `minimumReleaseAge` refuses it, tarball URLs included. For the cases that 3.0.1 didn't change, the tests install libqp 2.1.3 from npm. Replace the copy with `libqp@^3.0.1` once it is a day old.

**A bad `lineLength` throws a `RangeError`.** libqp treats bad values as 76 or 4 without a warning. A bad option is a programming mistake, so it doesn't need its own error class.

**No `newline` option,** unlike base64 and csv. RFC 2045 requires CRLF for soft breaks, and `encode` keeps hard breaks as they are in the input.

**Strings are UTF-8 in both directions.** libqp's `decode` reads each character's low byte.

**Linear-time tests run only in Node and retry up to 3 times.** Other processes on the machine made linear runs measure up to 24× slower. A quadratic regression, about 64×, still fails every attempt.

## @portable/image-size API

**`parse(bytes)` and `parseStream(stream, { maxBytes })`.** `parseStream` cancels the stream once it knows the size. For example, it reads 5 KB of a 730 KB JPEG. It takes only a `ReadableStream`, so you pass `blob.stream()` or `response.body`. We dropped `imageSizeFromFile`, `disableTypes`, which was global state, and `types`.

**HEIF size comes from the primary item, with clean aperture and rotation applied.** image-size takes the first or largest `ispe`. It reports a 16×64 image as 63×64, and lists every tile of a tiled photo. HEIF results have no `images` list.

**A cut-off box-based file throws `TruncatedError`.** If the input ends during the search for a box, a cut file and a file without the box look the same. Throwing `TruncatedError` for both means that a prefix of a valid file is never reported as malformed.

**Reaching `maxBytes` throws `MaxBytesError`, not `TruncatedError`.** As AGENTS.md asks, the error is named after the option. You can then tell a cut-off file from a limit that you can raise.

**The oracle runs against npm's image-size 2.0.4,** which is newer than the last public GitHub commit, 2.0.2.

## @portable/exif API

**`parse(bytes)` returns one tag object per IFD, plus `latitude`, `longitude`, `imageSize`, and `thumbnail`.** The IFDs are `ifd0`, `exif`, `gps`, `interop`, and `ifd1`. In a merged object, the thumbnail's `Orientation` can replace the image's, as exif-parser #30 shows. GPS and interop tag ids also collide.

**Dates stay strings, and `parseDate(value, { offset })` turns one into a `Date`.** EXIF dates have no time zone, so building a `Date` while parsing would hide a guess.

**Rationals are numbers, n/d,** as in exif-parser and exif-reader. **Binary values are `Uint8Array` views** into the input, not copies.

**Only a bad TIFF header or an unknown format throws.** `parse` skips a bad IFD or value, so it still returns what it can read from a damaged file.

**Tag names are ExifTool's,** as exif-parser and exifr use, plus the EXIF 2.31 and 2.32 tags. Unknown tags are keyed by hex id.

## @portable/streams API

**Chunk types:** only `Uint8Array` and `string`. Anything else throws a `TypeError`. get-stream also accepts `ArrayBuffer`, `DataView`, and other typed arrays. But the API conventions say bytes are `Uint8Array`, and raw-body's `NaN` length bug came from mixed chunk types. Some callers have to wrap chunks.

**`transform()` returns `{ readable, writable }`, not a `TransformStream`.** Support for `Transformer.cancel` varies between runtimes. The generator needs to see cancellation, so that its `finally` blocks run. The pair still works with `pipeThrough`. Cancelling the output ends `source` instead of throwing into it, as through2 does, so code after the `for await` loop still runs.

**Operators are factories, not classes.** Like the array and iterator helpers, `map`, `filter`, `tap`, `batch`, and `limitBytes` take a function or a number. AGENTS.md now allows this for generic operators.

**`MaxBytesError` is its own class,** because hitting a limit is not truncated, invalid, or unsupported input.

**`concat` and `merge` replace merge2's nested arrays.** `merge2(a, [b, c])` becomes `concat(a, merge(b, c))`.

**No limit on `toArray`, and no `bufferedData` on errors.** The memory risk is in bytes. Partial data on the error would hold up to `maxBytes` after you have given up.

**`toText` decodes chunk by chunk.** Joining the bytes and decoding once was 37% slower than get-stream.

## `maxLength` in @portable/lines applies to every line

**Options:**

- copy split2, which only checks the unfinished line at the end of each chunk
- check every line

**Trade-offs:** if we copy split2, the oracle tests match in every case. But whether a long line is caught would then depend on chunk boundaries, which you don't control.

**Chosen:** check every line. The README and `PARITY.md` document the difference, and the oracle test leaves out `maxLength`.

## No mapper argument in `Lines.DecoderStream`

**Options:**

- keep split2's `split2(mapper)`
- leave mapping to another `TransformStream`

**Trade-offs:** a mapper is shorter to write. But it is a second job inside a package meant for one, and `Streams.map()` does the same job.

**Chosen:** no mapper. The README shows the `TransformStream` equivalent.

## Empty lines are kept by default

**Options:**

- keep them, as split2 does
- drop them, as byline does

**Chosen:** keep them, as split2 does. split2 has far more users, and dropping data by default is surprising. `skipEmpty: true` gives byline's behavior.

## Git hooks through Vite+ instead of simple-git-hooks

**Options:**

- simple-git-hooks with nano-staged, which ox uses
- Vite+'s built-in `vp config` hooks and `vp staged`

**Trade-offs:** Vite+ already bundles lint-staged and installs a hook dispatcher, so it needs no extra dependencies. simple-git-hooks is better known.

**Chosen:** Vite+. Hook scripts are plain files in `.vite-hooks/`.

## Benchmarks fail only when the original is more than 25% faster

**Options:**

- require us to be faster
- allow any slowdown
- allow a fixed margin

**Trade-offs:** `Lines.DecoderStream` is about 8% slower than split2 on Node, mostly because Web Streams cost more per chunk than Node streams. If we required a win, Node-specific overhead would block a correct package.

**Chosen:** a 25% margin, which still catches real regressions. The git hooks don't run benchmarks, because timing on a laptop is noisy.

## TypeScript 6, not 7

**Options:**

- TypeScript 7, the Go port, now `latest`
- TypeScript 6

**Trade-offs:** zile and other tools call TypeScript's JavaScript API, which TypeScript 7 doesn't have. arktype keeps TypeScript 6 around for the same reason.

**Chosen:** 6.0.3 for `tsc` and zile. `vp check` already type-checks with the Go toolchain through tsgolint.

## Open questions from the package plan

**Umbrella portable package:** not claimed yet. It needs an npm publish from the account that owns the npm scope. Nothing depends on it until several packages exist.

**content-disposition and cookie-signature:** point to @remix-run/headers and @remix-run/cookie instead of building them. Both are maintained, dependency-free, and web-standard.

**Package names:** mime-headers and mime-stream. MIME is the format they handle, and the same code applies to MIME outside mail, such as `multipart/related`.

**@portable/dns:** yes, as a separate package from dns-packet. SPF and DMARC need a resolver, and dns-packet users don't.

**License:** MIT, the same as almost every library we replace.

## Agent skills live in `.agents/pstack/`

**Options:**

- `.claude/pstack/`
- `.agents/pstack/`

**Chosen:** `.agents/pstack/` holds the copies. `.claude/skills/<name>` and `.agents/skills/<name>` are symlinks, so Claude Code and agents that read `.agents/skills` both find them. AGENTS.md is the guide, and CLAUDE.md imports it with `@AGENTS.md`.

## `Exif.parseStream` limits memory, not bytes read

**Options:**

- `maxBytes` as the most bytes read from the stream, as in `ImageSize.parseStream`
- `maxBytes` as the most bytes held in memory at once

**Trade-offs:** WebP files usually store the `EXIF` chunk after the image data. PNG files may store `eXIf` after `IDAT`. A limit on bytes read would fail on those files at any default small enough to matter, even though `parseStream` skips the image data without keeping it. To limit the download, pipe the body through `Streams.limitBytes`.

**Chosen:** bytes held in memory, with a 16 MiB default. `parseStream` holds TIFF files whole, and HEIF files with `mdat` before `meta`, so the limit applies to them.

## `Exif.parseStream` reads the thumbnail only from the EXIF data

**Options:**

- keep every byte up to the thumbnail
- take `thumbnail.bytes` from the EXIF segment or chunk only

**Trade-offs:** `parse` slices the thumbnail from the whole input. In a malformed JPEG whose IFD1 points past the APP1 segment, it therefore still returns bytes. If `parseStream` kept everything up to that point, it would undo the skipping.

**Chosen:** the EXIF segment or chunk only. In valid files, the thumbnail is inside it. `parseStream` returns the same result as `parse` on every fixture.

## `Streams.tee` defaults to 16 chunks or 64 KiB

**Options:**

- no default, so that you pick a limit on every call
- the platform default of 1 chunk
- `Infinity`, as the platform's `tee()` behaves
- Node's stream defaults of 16 objects or 64 KiB

**Trade-offs:** with 1 chunk, the fastest branch waits for the slowest on every chunk. That loses most of the point of reading branches at the same time. `Infinity` brings back the unbounded buffering that `tee` exists to prevent. A required option adds a decision to every call, although most calls only need some bound.

**Chosen:** Node's defaults, 16 chunks with `unit: 'chunks'` and 65536 bytes with `unit: 'bytes'`. Node users already know these numbers. They bound memory to 16 chunks or 64 KiB for each slow branch.

## Don't rerun every test when a package.json changes

Vitest's default `forceRerunTriggers` includes `**/package.json`. `vp test run --changed` therefore ran the whole repo whenever a commit added a package or a test dependency, which was almost every push. `vite.config.ts` now keeps only the config files as triggers. Before a push, a dependency version bump no longer reruns the tests of the packages that use it. `pnpm test` still runs them.

## `Exif.StripStream` is a class

**Options:**

- a `StripStream` class
- a `stripStream(options)` factory

**Trade-offs:** AGENTS.md keeps lowercase factories for generic operators that take a function or a number, such as `Streams.map(fn)`. Stripping is a fixed transform named for what it does, like `TextDecoderStream` and `CompressionStream`.

**Chosen:** `Exif.StripStream`, a `TransformStream` subclass.

## `Exif.strip` keeps HEIF offsets and doesn't handle TIFF

**Options:**

- rewrite HEIF `iinf`, `iloc`, and `iref` to remove the `Exif` and XMP items and their data, and shift every offset after them
- remove the items from `meta`, pad `meta` with a `free` box, and overwrite the items' data with zeros
- overwrite the data only
- throw `UnsupportedError`

**Trade-offs:** shifting offsets saves the size of the metadata, which is a few kilobytes in a photo from an iPhone. `mdat` may come before or after `meta`. A stream would therefore have to hold the whole file before it could rewrite the offsets. A HEIF image sequence also stores offsets in `stco` boxes under `moov`, and those would have to change too.

Padding keeps every byte outside `meta` at its offset. The stream then holds only the file up to the end of `meta`, and doesn't need to read `moov`. Every removed `infe` box is at least 20 bytes, so the padding always has room for the `free` box header. If `strip` overwrote the data alone, it would leave an `Exif` item that readers try to parse.

The first version of `strip` threw `UnsupportedError` for HEIC. iPhones save photos as HEIC by default, so `strip` couldn't remove metadata from photos uploaded from an iPhone. A TIFF file stores its EXIF IFD beside the image IFDs, so it needs a TIFF writer.

**Chosen:** remove the items, pad `meta`, and overwrite the data with zeros. A stripped file then has the same length as the original. libheif reads the same images, thumbnails, and ICC profile from a stripped file as from the original. It finds no metadata blocks in the stripped file. `keepOrientation` and `keepColorProfile` don't apply to HEIF, because `strip` keeps every item property. That includes `irot`, which readers use to rotate the image, and `colr`, which holds the ICC profile. TIFF still throws `UnsupportedError`.

## `Exif.StripStream` holds a whole WebP file

**Options:**

- hold the file
- write the RIFF header before knowing the output size

**Trade-offs:** the RIFF header stores the file size, and the `VP8X` chunk stores the EXIF flag. Both come before the `EXIF` chunk, which usually follows the image data. Writing them early would mean guessing.

**Chosen:** hold the WebP file, and strip it at the end. JPEG and PNG are written as they arrive.

## Decisions from the second batch of packages

We recorded these as we built each package. Each package's README and PARITY.md have the details.

**dkim** buffers the canonicalized body and calls `crypto.subtle.digest` once. For large messages, the `hasher` option takes an incremental hasher, such as noble's `sha256.create()`.

**dkim and dmarc** reject with `signal.reason` on abort. `Spf.check` now does too, as "`Spf.check` rejects with `signal.reason`" describes.

**dmarc** finds the organizational domain with the RFC 9989 DNS tree walk by default. It takes a public-suffix function as an option, so no suffix list ships with it. Its verb is `check`, as in spf, because a DMARC fail is a result and not an error. `from` is a domain, and you extract it from the header.

**ip** `contains` treats an IPv4-mapped IPv6 address and the IPv4 address as the same, as Node's `BlockList` does. That is the safer choice for SSRF allowlists. `range` classifies addresses outside `2000::/3` as `reserved`. `parseCidr` clears host bits.

**random** throws `RangeError` for bad arguments, as dns and base64 do. It throws on reversed bounds instead of swapping them. `seeded` is xoshiro128** seeded with SplitMix64, and its output changes only in a major version.

**bytes** `concat` always copies, so the result never shares memory with an input. base64, streams, and png now depend on bytes. That is why L0 is no longer free of dependencies.

**password** writes the PHC format and also reads passlib's. Hashes from other algorithms throw `UnsupportedError`, so migration code can fall back to the old verifier. Deployed Workers cap PBKDF2 at 100,000 iterations, while `wrangler dev` doesn't, and the README says so.

**timers** clears its own timeout timer instead of using `AbortSignal.timeout`, whose timer can't be cleared. `retry` timeouts are per attempt. `poll` has no `timeout`, because `AbortSignal.timeout` limits the whole call.

**queue** combines the queue's signal and each task's signal with `AbortSignal.any`. An aborted task keeps its slot until it settles, so `concurrency` is never exceeded. `clear()` rejects waiting tasks.

**websockets** treats server close codes 1000, 1002, 1003, and 1007 to 1010 as final, because a retry would get the same rejection. Its namespace is `WebSockets`, so that it doesn't shadow the global `WebSocket`.

**csv** throws on ragged rows unless `relaxColumnCount` is set. It also throws on repeated header names, because the alternatives rename or drop a column without telling you. It has no `cast` option.

**compress** has no `EncoderStream`, because `CompressionStream` already does that job. Its `DecoderStream` joins small input chunks to avoid the platform's 4 KB output chunks.

**mime-stream** is not built on lines, so binary bodies and bodies that aren't UTF-8 come back byte for byte. `splitHeaders` is a separate function that gives dkim an untouched body stream.

**mail** has no file or URL access. You pass a stream, a `Blob`, or bytes, so the package can't be used to make a request to an internal address (SSRF). It throws for an invalid address instead of quoting and sending it.

**smtp** requires STARTTLS unless `secure: 'off'`. AUTH over plain text needs `allowInsecureAuth`. Timeouts come only from `signal`.

**sse** splits lines inline instead of using lines, to keep one `TransformStream`. `connect` reconnects after a clean end. A `retry` field from the server replaces `delay`.

**websockets and sse** take `Timers.Delay` and compute waits with `Timers.backoff`.

**idna** ships its own Unicode 18 tables instead of calling `URL`, because Node and Chromium both differ from UTS #46. [idna uses the URL host parser instead of its own tables](#idna-uses-the-url-host-parser-instead-of-its-own-tables) records why the package later dropped these tables.

## Retry callbacks take an `{ attempt }` object

The retry callbacks receive the attempt number in an object. These are `retryIf`, `onRetry`, the reconnecting clients' `reconnectIf`, and a `delay` function:

```ts
retryIf(error, { attempt });
onRetry(error, { attempt, delay });
reconnectIf(close, { attempt });
delay({ attempt, error });
```

Before, `retryIf` and the sse `reconnectIf` took the number as a positional, and `onRetry` took an object. websockets' `reconnectIf` took no number. A `delay` function took `error` as an optional positional, because `poll` has no error to pass. With an object, a callback can get a new field later without breaking callers. Every `reconnectIf` can now return a promise, as `retryIf` could.

## `@portable/streams/node` is a plain subpath export

**Options:**

- export `./node` only under the `node` condition, as packages.md planned
- a plain `./node` export with `src`, `types`, and `default`, like every other entry

**Trade-offs:** with only a `node` condition, a browser or Workers bundle that imports the entry fails to resolve it. That error is clearer than a missing `node:stream`. But zile adds a `default` condition to every export when it publishes, so the published package would have one anyway. `tools/lint/src/packages.test.ts` also requires the same three conditions for every entry. Bun and Deno resolve `node:stream` either way.

**Chosen:** a plain export. The module JSDoc and the README say that it runs in Node, Bun, and Deno. `tools/workers/src/run.ts` leaves `./node` entries out of the Worker bundle.

## `@portable/streams/node` has only `toWeb`'s two functions

**Options:**

- the full plan in packages.md, with `fromWeb`, `toWebWritable`, `fromWebWritable`, `toWebTransform`, `fromWebTransform`, and `pipeToNodeResponse`
- only the conversions that Node's built-ins get wrong

**Trade-offs:** we built and benchmarked the full set first. On Node 24, `Readable.fromWeb`, `Writable.toWeb`, `Writable.fromWeb`, `Duplex.toWeb`, and `Duplex.fromWeb` already follow backpressure and propagate errors. The `fromWeb` functions also take a `signal`. Apart from `Duplex.toWeb`, our versions of these took up to 1.3× as long as Node's. Wrapping them would add API to keep stable, without fixing anything that most uses need. `Readable.toWeb` has real gaps. It passes `setEncoding` strings through and reads 128 KB ahead of its reader. It also takes no `signal`, and returns `ReadableStream<any>`.

**Chosen:** use the platform where it works, as philosophy rule 7 says for existing packages. The entry has `toWeb` and `toWebObjects`, and the README points to `node:stream` for the rest. `pipeToNodeResponse` would be `stream.pipeTo(Writable.toWeb(res))`.

## `NodeStreams.toWeb` and `toWebObjects` are two functions

**Options:**

- one `toWeb` that returns `ReadableStream<unknown>`
- one `toWeb` with a type parameter for the chunk type
- `toWeb` for bytes, and `toWebObjects` for object mode

**Trade-offs:** a `Readable` doesn't declare its chunk type, or whether it is in object mode. One function therefore can't type its result from its argument. With `unknown`, every byte stream needs a cast before `pipeThrough(new TextDecoderStream())`. A type parameter that appears only in the result lets you pick any chunk type without a check, so it is no safer than a cast. AGENTS.md says to write two functions when the result type would change.

**Chosen:** two functions. `toWeb` returns `ReadableStream<Uint8Array<ArrayBuffer>>`. For a chunk that isn't bytes or a string, it errors with a `TypeError`. `toWebObjects` returns `ReadableStream<unknown>`.

## `NodeStreams.toWeb` wraps a `Buffer` without copying it

**Options:**

- copy every `Buffer` chunk, as `Readable.toWeb` does
- copy only a `Buffer` that shares its `ArrayBuffer` with others
- wrap the `Buffer`'s memory in a plain `Uint8Array`

**Trade-offs:** a small `Buffer` shares Node's pool, which is 64 KiB in Node 24. Transferring a chunk's `ArrayBuffer` therefore detaches the other buffers in the pool. Copying the pooled ones avoids that. But in Node 24 a 4 KB `Buffer` is pooled, so most chunks of a typical stream would be copied. The `Buffer` that the Node stream passes to `NodeStreams` already shares the pool. A `Uint8Array` over its memory therefore shares nothing that the `Buffer` didn't.

**Chosen:** a `Uint8Array` over the same memory, and a copy only for a `SharedArrayBuffer`. The README says not to transfer a chunk's `ArrayBuffer`.

## The site's examples are static pages built outside Vocs

**Options:**

- a Vocs page that renders the example as a React component
- a Vocs page that loads the example in an `iframe`
- a static page that Vite builds into `site/public/examples/`

**Trade-offs:** the Bluesky stream example fills the window with a canvas and a code panel. The docs layout around it would only take up space. A React page would need its canvas loop rewritten as a component. A static page runs the same `index.html` and `app.ts` that you can copy. Vocs doesn't know about the page, so its dead-link check rejects a Markdown link to it. Its router would also load a sidebar link to it as a missing route.

**Chosen:** static pages. `site/scripts/examples.mjs` builds each folder in `site/examples/` with Vite, and highlights its code blocks with @pierre/highlights. The sidebar entry is marked `external`, and adds the base path itself. The Realtime guide links to the page with an `<a>` element that reads `import.meta.env.BASE_URL`.

## The site preview has a pull request button and keeps the `preview` label

**Options:**

- keep only the `preview` label
- replace the label with a `workflow_dispatch` button from GitHub PR Buttons
- keep the label, and add the button

**Trade-offs:** the label publishes a preview and then updates it on every push. That costs a run per push for as long as the label stays on. A button publishes once per click and doesn't need the label, but a later push doesn't update the preview. A dispatched run has no pull request in its payload. The workflow therefore looks up the open pull request for the branch. It uses the pull request's number in the cache key and its head commit in the deployment. The verify workflow gets no button, because CI runs only for `main`.

**Chosen:** both. If a pull request needs only one preview, the "Publish site preview" button in `.github/pr-buttons.yml` publishes it without a run on every later push. The label still keeps a preview up to date on each push.

## Lists take a serial comma, checked by a heuristic

**Options:**

- state the rule in AGENTS.md, and leave it to review
- check it with a part-of-speech tagger
- check it with a regular expression, and skip the matches that look like clauses

**Trade-offs:** the repo had about 1,000 lists without the comma. A tagger would be a new dependency of `tools/lint`. It still couldn't tell "a revoked or invalid key", which is one item, from a list. A regular expression for "A, B and C" also matches clauses such as "When it aborts, `encode` and `decode` reject". It therefore needs rules that skip them, and each rule also skips some real lists.

**Chosen:** the regular expression in `findMissingSerialComma`. We tuned its skip rules until every false positive left in the repo was a sentence that read better reworded. It misses lists such as "In Node, Bun and Deno". `prose.test.ts` runs it on Markdown, comments, test names, and package descriptions. The commit-msg hook runs it on commit messages. If it flags a sentence by mistake, reword the sentence. Often that means semicolons between items that contain their own `and`.

## The site maps common tasks to packages on one web platform page

**Options:**

- keep the list of packages we don't build only in the "Not building" section of [packages.md](packages.md)
- give that list its own "Recommended packages" page
- list every common task on one page, with a Portable package or another project's package for each

**Trade-offs:** packages.md is written for contributors. It records what we dropped from the plan, and it isn't published on the site. A "Recommended packages" link in the Introduction would put other projects' packages above our own in the sidebar. The guides cover only areas that have a Portable package. No guide could therefore mention a package for HTTP routing or tar archives. A column with the libraries that each package replaces would tell readers what not to use. But each package README already lists those libraries.

**Chosen:** a page titled "Web platform" in the site's Introduction section. On that page, "web platform" means the APIs that every runtime shares. The page lists packages built only on those APIs. It has one table per area, with columns for the task and the package. The tasks come from the "Not building" list and from a survey of 1,037 popular and trending projects. The survey collected the Node APIs that their dependency trees call. We kept each API that an existing package already covers in every runtime.

We list another project's package only if its main entry point runs in three places: Chromium; workerd without `nodejs_compat`; and Node, Bun, and Deno. The check left out @peculiar/x509, because it throws unless the reflect-metadata polyfill is loaded. It also left out hash-wasm, because workerd doesn't allow compiling WebAssembly at runtime. The page says when a package also has a subpath that imports `node:*` modules, such as `modern-tar/fs` or `@remix-run/response/compress`.

## Conventions are a section of Getting started

**Options:**

- keep the Conventions page
- move the rules that change how you call a package into Getting started, and delete the page

**Trade-offs:** the Conventions page also listed rules for designing an API, such as where options go and that results are plain objects. Contributors need those rules, and AGENTS.md already lists them. The rules for calling a package fit in one section of Getting started. They cover the namespace import; `Uint8Array` input; `signal` and `close()`; and the error classes.

**Chosen:** a "Conventions" section at the end of Getting started, with the verb table and the error table. The site has no Conventions page.

## The pre-push hook runs `vp check` and the prose tests

**Options:**

- leave both to CI on `main`
- run them in pre-commit
- run them in pre-push

**Trade-offs:** CI runs only on `main`, so it finds an error only after the error is merged. That is how the ES2022 change reached `main` with `vp check` errors. Pre-commit runs `vp check --fix` only on staged files, and `--no-verify` or a merge skips it. `pnpm test:changed` runs a test only when a module it imports changes. `prose.test.ts` reads Markdown files instead of importing them. `pnpm test:changed` therefore never runs it for a change that touches only Markdown.

`vp check` adds about 10 seconds to a push, and the prose tests add about 1 second. Running both in pre-commit would add about 11 seconds to every commit, and pre-commit already formats and lints the staged files.

**Chosen:** pre-push runs `vp check` without `--fix`, then `pnpm check:prose`. Without `--fix`, `vp check` reports errors instead of changing files that are already committed. `findRuledOutWord` leaves "wins" and "names" out of the AGENTS.md list. Test names such as "the first address wins" use "wins" literally, and the repo often uses "names" as a plural noun.

## unjs packages are listed and benchmarked, not rebuilt

**Options:**

- leave the unjs packages out of the docs
- build Portable versions of the ones we would use
- list the ones that run everywhere on the web platform page, and add the ones that overlap a Portable package to that package's README and benchmarks

**Trade-offs:** unjs publishes about 30 runtime packages. Most of them are for HTTP servers, `fetch`, URLs, objects, and config. Only a few do the same job as a Portable package:

- image-meta, like image-size
- perfect-debounce, like `Timers.debounce`
- the base64 functions of undio, like base64
- consola, like log, which we already benchmarked

Portable has no package for the tasks that the rest solve. Those packages already work in every runtime, so we don't build our own. They include ofetch, ufo, defu, destr, scule, cookie-es, ohash, unstorage, ocache, h3, rou3, confbox, hookable, nanotar, uqr, unpdf, capnp-es, and std-env. crossws, srvx, and pathe were already listed.

A smoke test called each package's main entry point in three places: Chromium; workerd without `nodejs_compat`; and Node, Bun, and Deno. Every package passed except md4x. md4x compiles WebAssembly at runtime, and workerd doesn't allow that. The page leaves out uncrypto and undio's other conversions. They only wrap `crypto` and `Response`, which every runtime we support already has. It also leaves out db0, because db0 needs a connector for each database. unenv is left out too, because it makes Node APIs work in other runtimes, and Portable packages don't use Node APIs.

**Chosen:** the web platform page lists the packages that passed the smoke test, by task. The image-size README adds image-meta under "Replaces", in its benchmarks, and in its "Why use this over" section. The timers README does the same for perfect-debounce, and the base64 README does it for undio. image-size's oracle test also compares every valid fixture with image-meta.

We keep every Portable package that overlaps a unjs package. crossws is a WebSocket server, and websockets is a client. h3's event stream works only inside h3. ofetch's retries work only inside ofetch. uncrypto only exposes `crypto.subtle`, while web-crypto adds functions on top of it.

## idna uses the URL host parser instead of its own tables

**Options:**

- keep the Unicode 18 tables, about 16 kB gzipped
- add a `./url` entry point that uses the URL host parser, and keep the tables as the default
- make the parser version the default, and move the tables to `./tables`
- drop the tables

For the checks that the parser skips, we considered none, the bidi rule only, and the bidi rule plus the joiner rules.

**Trade-offs:** the tables give one answer in every runtime. With the parser, the answer depends on the runtime. On `IdnaTestV2.txt`, Chromium, Node 24, and Bun reject 9 valid cases with characters newer than their Unicode tables. Every runtime rejects 44 cases with a URL delimiter such as `?`. Every runtime also rejects 1 that `URL` reads as an IPv4 address. Chromium also rejects 42 that write `≮` or `≯` with U+0338.

No registry accepts those names, because IDNA2008 and the registries' rules allow only letters, digits, and hyphens. Registries also add a new Unicode version's characters years after runtimes do. The package converts real hostnames for display and input. The tables would therefore only change answers for names that nobody can register. `toAscii` uses the same parser as `fetch`. If `toAscii` accepts a host, `fetch` reads it the same way.

The parsers in Node and workerd skip the bidi rule. Without a check of our own, the package accepted invalid cases such as `0à.א`. The bidi classes take about 1 kB gzipped. They are merged into the seven groups that the rule tells apart, and stored only for valid code points. The joiner rules need Joining_Type and virama data. But converting the decoded labels back to ASCII already rejects every joiner case in the file in Chromium 153, Node 24, Bun, and workerd.

**Chosen:** drop the tables. `toUnicode` and `toAscii` use `hostToAscii` and decode the `xn--` labels. They then convert the decoded domain back, and apply the bidi rule. The package is 3.3 kB gzipped, and `scripts/generate.ts` writes only the bidi groups. `test/IdnaTestV2.conformance.ts` fails if the package accepts an invalid case or returns a different result. It also fails if the package rejects a valid case that the runtime's parser accepts. A runtime with older tables therefore doesn't fail it.

## A button starts CI on a pull request

**Options:**

- keep CI on `main` only
- run `verify.yml` on every pull request
- run it on pull requests with a label, as `site-preview.yml` does
- add a "Run CI" button to `.github/pr-buttons.yml` that dispatches `verify.yml` on the head branch

**Trade-offs:** the repo pays for each Actions minute, and a full run is nine jobs. The local checks and the pre-push hook cover most changes. Some changes depend on how each runtime behaves, such as idna using the URL host parser. The local environment may not have Firefox, WebKit, or Deno. Those runtimes are then first tested after the merge. A run on every pull request pays for the changes that don't need it. A label reruns CI on every later push, which costs more than one run per click. `verify.yml` already has `workflow_dispatch`, so a button needs no change to the workflow.

**Chosen:** a "Run CI" button. AGENTS.md says to use it only for changes that depend on runtime behavior.

## rpc has no `closed` promise, and websockets has no open flag

**Options:** to notice that an RPC connection ended, we considered a function `Rpc.closed(remote)` that returns a promise, and nothing. To know whether a websockets `Duplex` is open, we considered these:

- a `readonly isOpen: boolean` flag
- a `ready` promise
- nothing

**Trade-offs:** once `connect` takes the transport's `readable`, the stream is locked and has no close event. But you can pipe it through a `TransformStream` before you pass it in. `transport.readable.pipeTo(writable).then(onEnd, onFail)` then sees a clean end and a failure in five lines. If you abort `signal` or dispose the remote, you already know that the connection closed. `Rpc.closed` would only save those lines.

Web streams and WebTransport report their state as promises, such as `ready` and `closed`, not as flags to poll. `connect` already queues writes made before the socket opens, and rejects writes after it ends. A flag would only let you drop writes made in the moments before open.

**Chosen:** neither. We haven't built a `closed` or `ready` promise yet. Build one if several callers need to wait for the open or the end, and the wrapper keeps repeating.
