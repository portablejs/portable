# @portable/log

Logs by namespace and level. You turn namespaces on with debug's `DEBUG` patterns, from an environment variable or `localStorage`. If you change `localStorage.debug`, a running page picks up the change without a reload. Runs in browsers, Cloudflare Workers, Node 24+, Bun, and Deno.

Replaces [debug](https://www.npmjs.com/package/debug).

```sh
npm install @portable/log
```

```ts
import * as Log from '@portable/log';

const log = Log.create('app:db');

log.debug('connected to %s', url);
log.info('migrated %d tables', count);
log.warn('slow query', { ms: 812 });
log.error(error);

const query = log.extend('query');
const scoped = log.with({ requestId });
```

Turn namespaces on in the browser console with `localStorage.debug = 'app:*'`, in Node with `DEBUG=app:* node server.js`, or in code with `Log.enable('app:*')`.

## API

### Loggers

`Log.create`, `extend`, `with`, and `withContext` don't change any global setting. You can call them anywhere, such as once per request.

#### `Log.create(namespace)`

Returns a logger. `debug` and `info` calls print only when a pattern enables the namespace. `warn` and `error` calls print unless a pattern turns the namespace off.

| Member                                                               | Description                                                                                                                                                                                                                |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `debug(...args)`, `info(...args)`, `warn(...args)`, `error(...args)` | Logs at that level. The arguments are the same as `console.log`'s, and a string first argument can hold `%s`, `%d`, `%o`, and the other format specifiers. The methods don't use `this`, so `const { debug } = log` works. |
| `extend(suffix)`                                                     | Returns a logger for `namespace:suffix` with the same properties.                                                                                                                                                          |
| `with(properties)`                                                   | Returns a logger with the same namespace whose records also include `properties`. See [Properties](#properties).                                                                                                           |
| `isEnabled(level)`                                                   | Whether a call at `level` would log with the current patterns. Use it to skip expensive work: `if (log.isEnabled('debug')) { log.debug(dump(state)); }`.                                                                   |
| `namespace`                                                          | The namespace string.                                                                                                                                                                                                      |

#### Properties

`log.with(properties)` returns a new logger that adds `properties` to every record it logs. `log` itself doesn't change. Loggers made from the new one with `extend` or `with` keep the properties. Calling `with` again adds to them and replaces a key that is already set.

The console output prints the properties as one object after the arguments:

```ts
const log = Log.create('app:db').with({ requestId: 'r1' });

log.info('connected to %s', 'db1');
// app:db connected to db1 { requestId: 'r1' }

log.extend('query').with({ userId: 7 }).warn('slow query', { ms: 812 });
// app:db:query slow query { ms: 812 } { requestId: 'r1', userId: 7 }
```

Subscribers receive them as `record.properties`. Records also include the properties from the current `Log.withContext` call. Where both set a key, the record uses the value from `with`.

#### `Log.withContext(properties, fn)`

Runs `fn` and adds `properties` to every record logged during the call, including records from loggers created elsewhere. It needs a `context` storage passed to `configure`, because only the platform can follow a call through `await`. Without one it just calls `fn`.

```ts
import { AsyncLocalStorage } from 'node:async_hooks';

Log.configure({ context: new AsyncLocalStorage() });

export default {
  fetch: (request: Request) =>
    Log.withContext({ requestId: crypto.randomUUID() }, () => handle(request)),
};
```

`withContext` doesn't change global state. The storage keeps the properties of each `withContext` call separate as the call runs through `await`. Two requests handled at the same time therefore each log their own `requestId`. Only the storage passed to `configure` is global, so pass it once at startup.

`AsyncLocalStorage` exists in Cloudflare Workers with `nodejs_compat`, Node, Bun, and Deno. If your request handler passes its logger down to the code it calls, `log.with({ requestId })` does the same without a storage.

### Global settings

These functions change settings that every logger reads: the patterns, the console output, the context storage, and the subscribers. The settings are stored on `globalThis`, so a change applies at once to every logger. That includes loggers created before the call and loggers from another installed copy of this package. Call these functions at startup, in a test, or from the browser console, not once per request.

#### Patterns

Patterns use debug's syntax. Separate names with commas or spaces. `*` matches any text, and `-name` turns a namespace off at every level, including warnings and errors. Add `=level` to set a minimum level for the namespaces a pattern matches:

```
app:*,-app:noisy,lib:*=warn
```

When several patterns match a namespace, it logs at the lowest level any of them allows, unless an exclusion matches. If no pattern matches a namespace, it logs at `warn` and above.

Patterns are read the first time `create`, `enable`, or `disable` is called, from the first of these that is set:

1. `localStorage.debug`, in browsers.
2. `process.env.DEBUG`, in Node, Bun, and Deno (with `--allow-env`).
3. `import.meta.env.DEBUG` or `import.meta.env.VITE_DEBUG`, when a bundler such as Vite defines them.

In a browser, if another tab changes `localStorage.debug`, the change applies at once through the `storage` event. If you change it in the same tab, as when you type `localStorage.debug = 'app:*'` in the console, the change applies within a second. The package ignores an invalid value and keeps the previous patterns until you fix it.

#### `Log.enable(patterns, options?)`

Replaces the patterns. Throws a `RangeError` when a pattern has an unknown level, and keeps the previous patterns.

| Option    | Default | Description                                                                     |
| --------- | ------- | ------------------------------------------------------------------------------- |
| `persist` | `false` | Also writes the patterns to `localStorage.debug`, so they apply after a reload. |

#### `Log.configure(options)`

Sets how enabled calls are written. It changes only the options you pass.

| Option    | Default | Description                                                                            |
| --------- | ------- | -------------------------------------------------------------------------------------- |
| `console` | `true`  | Writes enabled calls to `console`. Set to `false` to log only through `subscribe`.     |
| `time`    | `false` | Prefixes console output with an ISO 8601 timestamp, which Node's console doesn't show. |
| `context` |         | Storage for `withContext`, such as `new AsyncLocalStorage()` from `node:async_hooks`.  |

#### `Log.disable()`

Turns off every namespace at every level and returns the patterns that were in effect. `Log.enable(Log.disable())` restores them.

#### `Log.subscribe(subscriber, options?)`

Calls `subscriber(record)` with every enabled call, after the console output. Use it to send logs somewhere else, or to replace the console output with `Log.configure({ console: false })`. Pass `signal` to remove the subscriber.

```ts
Log.configure({ console: false });
Log.subscribe((record) => {
  if (record.level === 'error') {
    report(record);
  }
  Log.console({ ...record, properties: redact(record.properties) });
});
```

### Output

These functions turn a record into text or console output without changing any setting. You can call them from a subscriber.

#### `Log.format(record)`

Returns a record's arguments as one line of text. It replaces format specifiers as Node's `util.format` does, except that it writes objects with `JSON.stringify` instead of `util.inspect`. It writes errors as their stack. The text leaves out the namespace, level, time, and properties, so add the ones you need in your subscriber.

#### `Log.console(record)`

Writes a record as the default output does. It writes the namespace in a color picked from its name, then the arguments, then the properties. `debug` records go to `console.log`, because Chrome hides `console.debug` unless its Verbose level is on. The other levels go to `console.info`, `console.warn`, and `console.error`. In Node, `debug` and `info` then go to stdout, and `warn` and `error` go to stderr.

## Types

| Type                 | Description                                                                                                                   |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `Log.Logger`         | What `create` returns.                                                                                                        |
| `Log.Level`          | `'debug' \| 'info' \| 'warn' \| 'error'`.                                                                                     |
| `Log.Record`         | `{ time, level, namespace, args, properties }`, one enabled call. `time` is a `Date`, and `args` are the arguments as passed. |
| `Log.Properties`     | An object of properties from `with` and `withContext`.                                                                        |
| `Log.ContextStorage` | `{ run, getStore }`, the part of `AsyncLocalStorage` that `withContext` uses.                                                 |

## Why use this over debug

debug reads `localStorage.debug` once, when the module loads, so you have to reload the page after you change it. This package picks up the change without a reload.

debug has one level per namespace, so warnings and errors need a second logger or a `console.warn` beside it. Here `warn` and `error` print by default, and `app:*=info` hides the debug calls of a busy namespace.

debug writes with `console.debug`, which Chrome hides unless the Verbose level is on. This package writes debug output with `console.log`, so Chrome shows it.

debug's Node build imports `tty`, `util`, and `supports-color`. A Cloudflare Worker gets that Node code, and so does a bundler that ignores the `browser` field. This package has one build for every runtime.

debug prints `+Nms`, the time since a namespace's previous call. That doesn't help when several namespaces or processes log at once. With `time: true`, this package prints an ISO 8601 timestamp instead.

The bundle is 1.3 kB gzipped, against debug's 2.7 kB. In Node, an enabled debug call written as text runs 7 to 10 times as fast as debug's. A disabled call is as fast as loglevel's and faster than debug's.

To send logs elsewhere with debug, you replace its `log` function. Here `subscribe` receives each call as a record with its level, namespace, arguments, and properties. A subscriber can send errors to a reporting service while the console output stays on.

When switching from debug, note these differences:

- A logger is an object, not a function. `createDebug('app')('x %s', y)` becomes `Log.create('app').debug('x %s', y)`.
- `warn` and `error` calls print when no patterns are set. `disable()` silences them too.
- `extend` always joins with `:`. For debug's `extend('db', '-')`, call `Log.create('app-db')`.
- debug's `enabled` property becomes `log.isEnabled('debug')`.
- `createDebug.enabled('app')` becomes `Log.create('app').isEnabled('debug')`.
- Setting `debug.log` becomes `Log.configure({ console: false })` with a subscriber that writes `Log.format(record)`.
- There are no custom formatters such as `createDebug.formatters.h`. Format the value before passing it, or format records in a subscriber.
- The package doesn't read `DEBUG_HIDE_DATE`, `DEBUG_COLORS`, `DEBUG_DEPTH`, or the other `DEBUG_*` variables. Node's console picks colors and depth itself. `time: true` adds timestamps.
- In Node, debug writes everything to stderr. Here `warn` and `error` go to stderr, and `debug` and `info` to stdout. To send everything to stderr, call `Log.configure({ console: false })` and subscribe with `(record) => console.error(Log.format(record))`.

<!-- bench:start -->
<table>
<thead><tr><th align="left">Library</th><th align="right">Ops/s</th><th align="left">Relative</th><th></th></tr></thead>
<tbody>
<tr><th colspan="4" align="left">A debug call while debug output is off</th></tr>
<tr><td>@portable/log</td><td align="right">23,000,000</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>loglevel</td><td align="right">22,600,000</td><td>same</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="157" height="12" alt="" /></td></tr>
<tr><td>debug</td><td align="right">19,800,000</td><td>1.2× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="138" height="12" alt="" /></td></tr>
<tr><td>consola</td><td align="right">18,900,000</td><td>1.2× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="131" height="12" alt="" /></td></tr>
<tr><td>pino</td><td align="right">17,700,000</td><td>1.3× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="123" height="12" alt="" /></td></tr>
<tr><td>@logtape/logtape</td><td align="right">10,300,000</td><td>2.2× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="72" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">A debug call with a format string, written as text</th></tr>
<tr><td>@portable/log</td><td align="right">3,040,000</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>loglevel</td><td align="right">1,970,000</td><td>1.5× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="104" height="12" alt="" /></td></tr>
<tr><td>consola</td><td align="right">671,000</td><td>4.5× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="35" height="12" alt="" /></td></tr>
<tr><td>pino</td><td align="right">658,000</td><td>4.6× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="35" height="12" alt="" /></td></tr>
<tr><td>debug</td><td align="right">408,000</td><td>7.5× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="21" height="12" alt="" /></td></tr>
<tr><td>@logtape/logtape</td><td align="right">194,000</td><td>16× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="10" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">A debug call with an object, written as text</th></tr>
<tr><td>@portable/log</td><td align="right">2,370,000</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>consola</td><td align="right">691,000</td><td>3.4× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="47" height="12" alt="" /></td></tr>
<tr><td>loglevel</td><td align="right">668,000</td><td>3.5× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="45" height="12" alt="" /></td></tr>
<tr><td>pino</td><td align="right">629,000</td><td>3.8× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="42" height="12" alt="" /></td></tr>
<tr><td>@logtape/logtape</td><td align="right">257,000</td><td>9.2× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="17" height="12" alt="" /></td></tr>
<tr><td>debug</td><td align="right">249,000</td><td>9.5× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="17" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Create a logger and extend it</th></tr>
<tr><td>@portable/log</td><td align="right">3,970,000</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>debug</td><td align="right">242,000</td><td>16× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="10" height="12" alt="" /></td></tr>
</tbody>
</table>

Operations per second from `pnpm bench`, higher is better, in Node 24.22.0, on Intel(R) Xeon(R) Processor @ 2.80GHz (4 cores). Each benchmark lists only the libraries that can do the same work, fastest first. The relative speed compares each library with @portable/log, and the bars are scaled to the fastest library.

| Library          | Version | Minified and gzipped | Runtime dependencies | Node built-ins | TypeScript types |
| ---------------- | ------- | -------------------: | -------------------: | -------------- | ---------------- |
| @portable/log    | –       |               1.3 kB |                    0 | none           | included         |
| debug            | 4.4.3   |               2.7 kB |                    1 | none           | @types/debug     |
| loglevel         | 1.9.2   |               1.6 kB |                    0 | none           | included         |
| consola          | 3.4.2   |               2.4 kB |                    0 | none           | included         |
| @logtape/logtape | 2.4.2   |                13 kB |                    0 | none           | included         |
| pino             | 10.4.0  |               5.2 kB |                   12 | none           | included         |

Sizes cover the imports in the usage example, or the equivalent imports of each library, bundled for the browser by `scripts/bundle-size.ts`. Runtime dependencies count every package installed with the published package. A library that uses Node built-ins needs polyfills in a browser and the `nodejs_compat` flag in Cloudflare Workers.
<!-- bench:end -->
