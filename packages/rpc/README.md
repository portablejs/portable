# @portable/rpc

Makes typed remote calls between workers, windows, servers, and browsers over JSON-RPC 2.0. Runs in browsers, Cloudflare Workers, Node 24+, Bun, and Deno.

Replaces [comlink](https://www.npmjs.com/package/comlink), [penpal](https://www.npmjs.com/package/penpal), [post-me](https://www.npmjs.com/package/post-me), [birpc](https://www.npmjs.com/package/birpc), [json-rpc-2.0](https://www.npmjs.com/package/json-rpc-2.0), and [tRPC](https://trpc.io) for simple cases.

```sh
npm install @portable/rpc
```

```ts
// worker.ts
import * as Rpc from '@portable/rpc';

const api = {
  add: (a: number, b: number) => a + b,
  async *watch(id: string) {
    for (let i = 0; ; i++) {
      yield { id, i };
    }
  },
};
export type Api = typeof api;

Rpc.provide(Rpc.port(self), api);
```

```ts
// main.ts
import * as Rpc from '@portable/rpc';
import type { Api } from './worker.ts';

const worker = Rpc.connect<Api>(Rpc.port(new Worker('./worker.ts', { type: 'module' })));

await worker.add(1, 2); // 3
for await (const event of worker.watch('x')) {
  console.log(event);
}
```

The remote's type comes from the server's code, which means you don't need a schema or code generation. Every method returns a promise.

## Calls

`Rpc.connect<Api>(transport, options)` returns a proxy. `remote.add(1, 2)` sends `{"jsonrpc":"2.0","id":1,"method":"add","params":[1,2]}` and resolves with the result. `remote.math.add()` calls `'math.add'`.

`Rpc.provide(transport, methods, options)` answers those calls. Methods can be sync or async. `provide` calls each method with its object as `this`, which lets you pass a class instance. To stop answering, abort the `signal` you passed to `provide`. To call and answer over one transport, pass `methods` to `connect` instead of using `provide` and `connect`.

| Option    | Default    | Description                                                                                                                    |
| --------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `codec`   | `Rpc.json` | Encodes messages for the transport. Any `{ encode, decode }`.                                                                  |
| `methods` |            | `connect` only: methods the other side can call over the same transport.                                                       |
| `signal`  |            | Closes the connection. Waiting calls reject with `signal.reason`, running methods are aborted, and the transport is cancelled. |

Where the runtime has `Symbol.asyncDispose`, you can also close the remote from `connect` or `http` with `await using`. That does the same as aborting `signal` with an `AbortError` `DOMException`:

```ts
await using worker = Rpc.connect<Api>(Rpc.port(new Worker('./worker.ts', { type: 'module' })));
await worker.add(1, 2);
```

Closing cancels the transport's streams, which closes a WebSocket wrapped in streams. A `Worker` or `MessagePort` stays open, so call `terminate()` or `close()` yourself.

TypeScript sees `[Symbol.asyncDispose]` only when your `lib` includes `esnext.disposable`. `[Symbol.asyncDispose]` never hides one of your methods, because methods with symbol keys can't be called remotely. In runtimes without `Symbol.asyncDispose`, such as Safari 26, abort `signal` instead.

### Options per call

`Rpc.call` takes the method, its params, and options in separate arguments, so a method's last argument is never mistaken for options:

```ts
await Rpc.call(remote.search, ['shoes'], { signal: AbortSignal.timeout(5000) });
```

Aborting rejects the call with `signal.reason` and sends `$/cancel` to the server.

Params can also be an object, which JSON-RPC calls by-name params. The server method receives it as its only argument.

`Rpc.notify(remote.log, ['loaded'])` sends a call without expecting a response.

### Cancellation on the server

Wrap a method with `Rpc.withContext` to pass it a `{ signal }` as its first argument. The signal aborts when the caller cancels or the connection closes. The client's type doesn't include this argument. If you call the method directly, it receives a signal that never aborts.

```ts
const api = {
  search: Rpc.withContext(async ({ signal }, query: string) => {
    const response = await fetch(`https://example.com/search?q=${query}`, { signal });
    return response.json();
  }),
};
```

### Errors

Remote calls reject with `Rpc.RemoteError`. Throw one from a method to send a `code`, `message`, and `data`. Any other error is sent with code `-32603` and its `message`.

```ts
throw new Rpc.RemoteError({ code: 404, message: 'No such user', data: { id } });
```

If the transport closes or fails, or an HTTP request fails, waiting calls reject with `Rpc.TransportError`. Its `cause` is the underlying error, or an `Errors.ResponseError` with the failed `Response`.

A call to an unknown method rejects with code `-32601`. The server never calls names that start with `rpc.`, or `Object.prototype` names such as `constructor`.

### Streams

A method that returns an async iterable or a `ReadableStream` streams its values back:

```ts
for await (const event of remote.watch('x')) {
  console.log(event);
}

