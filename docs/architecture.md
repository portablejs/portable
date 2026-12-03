# Portable architecture

Portable is a pnpm monorepo of small packages, published to npm under the @portable scope. The packages use only the WinterTC common API. That lets them run unchanged in browsers, Cloudflare Workers, Node 24+, Bun, and Deno. [packages.md](packages.md) lists the packages and the rules for what becomes one. This document covers how the repository is built, tested, and released.

Most of the setup is copied from [wevm/ox](https://github.com/wevm/ox), which is also a web-standard TypeScript library with multi-runtime tests. A few pieces come from [wevm/viem](https://github.com/wevm/viem) and [arktypeio/arktype](https://github.com/arktypeio/arktype). The sections below say where each part of the setup came from.

## Layout

```
portable/
├─ packages/<name>/
│  ├─ src/                 source, published as is
│  ├─ test/                tests, benchmarks, fixtures and PARITY.md: a private package
│  ├─ package.json
│  └─ README.md
├─ tools/
│  ├─ fuzz/                fuzz(), which runs fast-check properties for the fuzz tests
│  ├─ lint/                the portable oxlint plugin and the public API and package.json tests
│  ├─ worker/              runs the conformance tests in a browser Web Worker
│  └─ workers/             bundles every package into one Worker for workerd
├─ scripts/                bench, bundle size and README table scripts
├─ site/                   the docs site, built with Vocs from the READMEs and JSDoc
│  └─ examples/            demo pages that Vite builds into the site as static files
├─ docs/                   this file, packages.md, decisions.md, papercuts.md
├─ .agents/pstack/         agent skills copied from cursor/plugins
├─ .changeset/
├─ .github/workflows/      CI (verify.yml), npm releases (changesets.yml), and the docs site (site.yml, site-preview.yml)
├─ .vite-hooks/            git hooks
├─ AGENTS.md               rules for agents and contributors (CLAUDE.md imports it)
├─ vite.config.ts          format, lint, staged-file and test config
├─ tsconfig.base.json
├─ tsconfig.test.json      type-checks every package's test/ directory and tools/
└─ pnpm-workspace.yaml
```

## Toolchain

[Vite+](https://viteplus.dev) runs formatting, linting, type checks, tests, and git hooks from one config, as in ox. Its command is `vp`, and its config is `vite.config.ts`.

- `vp check` formats with oxfmt and lints with oxlint. With `typeAware` and `typeCheck` on, oxlint also type-checks through tsgolint.
- `vp test` is Vitest 5. Test code imports from `vite-plus/test`.
- `vp staged` runs checks on staged files for the pre-commit hook.

pnpm 11 manages the workspace. The `catalog:` in `pnpm-workspace.yaml` holds one version of every shared dev dependency. We copied two supply-chain settings from ox. `minimumReleaseAge: 1440` refuses any dependency version published less than a day ago. `trustPolicy: no-downgrade` refuses a version that lost the provenance its predecessor had.

## TypeScript

`tsconfig.base.json` is ox's strict config plus `isolatedDeclarations`. The strict config turns on `strict`, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, and `verbatimModuleSyntax`. `isolatedDeclarations` requires explicit types on every export, so a change to a function body can't change the public API by accident. Because JSR requires the same, publishing to JSR later needs no code changes. `importHelpers` is on with no tslib installed, which makes the build fail if TypeScript ever needs a helper.

Packages compile to ES2022. `target` is `es2022`, and `lib` is `ES2022`, `DOM`, and `DOM.Iterable`. [Runtime baseline](#runtime-baseline) explains why we chose ES2022. TypeScript has no WinterTC library and declares `fetch`, Web Streams, and `crypto.subtle` only in its DOM library, which is why `lib` includes `DOM`. Because `types` is empty, @types/node never applies to package code. Tests run only in current runtimes, so `tsconfig.test.json` raises `lib` to `ES2023`.

oxlint rejects globals and imports that the types allow but not every runtime has:

- `no-restricted-imports` rejects `node:*` and the bare Node built-in names.
- `no-restricted-globals` rejects Node and DOM globals, and the disposal globals that Safari 26 doesn't have.

The Node and DOM globals are `Buffer`, `process`, `global`, `require`, `__dirname`, `window`, `document`, `navigator`, and `localStorage`. The disposal globals are `DisposableStack`, `AsyncDisposableStack`, and `SuppressedError`.

Both rules are off for `*.oracle.test.ts` and `*.bench.ts` files, which run in Node to compare against Node libraries. `no-restricted-imports` is also off for the `./node` entries in `packages/*/src/node/**`, and for the tests of `@portable/streams/node`. Those entries need Node: `@portable/streams/node` converts between Node streams and web streams, and `@portable/sockets/node` opens sockets with `node:net` and `node:tls`. These files load @types/node with `/// <reference types="node" />`.

## Runtime baseline

Packages run on ES2022 and on the web APIs listed below. We don't ship polyfills, and no package patches a global. If you support older browsers, add polyfills yourself, for example with core-js. Your build won't add them for you. Vite, esbuild, and `tsc` rewrite newer syntax for older targets, but they never add a missing API. ox, viem, hono, and jose don't ship polyfills either. Each of them documents the oldest runtimes it supports and leaves polyfills to you. A polyfill patches a global when its module loads. If a package contained one, it couldn't declare `"sideEffects": false`, because a bundler that trusts the flag would drop the polyfill.

The table below shows how much of global browser usage supports each ES version. For each version, it gives the share of usage from browsers that support all of its features. It also gives the first Chrome, Firefox, and Safari versions that support them. The data is from caniuse-lite 1.0.30001817 and @mdn/browser-compat-data 8.1.6 as of October 2026. No ES version can reach more than 96.7%, because caniuse counts the remaining usage as supporting none of them. That usage comes from Opera Mini, UC Browser, QQ Browser, Internet Explorer, and browsers caniuse doesn't track. The rows don't count top-level await, because no package uses it and MDN lists Safari support before 27 as partial.

| ES version | Usage share | Chrome | Firefox | Safari and iOS |
| ---------- | ----------- | ------ | ------- | -------------- |
| ES2021     | 96.1%       | 85     | 79      | 16.4           |
| ES2022     | 96.0%       | 94     | 93      | 16.4           |
| ES2023     | 94.8%       | 110    | 115     | 16.4           |
| ES2024     | 92.8%       | 119    | 128     | 17.4           |
| ES2025     | 86.6%       | 136    | 138     | 26             |
| ES2026     | 69.5%       | 147    | 138     | none           |

Every version from ES2018 to ES2023 needs Safari 16.4. That is when Safari added regex lookbehind, the last ES2018 feature it lacked. We chose ES2022 because packages already use its built-ins, and moving up from ES2021 costs only 0.1% of usage. Those built-ins include `Array.prototype.at`, `Object.hasOwn`, and the `cause` option of `Error`. No package uses an ES2023 API. With `lib` set to ES2022, `tsc` rejects newer built-ins in package code, such as `findLast`, `toSorted`, and `Promise.withResolvers`. Raise `target` and `lib` when a package needs one of them.

The version table shows when each browser first shipped a feature. It doesn't show whether the engine implements the feature correctly. [test262.fyi](https://test262.fyi/) runs the [test262](https://github.com/tc39/test262) conformance suite every day against current engine builds. It tests V8, which runs Chrome, Cloudflare Workers, Node, and Deno. It also tests JavaScriptCore, which runs Safari and Bun, and SpiderMonkey, which runs Firefox. For every directory of the suite, such as `built-ins/Array/prototype/at`, it shows each engine's pass rate. Before you use a language feature or built-in for the first time, open its directory there and read the tests that fail in each engine. Then check whether any of them covers a case your package depends on. For the first browser version with the feature, use MDN and caniuse, as the table above does. test262.fyi doesn't cover web APIs such as `CompressionStream` or `crypto.subtle`, so check those in the web API table below.

`tsc` can't reject a web API that is too new, because TypeScript's DOM library declares every web API, however new. These are the newest web APIs that packages use:

| API                                | Packages                                | Usage share | Chrome | Firefox | Safari |
| ---------------------------------- | --------------------------------------- | ----------- | ------ | ------- | ------ |
| `crypto.randomUUID`                | webhooks                                | 96.4%       | 92     | 95      | 15.4   |
| `AbortSignal.timeout`              | none (the examples pass it as `signal`) | 96.1%       | 103    | 100     | 16     |
| `CompressionStream('deflate-raw')` | compress                                | 96.0%       | 103    | 113     | 16.4   |
| `Response.json`                    | rpc                                     | 95.3%       | 105    | 115     | 17     |
| `AbortSignal.any`                  | dns, queue, rpc, sse                    | 93.3%       | 116    | 124     | 17.4   |
| WebCrypto X25519                   | web-crypto                              | 90.5%       | 133    | 130     | 17     |
| WebCrypto Ed25519                  | arc, dkim, web-crypto                   | 89.8%       | 137    | 129     | 17     |

Browsers define `crypto.randomUUID` only in a secure context, which means HTTPS or `localhost`. On a plain HTTP page, you need to pass an `id` to `Webhooks.sign`. Chrome 103 to 123 abort an `AbortSignal.timeout` signal with an `AbortError` instead of a `TimeoutError`. MDN therefore lists full support only from Chrome 124, which lowers the usage share to 92.2%. Cloudflare Workers, Node from version 22, Bun, and Deno have every API in both tables.

You can use an API newer than this baseline in a package if the package checks whether the runtime has it and runs its own code when it doesn't. Don't patch a global to add the API. Several packages already work this way:

- base64 and bytes use `Uint8Array.prototype.toBase64` and `toHex`.
- streams uses `ReadableStream.from`.
- timers uses `scheduler.wait`.
- queue, rpc, smtp, timers, and websockets set `[Symbol.asyncDispose]` or `[Symbol.dispose]` only where the symbol exists.

Those symbols exist in Chrome 134, Firefox 141, and Node 24, but not in Safari 26. No package calls Temporal. If an option takes an instant, the package reads its `epochMilliseconds`. The option then accepts a `Temporal.Instant` in runtimes that have one, and a `Date` in Safari, which has no Temporal. Package code doesn't use `for await` over a `ReadableStream`, because the browsers that support it account for only 75.5% of global usage.

## Building

[zile](https://github.com/wevm/zile) builds each package with `tsc` into `dist/`, without bundling. Each source file becomes one ESM file and one declaration file. The `exports` in each `package.json` list the source file and the built files of every entry point:

```json
"exports": {
  ".": {
    "src": "./src/exports/index.ts",
    "types": "./dist/exports/index.d.ts",
    "default": "./dist/exports/index.js"
  }
}
```

zile reads `exports` and builds the `src` files into the `types` and `default` paths. We publish only the fields after the `"[!start-pkg]"` key, which keeps scripts and dev dependencies in the repo. Inside the workspace, `customConditions: ["src"]` points TypeScript at source. Tests and type checks therefore don't need a build first.

If zile causes problems, you can remove it in two steps. Commit the `package.json` that `zile publish:prepare` writes, and change the build script to `tsc`.

## API reports

Each package has an API report that lists what its public entry points export. The report is `packages/<name>/api.md`. It lists each declaration as `tsc` would emit it into `dist/`, without JSDoc or function bodies. If a pull request changes the public API, it changes an `api.md`. You can then review the new signatures in the diff without reading the implementation.

`scripts/api-report.ts` writes the reports. It reads the entry points with the TypeScript checker and emits each declaration with `ts.transpileDeclaration`. That function works file by file, which is possible because every package sets `isolatedDeclarations`. The script sorts the declarations by name, so moving an export between modules doesn't change the report. Sometimes an export's signature uses a type that the entry point doesn't export. The report then lists that type too, under a comment, because the signature can't be read without the type's shape. The report leaves out `./internal` entries, because only other Portable packages import them.

`pnpm api` rewrites the reports. `tools/lint/src/apiReport.test.ts` fails when a report doesn't match the source. The pre-push hook runs that test through `pnpm check:api`, and CI runs it with the other Node tests.

## Tests

### Projects

`vite.config.ts` defines the Vitest projects. It assigns each test file in a package's `test/` directory to projects by the file's suffix. Each `test/` directory is its own private workspace package. The libraries that the tests compare against are dev dependencies there, so they never appear in the published `package.json`. Tests import the package by name. `vite.config.ts` and `tsconfig.base.json` add the `src` condition, so the name resolves through the `exports` map to source. `pnpm check:types` type-checks the tests with Node and Vite types through `tsconfig.test.json`.

| Suffix              | Runs in                                       | Purpose                                                       |
| ------------------- | --------------------------------------------- | ------------------------------------------------------------- |
| `*.conformance.ts`  | Node and browsers, and workerd for websockets | Behavior every runtime must share. Most tests go here.        |
| `*.test.ts`         | Node                                          | Tests that need only one runtime.                             |
| `*.browser.test.ts` | Browsers                                      | Browser-only behavior.                                        |
| `*.oracle.test.ts`  | Node                                          | Byte-for-byte comparison with the library a package replaces. |
| `*.bench.ts`        | Node                                          | Benchmarks against that library.                              |

The `browser` project uses Vitest browser mode with Playwright and runs Chromium, Firefox, and WebKit. Browser mode runs every test file on the page's main thread. To also test the packages in a worker, the project runs `tools/worker/src/conformance.browser.test.ts`. It runs every `*.conformance.ts` file again inside a dedicated module worker.

Vitest has no option for running tests in a worker, so `tools/worker/src/worker.ts` does it by hand. It sets up the worker state that Vitest's browser tester sets up on the page. Then it runs each file with Vitest's own runner, `expect`, and `vi`. First, one worker collects the test names of every file, and the page declares one test for each. A failure in the worker is then reported as a failed page test with the worker's error. After that, each file runs in a fresh worker. If an error happens outside a test, such as an unhandled rejection or a failed hook, the file's suite fails. `-t` filters these tests by their page names, which start with the file path, such as `-t "packages/lines/"`.

If a worker sends nothing for 60 s, its file fails. When the test it started has a timeout longer than 30 s, the limit is twice that timeout instead. In WebKit, if a worker stops responding, its file runs once more in a new worker before it fails. WebKit's `ReadableStreamDefaultReader.releaseLock()` can deadlock the thread it runs on, as [papercuts.md](papercuts.md) describes.

The `workers` project runs the conformance tests of websockets in workerd. It uses @cloudflare/vitest-plugin, which starts workerd through Miniflare and runs each test file there with Vitest's runner. The other packages' conformance tests don't run there yet. When we ran all of them in workerd, tests failed in timers, charset, rdap, and other packages. We haven't found the cause in each package yet.

The plugin has vitest as a peer dependency. We follow the vite-plus README and set `overrides` in `pnpm-workspace.yaml`. They alias every `vite` to @voidzero-dev/vite-plus-core and pin every `vitest` to the version that vite-plus bundles. pnpm then installs one copy of vitest for both vite-plus and the plugin. When there were two copies, the test files and the runner in workerd each had their own Vitest, and every file failed before its first test.

`pnpm test:workers` first runs `tools/workers/src/run.ts`, and then the `workers` project. The script bundles every entry point of every package into one Worker, except `@portable/streams/node`. Then it runs the Worker in workerd through Miniflare. Loading the bundle fails if a module creates an `AbortController`, sets a timer, or generates random values at the top level, because workerd refuses those outside a handler. The Worker's `fetch` handler then runs the checks in `tools/workers/src/checks.ts`. Each check calls one package with input that makes it use its platform APIs, such as `CompressionStream`, `crypto.subtle`, `MessageChannel`, and `WebSocketPair`. Miniflare runs workerd without the limits of a deployed Worker, such as the 100,000-iteration cap on PBKDF2.

Test helpers build and read streams by hand. They don't use `ReadableStream.from` or `for await` over a stream, because Chromium has no `ReadableStream.from` and Safari before 27 has neither. The first browser run of @portable/lines failed in Chromium 141 because `ReadableStream.from` was missing.

### Parity with the replaced library

When a package replaces a library, it solves the same problem, but its API and implementation don't have to match. We design it fresh and use the upstream test suite as the list of cases that callers care about. `test/PARITY.md` maps each upstream test to our test for the same case. Otherwise it gives the reason the test doesn't apply, such as a test of Node stream internals. If an upstream test has no row in `PARITY.md`, it counts as missing. The package also avoids the known bugs and traps we find in the upstream issue tracker. `PARITY.md` lists each one with the test that shows we handle it. Where two libraries solve the same problem, such as split2 and byline, the package's tests cover both suites.

The oracle tests then feed the same input, split into random chunks, to our package and to the original, and compare the results. Any difference is either a bug or a deliberate change that `PARITY.md` explains.

### Fuzzing

Every package has fuzz tests that feed it random input. They are [fast-check](https://fast-check.dev) properties in `test/<name>.fuzz.conformance.ts`, so they run in Node and browsers with the other conformance tests. Parsers and decoders get random input and mutated copies of real fixtures. They must return, or throw only their documented errors. Encoders must round-trip through their decoder. Streams must give the same output however the input is chunked.

If a package keeps state, as queue and rate-limit do, it also has model-based tests. In those tests, `fc.commands` runs random sequences of calls on the package and on a small model of it. It compares the two after each call. Some packages also have a `test/<name>.fuzz.oracle.test.ts`, which runs only in Node. It compares our results with the replaced library's on random and mutated input that both accept.

Every property runs through `fuzz()` from @portable/fuzz, a private workspace package in `tools/fuzz`. `fuzz()` reads the run count from `FUZZ_RUNS`, which `vite.config.ts` passes to `import.meta.env` through `envPrefix`. The default of 100 runs keeps `pnpm test` fast. `pnpm fuzz` loads `.env.fuzz` with `--mode fuzz`, which sets 10,000 runs, and runs both kinds of fuzz file.

`fuzz()` fails a run if it takes longer than the property's `timeout`. The default `timeout`, exported by @portable/fuzz, is 2 seconds. fast-check stops waiting for an async run at the limit. A sync run can't be interrupted, so it fails only after it returns. An infinite loop in sync code therefore still hangs the test. When a property fails, fast-check prints its seed and path. To replay the failure, set `FUZZ_SEED` and `FUZZ_PATH` and run that test with `-t`.

### Benchmarks

Every package has a benchmark that compares it with the library it replaces, and with the platform API where one exists. Vitest 5's `bench.compare` runs the candidates in one test. The test fails if the original library is more than 25% faster:

```ts
const result = await bench.compare(bench('@portable/lines', ...), bench('split2', ...));
expect(result.get('split2')).not.toBeFasterThan(result.get('@portable/lines'), { delta: 0.25 });
```

Run them with `pnpm bench`, which builds every package first and sets `BENCH_DIST=1`. With that variable set, `vite.config.ts` drops the `src` condition and lets Node load each package's `dist/` directly. Vitest wraps every call between source modules in a getter, and that slowed benchmarks of source by up to 2×. The git hooks don't run benchmarks, because timing on a laptop varies too much to block a push.

`scripts/bench.ts` runs one package's benchmarks at a time, so packages don't compete for the CPU. It waits while the load average is above 4, which you can change with `BENCH_MAX_LOAD`. It saves each package's Vitest JSON report in `.bench/`.

`pnpm readme` then measures bundle sizes and writes two tables into each package README, one for benchmarks and one for stats. `scripts/readme-render.ts` renders them between `<!-- bench:start -->` and `<!-- bench:end -->`. `scripts/readme-tables.ts` lists the columns and maps each row to a benchmark test. The columns are our package, the replaced libraries, and a platform API. If a package has no entry there, `pnpm readme` writes no tables for it, so add one for each new package. We edit the root README's package list, grouped by category, by hand. `site/scripts/gen.mjs` reads it to build the docs site's home page and sidebar.

## Git hooks

Git hooks run the checks before each commit and push. `pnpm install` installs the hooks through `vp config`. Their scripts are in `.vite-hooks/`, and each one runs the following:

| Hook       | Runs                                                                                                                                                        |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| pre-commit | `vp staged`, which runs `vp check --fix` on staged files                                                                                                    |
| pre-push   | `vp check`, `pnpm check:prose`, `pnpm check:api`, and `pnpm check:types`, then the Node tests affected by changes since `origin/main` (`pnpm test:changed`) |

Browser tests are slower, so the hooks don't run them. Run them on demand with `pnpm test:browser`. CI runs them before every release. `git push --no-verify` skips the hooks.

## CI

CI runs the checks and every test project on each push to `main`. The workflow is `.github/workflows/verify.yml`. `changesets.yml` calls it on every push to `main`, and you can also start it by hand through `workflow_dispatch`. It runs nine jobs in parallel:

- one for `vp check` and `pnpm check:types`
- two for the Node tests, on Node 24 and Node 26
- three for the browser tests, in Chromium, Firefox, and WebKit
- two for the conformance tests with Vitest on Bun and on Deno, through `pnpm test:bun` and `pnpm test:deno`
- one for `pnpm test:workers`, which runs the workerd checks and then the `workers` project

The Bun and Deno jobs fail the run like the others, because every conformance test passes there. compress and png work around the `DecompressionStream` bugs that docs/papercuts.md lists for those runtimes. The rpc tests keep one `BroadcastChannel` open to work around a Deno bug that the same file lists.

If you start a run by hand with the `fuzz` input, it also runs `pnpm fuzz` in a tenth job. Unlike the other jobs, that job doesn't fail the run. Each fuzz run uses a new seed, so it can find a bug that no change in the pushed commit caused. Each job has a time limit, so a stalled test run fails within 15 minutes instead of running for hours. The fuzz job's limit is 30 minutes. A page that stops running JavaScript can't fail its own tests. A watchdog in `vite.config.ts` therefore stops the run when the browser tests report nothing for 4 minutes, and lists the test files that were running.

`verify.yml` doesn't run on pull requests on its own. If a change depends on runtime behavior that the local tests can't cover, start it with the "Run CI" button in the pull request sidebar. The button runs it on the pull request's head branch. `verify.yml` is a reusable workflow, as in the wevm repos, so `changesets.yml` versions and publishes only after the checks pass.

Two more workflows build the docs site with `pnpm --filter @portable/site build`. `site.yml` publishes it to GitHub Pages on every push to `main`. `site-preview.yml` publishes a preview to here.now when a pull request has the `preview` label. It updates the preview on each later push to that pull request. The "Publish site preview" button in the pull request sidebar runs the same workflow without the label. Each click publishes or updates the preview once, and later pushes don't update it. [GitHub PR Buttons](https://github.com/frolic/github-pr-buttons) is a Chrome extension that adds both buttons from the list in `.github/pr-buttons.yml`.

Some tests compare the base64 and hex fallbacks with the native API. They run only where the runtime has `Uint8Array.toBase64` and `fromHex`. Node 26 has them and Node 24 doesn't, so CI tests both versions. CI doesn't test Node 22, because `engines` requires Node 24. Node 22's `DecompressionStream` also ignores bytes after the end of a compressed stream, which makes `Compress.decode` accept trailing data.

## Releases

[Changesets](https://github.com/changesets/changesets) versions each package on its own, starting at `0.0.0`, and writes changelogs with @changesets/changelog-github.

A new package gets its first release from `.changeset/<package>-initial.md`, which becomes its first changelog entry. The file starts with "Initial release." and says what the package does. It also lists the package's main exports and the libraries it replaces. Until that release, if you change the package, edit its `-initial.md` instead of adding a changeset. If a package has no `CHANGELOG.md` yet, `tools/lint/src/packages.test.ts` requires its `-initial.md`.

1. `pnpm changeset` records which packages changed and how. Commit the changeset with the change.
2. On each push to `main`, `.github/workflows/changesets.yml` runs `verify.yml`. If changesets are pending, its changesets job runs `pnpm changeset:version`. The job then opens or updates a "Version packages" pull request with the version bumps and changelogs.
3. Merge that pull request to cut a release. The merge leaves no changesets, so the release job runs `pnpm changeset:publish`. That script builds the packages and runs `zile publish:prepare` to write each published `package.json`. Then it runs `changeset publish`, which publishes every package whose version isn't on npm yet. The job then tags each published version and creates a GitHub release for it.

The workflow's token can open a pull request only if "Allow GitHub Actions to create and approve pull requests" is on in Settings → Actions → General. A pull request opened with that token starts no workflows. That doesn't matter here, because CI runs only on `main`.

The release job publishes through npm trusted publishing, which uses OIDC. The repository therefore holds no npm token, and every version gets a provenance attestation. The setup follows [arktypeio/arktype#1709](https://github.com/arktypeio/arktype/pull/1709). It also copies the split between a versioning job and a publishing job in wevm/wagmi.

The release job runs in the `npm` environment, which deploys only from `main`. Each package's trusted publisher on npm requires that environment. Without it, npm's trusted publisher would check only the repository and the workflow filename. Anyone with push access could then edit `changesets.yml` on a branch to run on that push, and the run could publish.

Only the release job gets `id-token: write`. The tests run in `verify.yml` with a read-only token. The changesets job can push to the repository and open pull requests, but it gets no OIDC token. The release job installs with `--ignore-scripts` and without the dependency cache. That way no install script and no code from a poisoned cache entry runs while the job holds the OIDC token.

changesets/action commits, tags, and creates releases through the GitHub API, so every checkout sets `persist-credentials: false`. Every workflow sets its permissions per job. In `site.yml`, the build job gets a read-only token. Only the deploy job can write to Pages, and it runs no code from the repository.

Every action is pinned to a commit SHA, with its release tag in a comment. `packageManager` pins pnpm to an exact version. The `minimumReleaseAge` and `trustPolicy` settings from [Toolchain](#toolchain) apply to both jobs' installs as well.

npm can add a trusted publisher only to a package that already exists. Before a package's first release, run `npm login` and `pnpm reserve <name>`. The script publishes a 0.0.0 placeholder of the package. Then it adds the trusted publisher for `changesets.yml` and the `npm` environment. Without a name, it reserves every package that isn't on npm yet. The release job runs only when the `NPM_TRUSTED_PUBLISHING` repository variable is `true`, so set it after the first `pnpm reserve`. `pnpm changeset:publish` still publishes from your own machine, without provenance.

We don't publish to JSR, because Cloudflare Workers, Bun, and Deno all install from npm. Because of `isolatedDeclarations`, adding JSR later needs no code changes.

## Crypto

Packages that hash or sign use the platform's WebCrypto, `crypto.subtle`, by default. They take the crypto function as an option, so you can replace it. @portable/web-crypto defines the three option types once. Both @noble/hashes and WebCrypto fit them, because each type allows a sync or an async result:

```ts
type Digest = (hash: Hash, data: Uint8Array<ArrayBuffer>) => Uint8Array | Promise<Uint8Array>;
type Hmac = (
  hash: Hash,
  key: Uint8Array<ArrayBuffer>,
  data: Uint8Array<ArrayBuffer>,
) => Uint8Array | Promise<Uint8Array>;
type Hasher = { update(data: Uint8Array): unknown; digest(): Uint8Array | Promise<Uint8Array> };
```

Each package takes only the types it needs, under an option with the type's name:

- @portable/oauth1 takes `hmac` and `digest`.
- @portable/webhooks takes `hmac`.
- @portable/dkim, @portable/arc, and @portable/mail-auth take `hasher`, a function that takes the hash name and returns a `Hasher`.

They re-export the type, so you don't need to install @portable/web-crypto. None of them imports a crypto library or lists one as a dependency. None has a `/core` entry either. The WebCrypto default imports no library, and if you want another implementation, you pass it in the option.

WebCrypto is the default because every supported runtime has it and it adds nothing to a bundle. noble's HMAC-SHA256 is about 3.0 kB gzipped in a browser bundle. The cost is speed on Node. There, WebCrypto's HMAC-SHA256 of 1 KB is about 4.6× slower than noble's, as the @portable/web-crypto benchmark table shows. We expect Node's WebCrypto to get faster. Until then, the READMEs show how to pass noble instead. That helps if you sign or verify many messages on Node, or if you need a sync result.

A package needs noble only for work that WebCrypto can't do, such as an incremental or streaming hash. `crypto.subtle.digest` takes the whole input at once. One example is a DKIM body hash over a stream. Such a package takes noble as an optional peer dependency, or requires you to pass the function.

Other libraries made this choice in different ways. @octokit/webhooks-methods ships a `node:crypto` build and a WebCrypto build. Its `exports` gives browsers the WebCrypto build. Stripe's stripe package has a separate build for each of the `worker`, `workerd`, `browser`, `deno`, and `bun` conditions. jose shipped a Node build and a WebCrypto build behind export conditions. It then dropped the Node build and now uses WebCrypto in every runtime. We considered export conditions too. [decisions.md](decisions.md) says why we use WebCrypto everywhere instead.

## Planned

- An `environments/` folder, as in viem
- Every package's conformance tests in the `workers` project
- size-limit budgets per entry point, as ox has
- publint and @arethetypeswrong/cli on each packed package before publishing

The environments are small apps that install the packed packages. They run them in Cloudflare Workers, Node, Bun, Deno, a Vite build, and `tsc` under each `module` setting. They catch packaging mistakes that source-level tests miss, such as a wrong `exports` map. Once every package's conformance tests run in the `workers` project, we can remove `tools/workers/src/checks.ts`.
