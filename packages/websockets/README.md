# @portable/websockets

A WebSocket that reconnects when the connection drops. You read and write through web streams that stay the same across reconnects. Runs in browsers, Cloudflare Workers, Node 24+, Bun, and Deno.

Replaces [reconnecting-websocket](https://www.npmjs.com/package/reconnecting-websocket), [partysocket](https://www.npmjs.com/package/partysocket), and [websocket-ts](https://www.npmjs.com/package/websocket-ts).

```sh
npm install @portable/websockets
```

```ts
import * as Streams from '@portable/streams';
import * as WebSockets from '@portable/websockets';

const { readable, writable } = WebSockets.connect('wss://example.com/feed', {
  async open({ send, messages }) {
    send(JSON.stringify({ token }));
    const reader = messages.getReader();
    const { value } = await reader.read();
    if (value !== 'ok') {
      throw new Error('Not authorized');
    }
  },
});

const writer = writable.getWriter();
await writer.write(JSON.stringify({ subscribe: 'prices' }));

for await (const message of Streams.toAsyncIterable(readable)) {
  console.log(message);
}
```

`Streams.toAsyncIterable` from [@portable/streams](https://portablejs.com/packages/streams) works in every runtime. Where streams are async iterable, `for await (const message of readable)` also works.

On a server, `fromSocket` wraps an accepted socket in the same two streams:

```ts
// Cloudflare Workers
const [client, server] = Object.values(new WebSocketPair());
server.accept();
const { readable, writable } = WebSockets.fromSocket(server);
readable.pipeTo(writable); // echo
return new Response(null, { status: 101, webSocket: client });
```

Deno's `Deno.upgradeWebSocket(request).socket` works too. Bun's `ServerWebSocket` doesn't, because it has handler callbacks instead of `addEventListener`.

## `connect(url, options)`

Returns `{ readable, writable }`. Text messages are strings and binary messages are `Uint8Array`, in both directions. `url` is a string, a `URL`, or a function that returns one or a promise of one. `connect` calls the function before every attempt, e.g. to fetch a fresh token.

The first attempt starts at once. When a connection drops or an attempt fails, `connect` waits `delay` and tries again. On each connection:

1. The socket opens.
2. `open` runs, if you passed it. Messages that arrive meanwhile go to its `messages` stream. Unread ones go to `readable` afterwards.
3. Writes queued while disconnected are sent in order.
4. Writes go straight to the socket until the connection drops.

<<<<<<< HEAD
| Option | Default | Description |
| --- | --- | --- |
| `protocols` | | Subprotocols, as for `new WebSocket(url, protocols)`. |
| `signal` | | Closes the socket with code 1000 and fails both streams with `signal.reason`. |
| `open` | | `({ send, messages, signal }) => void \| Promise<void>`. Runs on every connection before queued writes are sent, e.g. to authenticate. `send` writes ahead of the queue. `signal` aborts when this connection closes or `timeout` expires. If `open` throws, `connect` closes the socket and retries after `delay`. |
| `delay` | `{ initial: 1000, max: 30000 }` | Wait before each retry: milliseconds, `{ initial, max, factor = 2, jitter = true }` for exponential backoff, or `({ attempt, error }) => ms`, where `attempt` counts failures in a row from 1. It is `Timers.Delay` from [@portable/timers](https://portablejs.com/packages/timers). |
| `attempts` | `Infinity` | How many attempts in a row may fail before `connect` gives up, counting the first. The streams then fail with the last error. A connection that finishes `open` resets the count. |
| `timeout` | `10000` | Ms for one attempt to open and finish `open`. |
| `reconnectIf` | see below | `({ code, reason }, { attempt }) => boolean \| Promise<boolean>`. Called when a close event ends the connection, with `attempt` as the failures in a row including this one. Return `false` to make the close final. A rejection fails both streams. Timeouts, missed heartbeats, and errors from `open` don't call it, and always retry until `attempts` runs out. |
| `maxQueued` | `1000` | Writes to hold while disconnected. Further writes wait, so `writer.ready` and `writer.write()` stay pending. |
| `highWaterMark` | `1048576` | Writes wait while the socket's `bufferedAmount` is above this many bytes. |
| `maxBuffered` | `Infinity` | Bytes of binary messages plus UTF-16 code units of text messages to hold while the reader is behind. Past it, both streams fail with `MaxBufferedError` and the socket closes. |
| `heartbeat` | | `{ ping, pong, interval, timeout = interval }`. Sends `ping` every `interval` ms. If no message for which `pong(message)` returns `true` arrives within `timeout` ms, `connect` reconnects. Pongs don't reach `readable`. |
| `WebSocket` | `globalThis.WebSocket` | The class to construct, such as the ws package's in older Node or a fake in tests. |

By default, these close codes are final, because reconnecting won't change the server's answer: 1000 (normal), 1002 (protocol error), 1003 (unsupported data), 1007 (invalid data), 1008 (policy violation), 1009 (message too big), and 1010 (missing extension). Every other code reconnects, including 1001, 1005, 1006, 1011 to 1014, and 4000 to 4999.
=======
| Option          | Default                         | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `protocols`     |                                 | Subprotocols, as for `new WebSocket(url, protocols)`.                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `signal`        |                                 | Closes the socket with code 1000 and fails both streams with `signal.reason`.                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `open`          |                                 | `({ send, messages, signal }) => void \| Promise<void>`. Runs on every connection before queued writes are sent. `send` writes ahead of the queue, and `signal` aborts when this connection closes or `timeout` expires. If `open` throws, the socket closes and `connect` tries again after `delay`.                                                                                                                                                                                                           |
| `delay`         | `{ initial: 1000, max: 30000 }` | Wait before each retry: milliseconds, `{ initial, max, factor = 2, jitter = true }` for exponential backoff, or `({ attempt, error }) => ms`. `attempt` counts failures in a row from 1. It is `Timers.Delay` from [@portable/timers](https://portablejs.com/packages/timers).                                                                                                                                                                                                                                  |
| `attempts`      | `Infinity`                      | How many attempts in a row, counting the first, may fail before `connect` gives up. The streams then fail with the last error, such as a `CloseError` or a `TimeoutError`. A connection that finishes `open` resets the count.                                                                                                                                                                                                                                                                                  |
| `timeout`       | `10000`                         | Milliseconds for one attempt to open and finish `open`.                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `reconnectIf`   | see below                       | `({ code, reason }, { attempt }) => boolean \| Promise<boolean>`. Called when a close event ends the connection. `connect` doesn't call it after a timeout, a missed heartbeat reply, or an `open` that throws, and retries those until `attempts` runs out. `attempt` is the number of failures in a row, including this one. Return `false` to make the close final. A rejection fails both streams with its error. When `attempts` runs out, both streams fail with the last error, whatever its close code. |
| `maxQueued`     | `1000`                          | Writes to hold while disconnected. Further writes wait, so `writer.ready` and `writer.write()` stay pending.                                                                                                                                                                                                                                                                                                                                                                                                    |
| `highWaterMark` | `1048576`                       | Writes wait while the socket's `bufferedAmount` is above this many bytes.                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `maxBuffered`   | `Infinity`                      | Bytes of received binary messages, plus UTF-16 code units of text messages (`string.length`), to hold while the reader is behind. Past it, both streams fail with `MaxBufferedError` and the socket closes.                                                                                                                                                                                                                                                                                                     |
| `heartbeat`     |                                 | `{ ping, pong, interval, timeout = interval }`. Sends `ping` every `interval` ms. When no message for which `pong(message)` returns `true` arrives within `timeout` ms, the connection counts as dead and `connect` reconnects. Pongs don't reach `readable`.                                                                                                                                                                                                                                                   |
| `WebSocket`     | `globalThis.WebSocket`          | The class to construct, such as the ws package's in older Node or a fake in tests.                                                                                                                                                                                                                                                                                                                                                                                                                              |

By default, close codes 1000 (normal), 1002 (protocol error), 1003 (unsupported data), 1007 (invalid data), 1008 (policy violation), 1009 (message too big), and 1010 (missing extension) are final, because reconnecting won't change the server's answer. Every other code reconnects, including 1001 (going away), 1005 (no code), 1006 (dropped), 1011 to 1014 (server errors and restarts), and the 4000 to 4999 range.
>>>>>>> origin/main

### Closing

- `writable.close()` waits for queued writes, closes the socket with 1000, and ends `readable` once the close completes.
- `readable.cancel()`, `writable.abort()`, and `signal` close the socket with 1000 and fail the other stream.
<<<<<<< HEAD
- `[Symbol.asyncDispose]()` does what aborting `signal` does, failing both streams with an `AbortError` `DOMException`. It works with `await using socket = WebSockets.connect(url)`, even while a stream is locked. It exists only where the runtime has `Symbol.asyncDispose`, and TypeScript needs `esnext.disposable` in `lib`. `fromSocket`'s result has it too.
- Without `Symbol.asyncDispose` (e.g. Safari 26), abort `signal` instead. Unlike `writable.close()`, it works while a stream is locked.
- A final close with 1000, 1001, or 1005 ends `readable`. Any other final close fails it with a `CloseError`. `writable` fails with the `CloseError` in both cases.

### Messages can be lost during a drop

WebSockets have no acknowledgements. When a connection drops, messages the server sent after the last one you received are lost, and so are writes the old socket accepted but never delivered. Writes are queued only once the socket is closing or closed, and a browser can take seconds to notice a dead connection.

While disconnected, `writer.write()` resolves once the message is queued. If the streams fail before the next connection opens, queued messages are discarded.

If you can't lose messages, number them. In `open`, resend unconfirmed writes, then ask the server to replay what you missed.

### Backpressure

Writes wait while `bufferedAmount` is above `highWaterMark`. `connect` checks again after 1 ms, then backs off to every 32 ms.
=======
- `[Symbol.asyncDispose]()` closes the socket with 1000, stops reconnecting, and fails both streams with an `AbortError` `DOMException`. Apart from that, it does what aborting `signal` does. With `await using socket = WebSockets.connect(url)`, the connection closes when the scope ends, even while a reader or writer holds a stream's lock. It exists only where the runtime has `Symbol.asyncDispose`, and TypeScript sees it only when your `lib` includes `esnext.disposable`. `fromSocket`'s result has it too.
- In a runtime without `Symbol.asyncDispose` (such as Safari 26), pass a `signal` and abort it to tear the connection down. It does what `[Symbol.asyncDispose]()` does and also works while a reader or writer holds a lock, which `writable.close()` doesn't.
- A final close with 1000, 1001, or 1005 ends `readable`. Any other final close fails it with a `CloseError` that stores `code` and `reason`. `writable` fails with the `CloseError` in both cases.

### Messages can be lost during a drop

A WebSocket has no acknowledgements. When a connection drops, messages the server sent after the last one you received are gone, and so are writes the old socket accepted (`send()` returned) but never delivered. A write made while the socket is closing or closed is queued for the next connection, but the browser can take seconds to notice a dead connection. While disconnected, `writer.write()` resolves once the message is queued. If the streams fail before the next connection opens, queued messages are discarded. If you can't lose messages, number them. In `open`, resend the writes the server hasn't confirmed, and ask the server to replay what you missed, for example with a resubscribe or a "since sequence N" request.

### Backpressure

Writes wait while `bufferedAmount` is above `highWaterMark`. `connect` checks it again after 1 ms, then backs off to every 32 ms. A Cloudflare Workers `WebSocket` has no `bufferedAmount`, so on that socket each write is sent at once.
>>>>>>> origin/main

Browsers can't pause reading from a WebSocket, so `readable` queues every message. Set `maxBuffered` to fail with `MaxBufferedError` instead of running out of memory when the reader falls behind.

## `connections(url, options)`

Returns a `ReadableStream` with one `{ readable, writable }` pair for each connection. It takes the same options as `connect` except `maxQueued`, and reconnects the same way. `connect` calls `connections` and joins the pairs into one `{ readable, writable }` that stays the same across reconnects.

Use it when you need to know which messages went out on which connection. `Rpc.connect` from [@portable/rpc](https://portablejs.com/packages/rpc) accepts the stream and rejects only the calls whose requests went out on a dropped connection.

```ts
import * as Streams from '@portable/streams';

const connections = WebSockets.connections('wss://example.com/feed');
for await (const { readable, writable } of Streams.toAsyncIterable(connections)) {
  const writer = writable.getWriter();
  await writer.write(JSON.stringify({ subscribe: 'prices' }));
  writer.releaseLock();
  for await (const message of Streams.toAsyncIterable(readable)) {
    console.log(message);
  }
}
```

- A pair is enqueued once its socket is open and `open` has finished.
- When the socket closes, the pair's `readable` delivers the messages it holds and then ends. If the close code is 1000, 1001, or 1005, or you closed the pair, `readable` closes. Otherwise it fails with a `CloseError`, or with the error that ended the connection. If `maxBuffered` is exceeded, a message can't be decoded, or the stream is cancelled or aborted, the held messages are dropped.
- A write to a pair whose socket isn't open rejects, and nothing is sent. Nothing is queued between connections.
- Closing a pair's `writable` or cancelling its `readable` closes the socket with 1000 and ends the stream of pairs.
- When `reconnectIf` returns false, the stream ends if the close code is 1000, 1001, or 1005, and fails with a `CloseError` for any other code. It fails with the last error when `attempts` runs out, when `reconnectIf` throws, or when an error stops reconnecting, such as `MaxBufferedError`.
- Cancelling the stream closes the socket with 1000. Aborting `signal` does the same and also errors the stream with `signal.reason`.

## `fromSocket(socket, options)`

<<<<<<< HEAD
Returns `{ readable, writable }` for a socket you already have. It never reconnects. It sets `binaryType` to `'arraybuffer'`, and writes wait until a connecting socket opens. Options: `signal`, `highWaterMark`, and `maxBuffered`, as above.

`readable` ends when the socket closes with 1000, 1001, or 1005, and fails with a `CloseError` for other codes. `writable.close()` closes the socket with 1000 without waiting for the close handshake. `readable.cancel()`, `writable.abort()`, `signal`, and `[Symbol.asyncDispose]()` close it with 1000 and fail both streams.
=======
Returns `{ readable, writable }` for a socket you already have. It never reconnects. It sets `binaryType` to `'arraybuffer'`, and writes wait until a connecting socket opens. Options: `signal`, `highWaterMark`, `maxBuffered`, and `heartbeat`, as above. With `heartbeat`, pings start when the socket opens, and a missed reply closes the socket with 1000 and fails both streams with a `TimeoutError` `DOMException`, because `fromSocket` can't reconnect. `readable` ends when the socket closes with 1000, 1001, or 1005 and fails with a `CloseError` for other codes. `writable.close()` closes the socket with 1000 without waiting for the close handshake. `readable.cancel()`, `writable.abort()`, `signal`, and `[Symbol.asyncDispose]()` close it with 1000 and fail both streams.
>>>>>>> origin/main

## Errors

`connect` throws these when you call it:

<<<<<<< HEAD
| Error | When |
| --- | --- |
| `TypeError` | No `WebSocket` class was found. |
| `RangeError` | An option is out of range. |
=======
| Error        | When                            |
| ------------ | ------------------------------- |
| `TypeError`  | No `WebSocket` class was found. |
| `RangeError` | An option is out of range.      |

These fail the streams:

| Error                               | When                                                                                                                                                                    |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `WebSockets.CloseError`             | The connection closed permanently. `code` and `reason` store the close event's values.                                                                                  |
| `WebSockets.MaxBufferedError`       | Received messages exceeded `maxBuffered`, stored in `maxBuffered`.                                                                                                      |
| `TimeoutError` (`DOMException`)     | `attempts` is used up, and the last attempt timed out while opening or while waiting for a heartbeat reply. From `fromSocket`, a heartbeat reply didn't arrive in time. |
| The `WebSocket` constructor's error | `url` is a string or `URL` that the constructor rejects, such as `'ftp://x'`, which throws a `SyntaxError`. It isn't retried.                                           |

`writer.write()` rejects with a `TypeError` for a value that isn't a string or a `Uint8Array`. The `send` passed to `open` throws an `InvalidStateError` `DOMException` once the connection closes.
>>>>>>> origin/main

These fail the streams:

| Error | When |
| --- | --- |
| `WebSockets.CloseError` | The connection closed permanently. Has the close event's `code` and `reason`. |
| `WebSockets.MaxBufferedError` | Received messages exceeded `maxBuffered`, which it stores. |
| `TimeoutError` (`DOMException`) | `attempts` is used up, and the last attempt timed out while opening or waiting for a heartbeat reply. |
| The `WebSocket` constructor's error | The constructor rejected a string or `URL` `url`, e.g. `'ftp://x'` throws a `SyntaxError`. It isn't retried. |

`writer.write()` rejects with a `TypeError` for a value that isn't a string or `Uint8Array`. The `send` passed to `open` throws an `InvalidStateError` `DOMException` once the connection closes.

## Types

<<<<<<< HEAD
| Type | Description |
| --- | --- |
| `WebSockets.Duplex` | The `{ readable, writable }` object that `connect` and `fromSocket` return, with `[Symbol.asyncDispose]` where the runtime has it. |
| `WebSockets.Message` | A received message: text as a `string`, binary data as a `Uint8Array`. |
| `WebSockets.Socket` | The part of the platform `WebSocket` this package uses. Any object with this shape works. |
| `WebSockets.Delay` | The `delay` option, `Timers.Delay` from [@portable/timers](https://portablejs.com/packages/timers). |
| `WebSockets.Backoff` | `{ initial, max, factor?, jitter? }`, exponential backoff for `delay`. |
=======
| Type                 | Description                                                                                                                                                           |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `WebSockets.Duplex`  | `{ readable, writable }`: what `connect` and `fromSocket` return, and each pair that `connections` enqueues. It has `[Symbol.asyncDispose]` where the runtime has it. |
| `WebSockets.Message` | A received message: text as a `string`, binary data as a `Uint8Array`.                                                                                                |
| `WebSockets.Socket`  | The part of the platform `WebSocket` this package uses. Any object with this shape works.                                                                             |
| `WebSockets.Delay`   | The `delay` option, `Timers.Delay` from [@portable/timers](https://portablejs.com/packages/timers).                                                                   |
| `WebSockets.Backoff` | `{ initial, max, factor?, jitter? }`, exponential backoff for `delay`.                                                                                                |
>>>>>>> origin/main

## Why use this over reconnecting-websocket, partysocket, and websocket-ts

All three wrap a WebSocket in an `EventTarget` with `send()`. `connect` returns web streams, so you can pipe a connection through a `TransformStream` such as [@portable/jsonl](https://portablejs.com/packages/jsonl)'s `DecoderStream`.

- Queued writes wait for `open`, so authentication or a resubscribe comes first. reconnecting-websocket and partysocket send their queue before your `open` handler runs.
- The queue is bounded and applies backpressure. reconnecting-websocket and partysocket queue without a limit by default and drop messages past `maxEnqueuedMessages`. websocket-ts drops them.
- Writes wait while `bufferedAmount` is high. None of the three check it.
- `heartbeat` replaces a connection that stopped answering. reconnecting-websocket has no heartbeat ([#98](https://github.com/pladaria/reconnecting-websocket/issues/98)).
- Close codes such as 1008 are final by default, so a rejected client doesn't reconnect in a loop.
- A URL function that throws counts as a failed attempt. websocket-ts stopped reconnecting permanently.
- Closing a ws client that is still connecting doesn't crash Node ([#197](https://github.com/pladaria/reconnecting-websocket/issues/197)).
- On Node 24, `connect` runs within 5% of a bare `WebSocket` and about 10% faster than reconnecting-websocket. `fromSocket` runs within 5% of ws listeners.

<!-- bench:start -->
<table>
<thead><tr><th align="left">Library</th><th align="right">Ops/s</th><th align="left">Relative</th><th></th></tr></thead>
<tbody>
<tr><th colspan="4" align="left">Echo 1,000 messages through a local server</th></tr>
<tr><td><code>WebSocket</code></td><td align="right">109</td><td>same</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>@portable/websockets</td><td align="right">105</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="154" height="12" alt="" /></td></tr>
<tr><td>websocket-ts</td><td align="right">104</td><td>same</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="153" height="12" alt="" /></td></tr>
<tr><td>reconnecting-websocket</td><td align="right">93.5</td><td>1.1× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="137" height="12" alt="" /></td></tr>
<tr><td>partysocket</td><td align="right">83.1</td><td>1.3× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="122" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Echo 1,000 messages on the server</th></tr>
<tr><td>ws</td><td align="right">97.7</td><td>same</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>@portable/websockets</td><td align="right">94.0</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="154" height="12" alt="" /></td></tr>
</tbody>
</table>

Operations per second from `pnpm bench`, higher is better, in Node 24.22.0, on Intel(R) Xeon(R) Processor @ 2.10GHz (4 cores). Each benchmark lists only the libraries that can do the same work, fastest first. The relative speed compares each library with @portable/websockets, and the bars are scaled to the fastest library.

| Library                | Version | Minified and gzipped | Runtime dependencies | Node built-ins | TypeScript types |
| ---------------------- | ------- | -------------------: | -------------------: | -------------- | ---------------- |
| @portable/websockets   | –       |               3.1 kB |                    3 | none           | included         |
| reconnecting-websocket | 4.4.0   |               2.6 kB |                    0 | none           | included         |
| partysocket            | 1.3.0   |               2.8 kB |                    1 | none           | included         |
| websocket-ts           | 3.0.0   |               1.8 kB |                    0 | none           | included         |
| ws                     | 8.22.0  |               0.5 kB |                    0 | none           | @types/ws        |
| `WebSocket`            | –       |             built in |                    – | none           | –                |

Sizes cover the imports in the usage example, or the equivalent imports of each library, bundled for the browser by `scripts/bundle-size.ts`. Runtime dependencies count every package installed with the published package. A library that uses Node built-ins needs polyfills in a browser and the `nodejs_compat` flag in Cloudflare Workers.
<!-- bench:end -->

- reconnecting-websocket's `maxRetries: n` becomes `attempts: n + 1`, because `attempts` counts the first attempt.
- reconnecting-websocket's `reconnect()` has no equivalent. Use `heartbeat`, or close the connection and call `connect` again.
- Binary messages always arrive as `Uint8Array`. You can't change `binaryType`.
- websocket-ts's `RingQueue` has no equivalent. Writes wait at `maxQueued` instead of dropping the oldest message.
- A server close with 1000, 1002, 1003, 1007, 1008, 1009, or 1010 is final unless `reconnectIf` returns `true`. reconnecting-websocket and partysocket reconnect after any close they didn't start.
- The first connection opens at once. reconnecting-websocket waited for the reconnect delay ([#91](https://github.com/pladaria/reconnecting-websocket/issues/91)).
- The attempt count resets when `open` finishes. reconnecting-websocket resets it after the connection stays open for `minUptime`.