const stream = await remote.watch('x'); // a ReadableStream
stream.pipeThrough(new TransformStream());
```

Breaking out of the loop or cancelling the stream stops the server's generator and runs its `finally` block. The server sends at most 256 values ahead of what the client has read. Over HTTP, the server writes values as fast as the response body accepts them.

### Both directions

Pass `methods` to `connect` to also answer calls from the other side. For example, a worker can report progress to the page:

```ts
// main.ts
const worker = Rpc.connect<WorkerApi>(Rpc.port(new Worker('./worker.ts', { type: 'module' })), {
  methods: { progress: (percent: number) => (bar.value = percent) },
});
await worker.convert(file);

// worker.ts
const main = Rpc.connect<MainApi>(Rpc.port(self), {
  methods: {
    async convert(file: File) {
      await main.progress(50);
      // ...
    },
  },
});
```

### Untyped servers

To talk to LSP and MCP servers, use `Rpc.connect<any>`, which allows any method name. `Rpc.call` can send params by name:

```ts
const mcp = Rpc.connect<any>(transport);
await Rpc.call(mcp.initialize, { protocolVersion: '2025-06-18', capabilities: {}, clientInfo });
await Rpc.notify(mcp['notifications/initialized'], {});
const { tools } = await Rpc.call(mcp['tools/list'], {});
```

## Transports

A transport is any `{ readable, writable }` pair of streams that carries encoded messages. Use each transport with only one `connect` or `provide`. Reusing one from `Rpc.port` or `Rpc.window` throws a `TypeError`.

Which functions you use depends on how the server receives messages:

| Server                                                                                                                           | Use                                                                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| A worker, iframe, popup, or `MessagePort`                                                                                        | `Rpc.port` or `Rpc.window` with `connect` and `provide`                                                                               |
| A process that keeps a WebSocket or another stream open                                                                          | `connect` and `provide`                                                                                                               |
| An HTTP endpoint                                                                                                                 | `Rpc.handler` and `Rpc.http`                                                                                                          |
| A server that gets one message per callback and can be evicted between them, such as a Durable Object with WebSocket hibernation | `Rpc.answer` and `Rpc.notifier`, described in [Servers that are evicted between messages](#servers-that-are-evicted-between-messages) |

### `Rpc.port(target, { signal })`

Wraps a `MessagePort`, `Worker`, `BroadcastChannel`, or `self` inside a worker. Messages are structured-cloned, which means an identity codec keeps `Date`, `Map`, and `Uint8Array` values intact:

```ts
Rpc.connect<Api>(Rpc.port(worker), { codec: { encode: (m) => m, decode: (m) => m } });
```

A `BroadcastChannel` works for only two peers. It doesn't buffer, and it loses a call sent before the other side opens its channel. Pass a `signal` to such calls.

### `Rpc.window(target, { origin, channel, signal })`

Wraps another window, such as an iframe's `contentWindow`, `window.parent`, `window.opener`, or a popup.

```ts
// parent
const child = Rpc.connect<ChildApi>(
  Rpc.window(iframe.contentWindow!, { origin: 'https://child.example.com' }),
);

