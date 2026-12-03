# @portable/streams

Collects, combines, and transforms web streams and iterables, without needing `ReadableStream.from` or `for await` over a stream, which some browsers lack. Runs in browsers, Cloudflare Workers, Node 24+, Bun, and Deno.

Replaces [get-stream](https://www.npmjs.com/package/get-stream), [concat-stream](https://www.npmjs.com/package/concat-stream), [bl](https://www.npmjs.com/package/bl) (as a collector), [stream-to-array](https://www.npmjs.com/package/stream-to-array), [merge2](https://www.npmjs.com/package/merge2), [merge-stream](https://www.npmjs.com/package/merge-stream), [through2](https://www.npmjs.com/package/through2), and the limit handling of [raw-body](https://www.npmjs.com/package/raw-body). `@portable/streams/node` replaces `Readable.toWeb` from `node:stream`.

```sh
npm install @portable/streams
```

```ts
import * as Streams from '@portable/streams';

async function* rows() {
  yield 'a';
  yield 'b';
}

const upper = Streams.transform(async function* (source: AsyncIterable<string>) {
  for await (const chunk of source) {
    yield chunk.toUpperCase();
  }
});

await Streams.toText(Streams.fromIterable(rows()).pipeThrough(upper)); // 'AB'
```

## Collect

Each collector reads a `ReadableStream`, an async iterable (such as a Node `Readable`), or an iterable to the end. It releases the stream's lock when done, and cancels the stream if it stops early.

<<<<<<< HEAD
| Function | Returns |
| --- | --- |
| `toBytes(source, { maxBytes, signal })` | `Uint8Array`. String chunks are encoded as UTF-8. |
| `toBlob(source, { maxBytes, type, signal })` | `Blob` with the given `type`. String chunks are encoded as UTF-8. |
| `toText(source, { maxBytes, encoding, signal })` | `string`. Byte chunks are decoded with `TextDecoder` (`encoding` defaults to `'utf-8'`). Invalid bytes become U+FFFD, and a leading byte order mark is removed. |
| `toJson(source, { maxBytes, encoding, signal })` | `JSON.parse` of the text, typed `unknown`. Rejects with `JSON.parse`'s `SyntaxError` for invalid JSON. |
| `toArray(source, { signal })` | The chunks, unchanged. |
=======
| Function                                         | Returns                                                                                                                                                                                     |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `toBytes(source, { maxBytes, signal })`          | `Uint8Array`. String chunks are encoded as UTF-8.                                                                                                                                           |
| `toBlob(source, { maxBytes, type, signal })`     | `Blob` with the given `type`. String chunks are encoded as UTF-8.                                                                                                                           |
| `toText(source, { maxBytes, encoding, signal })` | `string`. Byte chunks are decoded with `TextDecoder` (`encoding` defaults to `'utf-8'`), and string chunks are kept. Invalid bytes become U+FFFD, and a leading byte order mark is removed. |
| `toJson(source, { maxBytes, encoding, signal })` | `JSON.parse` of the text, typed `unknown`. Rejects with the `SyntaxError` from `JSON.parse` if the text isn't valid JSON.                                                                   |
| `toArray(source, { signal })`                    | The chunks, unchanged.                                                                                                                                                                      |
>>>>>>> origin/main

`toBytes`, `toBlob`, `toText`, and `toJson` take `Uint8Array` and `string` chunks, and reject with a `TypeError` for any other chunk.

If the source yields more than `maxBytes` bytes (strings count as UTF-8), the collector cancels it and rejects with `MaxBytesError`, whose `maxBytes` property holds the limit. Aborting `signal` cancels the source and rejects with `signal.reason`.

```ts
const body = await Streams.toJson(request.body!, { maxBytes: 100_000 });
```

## Combine

<<<<<<< HEAD
| Function | Does |
| --- | --- |
| `concat(sources, { signal })` | One stream with every chunk of each source in order. Each source is locked and read only after the previous one ends. |
| `merge(sources, { signal })` | One stream that reads every source at once and passes chunks on as they arrive. It locks every source when called. |
| `limitBytes(maxBytes, { signal })` | A `TransformStream` that passes chunks through until more than `maxBytes` bytes have passed, then drops that chunk, errors with `MaxBytesError`, and cancels the source. Strings count as UTF-8. Other chunks error the stream with a `TypeError`. |
| `tee(source, count, { highWaterMark, unit, signal })` | `count` streams that each receive every chunk of `source`. |
=======
| Function                                              | Does                                                                                                                                                                                                                                                                                                      |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `concat(sources, { signal })`                         | One stream with every chunk of the first source, then every chunk of the second, and so on. `concat` reads and locks each source only after the one before it ends.                                                                                                                                       |
| `merge(sources, { signal })`                          | One stream that reads every source in the array at once and passes chunks on as they arrive. It locks every source when called.                                                                                                                                                                           |
| `limitBytes(maxBytes, { signal })`                    | A `TransformStream` that passes chunks through until more than `maxBytes` bytes have passed. It then drops the chunk that crossed the limit, fails with `MaxBytesError`, and cancels the source. String chunks count as their UTF-8 length. Any other kind of chunk errors the stream with a `TypeError`. |
| `tee(source, count, { highWaterMark, unit, signal })` | `count` streams that each receive every chunk of `source`.                                                                                                                                                                                                                                                |
>>>>>>> origin/main

Sources are streams, async iterables, or iterables. An error in one source errors the output and cancels the others, and cancelling the output cancels every source.

`tee` differs from `ReadableStream.prototype.tee()` in three ways:

- It makes any number of branches, not two.
- It reads the source only as fast as the slowest branch: once a branch holds `highWaterMark` unread chunks, `tee` waits for it. The platform's `tee()` buffers without limit. `highWaterMark` defaults to 16 chunks, or 65536 bytes with `unit: 'bytes'`.
- Cancelling a branch removes it. The source is cancelled with the last branch's reason when every branch is cancelled. The platform's `tee()` passes both reasons in an array.

<<<<<<< HEAD
An error in the source errors every branch. Aborting `signal` errors every branch with `signal.reason` and cancels the source.

Branches receive the same chunk objects, so copy a chunk with `chunk.slice()` before changing it.

Reading one branch to the end before the next stalls once each other branch holds `highWaterMark` unread chunks, so read the branches at the same time, or pass `highWaterMark: Infinity`.
=======
An error in the source errors every branch. Aborting `signal` errors every branch with `signal.reason` and cancels the source. Branches receive the same chunk objects, as with the platform's `tee()` on a stream that isn't a byte stream, so copy a chunk with `chunk.slice()` before changing it. If you read one branch to the end before you read the next, that read stalls once each other branch holds `highWaterMark` unread chunks (or bytes, with `unit: 'bytes'`), because `tee` stops reading the source until they read. Read the branches at the same time, or pass `highWaterMark: Infinity`.
>>>>>>> origin/main

```ts
const upload = (await request.formData()).get('file') as File;
const [forExif, forStorage, forResize] = Streams.tee(upload.stream(), 3, {
  highWaterMark: 1_000_000,
  unit: 'bytes',
});
await Promise.all([
  Exif.parseStream(forExif), // cancels forExif once it has the metadata
  bucket.put(key, forStorage),
  bucket.put(`${key}.thumb`, resize(forResize)),
]);
```

## Bridge streams and iterables

<<<<<<< HEAD
| Function | Does |
| --- | --- |
| `fromIterable(iterable)` | A `ReadableStream` that pulls one value per read. Cancelling it calls the iterator's `return()`, so a generator's `finally` blocks run. |
| `toAsyncIterable(stream, { preventCancel })` | An async iterator over a stream. Leaving a `for await` loop early cancels the stream, or with `preventCancel: true` only releases the lock. |
| `transform(async function* (source) { ... }, { signal })` | A `{ readable, writable }` pair for `pipeThrough`, built from an async generator that reads `source` and yields output, only as fast as the output is read. An error thrown in it errors the output and cancels the input. Returning early closes the output and cancels the input. Cancelling the output ends `source` and runs `finally` blocks. |
| `map(fn, { signal })`, `filter(fn, { signal })`, `tap(fn, { signal })` | `TransformStream`s that call `fn(chunk, index)` one chunk at a time. A returned promise is awaited before the next chunk, so chunks stay in order. |
| `batch(size, { signal })` | A `TransformStream` that groups chunks into arrays of `size`. The last array can be shorter, and is emitted only when the source ends, not on a timer. |
=======
| Function                                                               | Does                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fromIterable(iterable)`                                               | A `ReadableStream` that pulls one value per read. Cancelling it calls the iterator's `return()`, so a generator's `finally` blocks run. Uses `ReadableStream.from` when the runtime has it.                                                                                                                                                                                                                               |
| `toAsyncIterable(stream, { preventCancel })`                           | An async iterator over a stream. Leaving a `for await` loop early cancels the stream, or with `preventCancel: true` only releases the lock. Uses `stream.values()` when the runtime has it.                                                                                                                                                                                                                               |
| `transform(async function* (source) { ... }, { signal })`              | A `{ readable, writable }` pair for `pipeThrough`, built from an async generator that reads `source` and yields output. The generator runs only as fast as the output is read. An error thrown in it errors the output and cancels the input. If the generator returns before `source` ends, the output closes and the input is cancelled. Cancelling the output ends `source` and runs the generator's `finally` blocks. |
| `map(fn, { signal })`, `filter(fn, { signal })`, `tap(fn, { signal })` | `TransformStream`s that call `fn(chunk, index)`. `fn` runs for one chunk at a time. If it returns a promise, the next chunk waits until the promise settles, so chunks stay in order.                                                                                                                                                                                                                                     |
| `batch(size, { signal })`                                              | A `TransformStream` that groups chunks into arrays of `size`, with a shorter last array. `batch` emits a partial array only when the source ends, not on a timer.                                                                                                                                                                                                                                                         |
>>>>>>> origin/main

Aborting `signal` errors a transform with `signal.reason`, and `pipeThrough` then cancels its source. Aborting the `signal` of `concat` or `merge` errors the output and cancels every source.

`fromIterable` and `toAsyncIterable` take no signal. Cancel the stream from `fromIterable` (or pass `signal` to the `pipeTo` that reads it), and leave a `toAsyncIterable` loop early to cancel its stream.

```ts
const lines = Streams.transform(async function* (source: AsyncIterable<string>) {
  let rest = '';
  for await (const chunk of source) {
    const parts = (rest + chunk).split('\n');
    rest = parts.pop()!;
    yield* parts;
  }
  if (rest) {
    yield rest;
  }
});
```

## Cancel your own TransformStream

`abortable(transformer, { signal })` wraps a `Transformer` so that aborting `signal` errors its `TransformStream` with `signal.reason`, and `pipeThrough` then cancels the source. It removes its signal listener when the stream ends, is cancelled, or errors. Without a signal it returns the transformer unchanged.

```ts
class UpperCaseStream extends TransformStream<string, string> {
  constructor(options: { signal?: AbortSignal | undefined } = {}) {
    super(
      Streams.abortable(
        { transform: (chunk, controller) => controller.enqueue(chunk.toUpperCase()) },
        options,
      ),
    );
  }
}
```

## Convert Node streams

`@portable/streams/node` converts a Node `Readable` to a `ReadableStream`. It imports `node:stream`, so it runs in Node, Bun, and Deno, but not in browsers or Cloudflare Workers.

```ts
import { createReadStream } from 'node:fs';
import * as NodeStreams from '@portable/streams/node';

const text = await Streams.toText(NodeStreams.toWeb(createReadStream('notes.txt')));
```

<<<<<<< HEAD
| Function | Does |
| --- | --- |
| `toWeb(readable, { signal })` | A `ReadableStream` of `Uint8Array`s from a `Readable` of bytes. Strings from a `Readable` with `setEncoding` are encoded back to their original bytes. Other chunks error the stream with a `TypeError`. |
| `toWebObjects(readable, { signal })` | A `ReadableStream` of the values of an object-mode `Readable`, typed `unknown`. `Buffer` chunks become `Uint8Array`s. |
=======
| Function                             | Does                                                                                                                                                                                                                                                                 |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `toWeb(readable, { signal })`        | A `ReadableStream` of plain `Uint8Array`s from a `Readable` of bytes. `Buffer` chunks become `Uint8Array`s, and the strings from a `Readable` with `setEncoding` are encoded back to the bytes they came from. Any other chunk errors the stream with a `TypeError`. |
| `toWebObjects(readable, { signal })` | A `ReadableStream` of the values of an object-mode `Readable`, typed `unknown`. `Buffer` chunks become `Uint8Array`s.                                                                                                                                                |
>>>>>>> origin/main

Both read from the `Readable` only when the stream is read, so a slow reader pauses it. An error or `destroy()` on the `Readable` errors the stream, and cancelling the stream destroys the `Readable` with the cancel reason. Aborting `signal` errors the stream with `signal.reason` and destroys the `Readable` with it.

`Buffer` chunks become `Uint8Array`s over the same memory, without copying. Small buffers share Node's buffer pool, so don't transfer a chunk's `ArrayBuffer`, because that detaches the other buffers in the pool.

For other conversions, use `node:stream`: `Readable.fromWeb`; `Writable.toWeb` and `Writable.fromWeb`; and `Duplex.toWeb` and `Duplex.fromWeb`. For example, to write a web stream to a file:

```ts
import { createWriteStream } from 'node:fs';
import { Writable } from 'node:stream';
import * as Csv from '@portable/csv';

const response = await fetch('https://example.com/report.csv');
const rows = response.body!.pipeThrough(new Csv.DecoderStream());
await rows
  .pipeThrough(Streams.map((row: readonly string[]) => `${row.join('\t')}\n`))
  .pipeThrough(new TextEncoderStream())
  .pipeThrough(new CompressionStream('gzip'))
  .pipeTo(Writable.toWeb(createWriteStream('report.tsv.gz')));
```

## Types

<<<<<<< HEAD
| Type | Description |
| --- | --- |
| `Streams.Source` | A `ReadableStream`, an async iterable, or an iterable. |
| `Streams.abortable.Transformer` | The `Transformer` that `abortable` takes and returns, with the optional `cancel` method that TypeScript's DOM types lack. |
=======
| Type                            | Description                                                                                                                              |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `Streams.Source`                | What the collectors and combinators read: a `ReadableStream`, an async iterable, or an iterable.                                         |
| `Streams.abortable.Transformer` | The `Transformer` that `abortable` takes and returns. It adds the optional `cancel` method, which TypeScript's DOM types don't have yet. |
>>>>>>> origin/main

## Why use this over get-stream, concat-stream, and merge2

The libraries above were written for Node streams. This package reads web streams with `getReader()`, so it works in every runtime.

- `toBytes` collected 6.8 MB of web stream chunks about 7.6× faster than get-stream and 1.4× faster than `Response.arrayBuffer()`. `toBlob` was about 1.7× faster than `Response.blob()`.
- `maxBytes` cancels the source as soon as the limit is crossed. get-stream's `maxBuffer` kept buffering ([get-stream #42](https://github.com/sindresorhus/get-stream/issues/42)), and raw-body's limit was ignored for `ArrayBuffer` chunks.
- An error in any source of `concat` or `merge` errors the output and cancels the other sources. merge-stream and merge2 didn't propagate errors ([merge-stream #24](https://github.com/grncdr/merge-stream/issues/24), [merge2 #7](https://github.com/teambition/merge2/issues/7)), and concat-stream never called back when the stream errored ([concat-stream #50](https://github.com/max-mapper/concat-stream/issues/50)).
- Collectors don't need async iteration over `ReadableStream`, which get-stream needed and Chrome lacked ([get-stream #116](https://github.com/sindresorhus/get-stream/issues/116)).
- The collectors reject a number chunk with a `TypeError`. In concat-stream, a number chunk exposed uninitialized `Buffer` memory ([concat-stream #57](https://github.com/max-mapper/concat-stream/issues/57)).

### Compared with `Readable.toWeb`

`@portable/streams/node` replaces only `Readable.toWeb`. Node's other conversions handle backpressure and errors, and were faster than our versions in a benchmark on Node 24. On Node 24, `NodeStreams.toWeb` differs from `Readable.toWeb` in these ways:

- `Readable.toWeb` passes through the strings of a `Readable` with `setEncoding`, such as hex or base64 text. `NodeStreams.toWeb` encodes them back to the original bytes.
- `Readable.toWeb` read 128 KB before anything read the stream. `NodeStreams.toWeb` reads only when the stream is read, and read 6.8 MB about 1.7× faster.
- `Readable.toWeb` takes no `signal`.
- `Readable.toWeb` returns a `ReadableStream<any>`. `NodeStreams.toWeb` returns `ReadableStream<Uint8Array<ArrayBuffer>>`, and `toWebObjects` returns `ReadableStream<unknown>` for an object-mode `Readable`.

<!-- bench:start -->
<table>
<thead><tr><th align="left">Library</th><th align="right">Ops/s</th><th align="left">Relative</th><th></th></tr></thead>
<tbody>
<tr><th colspan="4" align="left">Collect 6.8 MB into bytes</th></tr>
<tr><td>bl</td><td align="right">973</td><td>1.4× faster</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>concat-stream</td><td align="right">933</td><td>1.3× faster</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="153" height="12" alt="" /></td></tr>
<tr><td>@portable/streams</td><td align="right">715</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="118" height="12" alt="" /></td></tr>
<tr><td>get-stream</td><td align="right">94.0</td><td>7.6× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="15" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Collect 6.8 MB into bytes with a 10 MB limit</th></tr>
<tr><td>raw-body</td><td align="right">1,180</td><td>1.6× faster</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>@portable/streams</td><td align="right">751</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="102" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Collect 6.8 MB into text</th></tr>
<tr><td>@portable/streams</td><td align="right">256</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>get-stream</td><td align="right">248</td><td>same</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="155" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Collect 100,000 objects into an array</th></tr>
<tr><td>stream-to-array</td><td align="right">76.1</td><td>2.0× faster</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>get-stream</td><td align="right">38.8</td><td>same</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="82" height="12" alt="" /></td></tr>
<tr><td>@portable/streams</td><td align="right">38.7</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="81" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Merge 3 streams of 10,000 objects</th></tr>
<tr><td>merge2</td><td align="right">228</td><td>4.8× faster</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>merge-stream</td><td align="right">219</td><td>4.6× faster</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="154" height="12" alt="" /></td></tr>
<tr><td>@portable/streams</td><td align="right">47.9</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="34" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Map 30,000 objects</th></tr>
<tr><td>through2</td><td align="right">189</td><td>4.2× faster</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>@portable/streams</td><td align="right">45.3</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="38" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Split 6.8 MB into 3 branches</th></tr>
<tr><td>@portable/streams</td><td align="right">803</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
</tbody>
</table>

Operations per second from `pnpm bench`, higher is better, in Node 24.22.0, on Intel(R) Xeon(R) Processor @ 2.10GHz (4 cores). Each benchmark lists only the libraries that can do the same work, fastest first. The relative speed compares each library with @portable/streams, and the bars are scaled to the fastest library.

| Library           | Version | Minified and gzipped | Runtime dependencies | Node built-ins             | TypeScript types       |
| ----------------- | ------- | -------------------: | -------------------: | -------------------------- | ---------------------- |
| @portable/streams | –       |               1.7 kB |                    2 | none                       | included               |
| get-stream        | 9.0.1   |               2.1 kB |                    2 | `Buffer`                   | included               |
| concat-stream     | 2.0.0   |                15 kB |                    7 | `buffer`, `events`, `util` | @types/concat-stream   |
| bl                | 7.0.12  |               2.0 kB |                    0 | `buffer`, `stream`         | included               |
| stream-to-array   | 2.3.0   |               0.9 kB |                    1 | none                       | @types/stream-to-array |
| raw-body          | 4.0.0   |               4.8 kB |                    7 | `Buffer`, `async_hooks`    | included               |
| merge2            | 1.4.1   |               1.2 kB |                    0 | `stream`                   | @types/merge2          |
| merge-stream      | 2.0.0   |               0.8 kB |                    0 | `stream`                   | @types/merge-stream    |
| through2          | 5.0.11  |                25 kB |                   10 | `buffer`, `events`         | included               |

Sizes cover the imports in the usage example, or the equivalent imports of each library, bundled for the browser by `scripts/bundle-size.ts`. Runtime dependencies count every package installed with the published package. A library that uses Node built-ins needs polyfills in a browser and the `nodejs_compat` flag in Cloudflare Workers.
<!-- bench:end -->

- `maxBytes` always counts bytes. get-stream's `maxBuffer` counts characters for `getStream` and elements for `getStreamAsArray`, and `toArray` has no limit.
- raw-body's `limit` accepts a string such as `'1mb'`. `maxBytes` takes a number of bytes, such as `1_000_000`.
- get-stream's `MaxBufferError` stores the data read so far in `bufferedData`. The collectors' errors don't include it.
- Byte collectors accept only `Uint8Array` (including `Buffer`) and `string` chunks. get-stream also accepted `ArrayBuffer`, `DataView`, and other typed arrays, and concat-stream accepted numbers.
- Arrays and other iterables are valid sources. get-stream rejected them.
- `merge2(a, b, c)` reads the sources one after another, like `concat`. `merge` reads them at the same time.
- merge2's `.add()` and the `{ end: false }` option have no equivalent, so pass every source when calling `concat` or `merge`.
- `map` passes on `undefined` like any other value. through2 dropped it. Use `filter` to drop chunks.
- A `transform` generator starts when the output is first read. A through2 transform starts when the first chunk is written.