// iframe
Rpc.provide(Rpc.window(window.parent, { origin: 'https://parent.example.com' }), api);
```

Either side can load first, because both send a hello every 100 ms until the other answers. Writes wait for the handshake. The hello includes a protocol version, and if the versions differ, the connection fails with `TransportError`.

`origin` is required. `Rpc.window` posts only to `origin`. It ignores a message if its `event.origin` differs from `origin` or it comes from a window other than `target`. With `'*'`, any page that can post to this window can call your methods. Use it only for methods that are safe to expose. `channel` lets several connections share one window.

The handshake has no timeout. To stop waiting for a window that never answers, pass a signal to each call: `Rpc.call(..., { signal: AbortSignal.timeout(10_000) })`.

If the other window reloads, the connection keeps working. Unanswered calls stay pending until their signal aborts.

### `Rpc.handler(api, { codec })` and `Rpc.http(url, { fetch, codec, signal })`

`Rpc.handler` returns a `(request: Request) => Promise<Response>` that answers JSON-RPC over HTTP POST:

```ts
const rpc = Rpc.handler(api);
export default { fetch: (request: Request) => rpc(request) };
```

`Rpc.http` is the client. It sends calls made in the same tick as one batch. In tests, you can pass the function from `Rpc.handler` as `fetch`.

```ts
const api = Rpc.http<Api>('https://example.com/rpc', {
  fetch: (request) => {
    request.headers.set('authorization', authorization);
    return fetch(request);
  },
});
```

`handler` reads the whole body and has no size limit. Limit the body size in front of it.

A response is one encoded message or batch. When a method returns a stream, `handler` writes each value to the response as the method produces it, with the framing in the table below. `handler` answers a POST of only notifications with `204`, and other HTTP methods with `405`. If the codec can't decode the body, `handler` answers with a 200 and a `-32700` parse error.

Methods wrapped with `withContext` receive the `Request`, and their `signal` aborts when the client disconnects.

Both functions take a `codec`, which defaults to `Rpc.json`. Pass the same codec to both. They send the codec's `contentType` as the `content-type` of requests and responses. It defaults to `application/octet-stream`:

```ts
import * as cbor from 'cborg';

const codec = { encode: cbor.encode, decode: cbor.decode, contentType: 'application/cbor' };
const rpc = Rpc.handler(api, { codec });
const remote = Rpc.http<Api>('https://example.com/rpc', { codec });
```

`handler` picks the framing of a streamed response from the type that the codec's `encode` returns:

| `encode` returns             | Streamed `content-type`                                                                         | Framing                                                                                                                                               |
| ---------------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| A string, as `Rpc.json` does | `application/x-ndjson`                                                                          | One message per line. Write each message without line breaks, as `JSON.stringify` does.                                                               |
| Bytes, as a CBOR codec does  | `application/vnd.portable.rpc-stream; codec="application/cbor"`, with the codec's `contentType` | Each message follows a 5-byte header: a flags byte of 0 and the message length as a 32-bit big-endian integer, as in the Connect protocol's envelope. |

`http` reads either framing, and picks it from the response's `content-type`.

Over HTTP, cancelling a call or breaking out of a streamed result aborts the request only once every call in its batch is cancelled. The server's `signal` aborts when the request is aborted.

### WebSocket and server-sent events

A WebSocket wrapped as `readable` and `writable` streams of strings works as a transport. For a socket that reconnects, pass the stream that `WebSockets.connections` from [@portable/websockets](https://portablejs.com/packages/websockets) returns. It holds one transport per connection:

```ts
import * as WebSockets from '@portable/websockets';

const remote = Rpc.connect<Api>(WebSockets.connections('wss://example.com/rpc'));
```

With a stream of transports, `connect` sends on the newest transport. It holds calls made between transports until the next one arrives. When a transport's `readable` ends, `connect` rejects the calls sent on that transport with `Rpc.TransportError`, because their responses can't arrive on another connection. It also aborts the methods it was running for the other side of that transport. When the stream of transports ends, waiting calls reject with `Rpc.TransportError`.

Without websockets, you can wrap a socket in a few lines:

```ts
const socket = new WebSocket('wss://example.com/rpc');
const transport = {
  readable: new ReadableStream({
    start(controller) {
      socket.onmessage = (event) => controller.enqueue(event.data);
      socket.onclose = () => controller.close();
    },
  }),
  writable: new WritableStream({
    async start() {
      if (socket.readyState === WebSocket.CONNECTING) {
        await new Promise((r) => (socket.onopen = r));
      }
    },
    write: (message) => socket.send(message as string),
  }),
};
const remote = Rpc.connect<Api>(transport);
```

Server-sent events go one way. Pair the event stream from [@portable/sse](https://portablejs.com/packages/sse) with POST requests:

```ts
const transport = {
  readable: events.pipeThrough(new TransformStream({ transform: (e, c) => c.enqueue(e.data) })),
  writable: new WritableStream({
    write: (message) => void fetch(postUrl, { method: 'POST', body: message as string }),
  }),
};
```

## Servers that are evicted between messages

`connect` and `provide` read the transport in a loop and keep each call in memory until it ends. A Durable Object that accepts WebSockets with hibernation can't run that loop or keep calls in memory. Cloudflare calls its `webSocketMessage` method once per message and can evict the object from memory between calls while the socket stays open. On such a server, answer each message with `Rpc.answer`, and send notifications to the client with `Rpc.notifier`. The same functions work in any callback that receives one message at a time, such as the `message` handler of Bun's `ServerWebSocket`.

This Durable Object lets each socket follow circles, and sends a `notice` to the sockets that follow a circle when a request to `/publish` arrives:

```ts
// room.ts
import { DurableObject } from 'cloudflare:workers';
import * as Rpc from '@portable/rpc';
import type { ClientApi } from './client.ts';

const methods = (socket: WebSocket) => ({
  follow(circles: string[]) {
    socket.serializeAttachment({ circles });
  },
});
export type RoomApi = ReturnType<typeof methods>;

export class Room extends DurableObject {
  async fetch(request: Request) {
    if (new URL(request.url).pathname === '/publish') {
      const { circle, text } = await request.json();
      const followers = this.ctx
        .getWebSockets()
        .filter((socket) => socket.deserializeAttachment()?.circles.includes(circle));
      const clients = Rpc.notifier<ClientApi>((data) => {
        for (const socket of followers) {
          socket.send(data);
        }
      });
      await clients.notice({ circle, text });
      return new Response(null, { status: 204 });
    }
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    const reply = await Rpc.answer({
      methods: methods(socket),
      message: typeof message === 'string' ? message : new Uint8Array(message),
    });
    if (reply !== undefined) {
      socket.send(reply);
    }
  }
}
```

```ts
// client.ts
import * as Rpc from '@portable/rpc';
import * as WebSockets from '@portable/websockets';
import type { RoomApi } from './room.ts';

const methods = {
  notice({ circle, text }: { circle: string; text: string }) {
    console.log(circle, text);
  },
};
export type ClientApi = typeof methods;

const room = Rpc.connect<RoomApi>(WebSockets.connections('wss://example.com/room'), { methods });
await room.follow(['friends']);
```

### `Rpc.answer({ methods, message, codec, signal })`

Decodes one message or batch, calls the methods, and resolves with the encoded reply, or with `undefined` if the message has only notifications. `answer` replies to a batch with one batch of responses, so there is at most one reply to send. Build the methods for each message, as `methods(socket)` does above, to give them the socket that sent the message. If the message doesn't decode, `answer` resolves with a parse error (code `-32700`). If `signal` aborts, `answer` aborts the context signal of each method wrapped with `withContext` and rejects with `signal.reason`.

### `Rpc.notifier<Api>(send, { codec })`

Returns a proxy with the methods of `Api`. Calling one encodes a notification, passes it to `send`, and resolves once `send` returns or its promise resolves. The arguments are type-checked against `Api`. To send params by name, pass a method of the proxy to `Rpc.notify`. When `send` writes to several sockets, as above, each notification is encoded once.

Both `answer` and `notifier` take the same `codec` option as `connect`. If you use another codec, such as CBOR, pass the same one to `answer`, `notifier`, and the client's `connect`.

### Limits

Cloudflare doesn't evict the object while `webSocketMessage` runs, which lets a method await storage or `fetch`. `answer` has these limits because it keeps nothing in memory after `webSocketMessage` returns:

- `answer` can't stream a result. Streaming needs the server to keep the stream in memory between messages, because it sends each value in its own message and waits for the client's `$/stream/credit`. If a method returns an async iterable or a `ReadableStream`, `answer` cancels it and replies with error code `-32603`. To send a series of values, record the client's interest in storage or in the socket's attachment, and send notifications as `follow` and `notice` do above.
- `answer` ignores `$/cancel` and `$/stream/credit` messages, because it keeps no record of earlier calls.
- The server can't make requests to the client, because the client's response would arrive in a later `webSocketMessage` call, after the request that waited for it is gone. Send notifications instead.

### Reconnecting clients

The client above passes the stream that `WebSockets.connections` from [@portable/websockets](https://portablejs.com/packages/websockets) returns, as described in [WebSocket and server-sent events](#websocket-and-server-sent-events). When the Durable Object restarts or the network drops, a call whose request went out on the dropped connection rejects with `Rpc.TransportError`. If the network drops, the rejection waits until the browser notices the dead connection, which can take seconds. Calls made while the socket was disconnected are sent on the next connection.

## Protocol

Messages are plain JSON-RPC 2.0, which any JSON-RPC client or server can read. Streams and cancellation use notifications with reserved names, as LSP does:

| Message           | Sent by | Params                                                                                                               |
| ----------------- | ------- | -------------------------------------------------------------------------------------------------------------------- |
| `$/stream`        | server  | `{ id }`: the result of request `id` is a stream.                                                                    |
| `$/stream/next`   | server  | `{ id, value }`: the next value. The stream ends with the normal response to `id`, or errors with an error response. |
| `$/stream/credit` | client  | `{ id, credit }`: the server may send `credit` more values.                                                          |
| `$/cancel`        | client  | `{ id }`: stop request `id`. The server aborts the method's signal and answers `-32800`.                             |

A codec turns messages into what the transport carries. `Rpc.json` writes JSON text and reads text or UTF-8 bytes. You can pass a binary codec instead:

```ts
import * as cbor from 'cborg';

Rpc.connect<Api>(transport, { codec: { encode: cbor.encode, decode: cbor.decode } });
```

The server doesn't validate arguments. Parse them with your schema library at the start of each method.

## Types

| Type            | Description                                                              |
| --------------- | ------------------------------------------------------------------------ |
| `Rpc.Remote`    | The client type `connect` and `http` return for an API type.             |
| `Rpc.Notifier`  | The type `notifier` returns for an API type.                             |
| `Rpc.Result`    | What a remote method returns for a result of a given type.               |
| `Rpc.Transport` | A pair of streams that carry encoded messages.                           |
| `Rpc.Codec`     | Turns messages into what a transport carries, and back.                  |
| `Rpc.Context`   | What a method wrapped with `withContext` receives as its first argument. |
| `Rpc.Message`   | A JSON-RPC 2.0 request, notification, or response.                       |

## Why use this over comlink, penpal, birpc, and json-rpc-2.0

The benchmarks run over a `MessageChannel` with the default JSON codec.

<!-- bench:start -->
<table>
<thead><tr><th align="left">Library</th><th align="right">Ops/s</th><th align="left">Relative</th><th></th></tr></thead>
<tbody>
<tr><th colspan="4" align="left">Make one call at a time over a <code>MessageChannel</code></th></tr>
<tr><td>@portable/rpc</td><td align="right">114,000</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>penpal</td><td align="right">89,700</td><td>1.3× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="126" height="12" alt="" /></td></tr>
<tr><td>birpc</td><td align="right">86,900</td><td>1.3× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="122" height="12" alt="" /></td></tr>
<tr><td>comlink</td><td align="right">64,500</td><td>1.8× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="91" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Make 100 concurrent calls</th></tr>
<tr><td>@portable/rpc</td><td align="right">1,720</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>birpc</td><td align="right">1,290</td><td>1.3× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="120" height="12" alt="" /></td></tr>
<tr><td>penpal</td><td align="right">1,150</td><td>1.5× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="107" height="12" alt="" /></td></tr>
<tr><td>comlink</td><td align="right">834</td><td>2.1× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="78" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Send 100 notifications and a call</th></tr>
<tr><td>@portable/rpc</td><td align="right">3,250</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>birpc</td><td align="right">3,020</td><td>1.1× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="149" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Stream 1,000 items</th></tr>
<tr><td>birpc</td><td align="right">212</td><td>1.1× faster</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>@portable/rpc</td><td align="right">193</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="146" height="12" alt="" /></td></tr>
<tr><td>comlink</td><td align="right">76.9</td><td>2.5× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="58" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Send a 2 KB record</th></tr>
<tr><td>@portable/rpc</td><td align="right">23,400</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>birpc</td><td align="right">14,100</td><td>1.7× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="96" height="12" alt="" /></td></tr>
<tr><td>comlink</td><td align="right">13,700</td><td>1.7× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="94" height="12" alt="" /></td></tr>
<tr><td>penpal</td><td align="right">12,300</td><td>1.9× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="84" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Make one call over HTTP</th></tr>
<tr><td>json-rpc-2.0</td><td align="right">17,200</td><td>same</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>@portable/rpc</td><td align="right">17,100</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="159" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Send a batch of 10 calls over HTTP</th></tr>
<tr><td>json-rpc-2.0</td><td align="right">23,000</td><td>1.1× faster</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>@portable/rpc</td><td align="right">20,800</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="145" height="12" alt="" /></td></tr>
</tbody>
</table>

Operations per second from `pnpm bench`, higher is better, in Node 24.22.0, on Intel(R) Xeon(R) Processor @ 2.10GHz (4 cores). Each benchmark lists only the libraries that can do the same work, fastest first. The relative speed compares each library with @portable/rpc, and the bars are scaled to the fastest library.

| Library       | Version | Minified and gzipped | Runtime dependencies | Node built-ins | TypeScript types |
| ------------- | ------- | -------------------: | -------------------: | -------------- | ---------------- |
| @portable/rpc | –       |               3.5 kB |                    4 | none           | included         |
| birpc         | 4.2.0   |               1.3 kB |                    0 | none           | included         |
| comlink       | 4.4.2   |               1.7 kB |                    0 | none           | included         |
| penpal        | 8.0.1   |               2.3 kB |                    0 | none           | included         |
| json-rpc-2.0  | 1.8.1   |               4.0 kB |                    0 | none           | included         |

Sizes cover the imports in the usage example, or the equivalent imports of each library, bundled for the browser by `scripts/bundle-size.ts`. Runtime dependencies count every package installed with the published package. A library that uses Node built-ins needs polyfills in a browser and the `nodejs_compat` flag in Cloudflare Workers.
<!-- bench:end -->

In Node, the JSON codec was faster than the identity codec, which ran 14,400 calls a second for the 2 KB record. It was also faster than libraries that structured-clone. birpc and comlink have no streamed results, and their stream row pushes each value without backpressure.

- One API covers workers, iframes, popups, WebSockets, and HTTP. comlink and post-me cover `postMessage`; penpal covers windows and workers; birpc takes callbacks for any channel; and json-rpc-2.0 has no transport.
- The wire format is JSON-RPC 2.0. The server answers clients in other languages. The client can call LSP and MCP servers.
- Async generators and `ReadableStream` results stream back with backpressure and cancellation. comlink needs a proxied callback per value, and birpc and penpal have no streams.
- `Rpc.answer` and `Rpc.notifier` work on a server that is evicted from memory between messages, such as a Durable Object with WebSocket hibernation. comlink, penpal, and birpc keep each call in memory and need a connection that stays open.
- Cancelling a call aborts the method's `AbortSignal` on the server. birpc and json-rpc-2.0 have timeouts but can't stop the remote work.
- json-rpc-2.0 answers a batch of one request with a bare object and an all-notification batch with `null`. It also treats a non-string method as unknown. `Rpc.provide` follows the spec in each case.
- `provide` looks up methods only as own properties or class methods. It never calls `Object.prototype` names, such as `constructor` and `__proto__`.
- Thrown errors are sent with code `-32603`. json-rpc-2.0 sends code `0`, and birpc and penpal also send the error's name and stack.
- The codec must be able to encode a method's result. With `Rpc.json`, a `Date` arrives as a string and `undefined` as `null`. comlink, penpal, post-me, and birpc structured-clone by default. Use the identity codec over a port for the same behavior.
- There's no equivalent of `Comlink.transfer`. The identity codec clones values without transferring them.
- There are no middleware hooks like json-rpc-2.0's `applyMiddleware` or birpc's `onRequest` and `resolver`. Wrap the methods, the `fetch` passed to `Rpc.http`, or the transport instead.
- `Rpc.window` takes one origin string. penpal's `allowedOrigins` also accepts a list of origins and regular expressions.
