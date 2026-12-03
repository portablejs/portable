# @portable/binary

Reads and writes integers, varints, and strings in binary data, and splits byte streams into length-prefixed frames. Runs in browsers, Cloudflare Workers, Node 24+, Bun, and Deno.

Replaces [smart-buffer](https://www.npmjs.com/package/smart-buffer), [varint](https://www.npmjs.com/package/varint), [it-length-prefixed](https://www.npmjs.com/package/it-length-prefixed), and [length-prefixed-stream](https://www.npmjs.com/package/length-prefixed-stream).

```sh
npm install @portable/binary
```

This example reads and writes Minecraft packets, which are a VarInt length, a VarInt packet id, and the packet's fields:

```ts
import * as Binary from '@portable/binary';
import * as Streams from '@portable/streams';

const packets = socket.readable.pipeThrough(new Binary.FrameDecoderStream({ maxBytes: 2_097_151 }));
for await (const packet of Streams.toAsyncIterable(packets)) {
  const reader = Binary.createReader(packet);
  const id = reader.varint();
  if (id === 0x00) {
    const protocol = reader.varint() | 0;
    const host = reader.string(reader.varint());
    const port = reader.uint16();
    console.log(protocol, host, port);
  }
}

const writer = Binary.createWriter();
writer.varint(0x00);
writer.varint(767);
writer.varint(Binary.utf8Length('mc.example.com'));
writer.string('mc.example.com');
writer.uint16(25565);
writer.varint(1);

const frames = new Binary.FrameEncoderStream();
frames.readable.pipeTo(socket.writable);
await frames.writable.getWriter().write(writer.toBytes());
```

## Reading

<<<<<<< HEAD
`Binary.createReader(bytes, options)` returns a `Reader` that reads values in order from a `Uint8Array` without copying it. Each read moves `reader.offset` past the value.

A failed read throws and leaves `offset` unchanged. To retry after a `Binary.TruncatedError`, create a new reader over the bytes joined with the next chunk, and set `offset` to `error.offset`.
=======
`Binary.createReader(bytes, options)` returns a `Reader` that reads values one after another from a `Uint8Array`. Each read moves `reader.offset` past the value. A read that fails throws and leaves `offset` where it was, so you can catch a `Binary.TruncatedError` and read the value again once more bytes arrive. A reader's `length` is fixed, so join the bytes you have with the next chunk, create a new reader over them, and set `offset` to `error.offset`. The reader doesn't copy `bytes`.
>>>>>>> origin/main

| Option   | Default | Description                                                     |
| -------- | ------- | --------------------------------------------------------------- |
| `endian` | `'big'` | Byte order of multi-byte values. `'big'` is network byte order. |

<<<<<<< HEAD
| Member | Returns | Description |
| --- | --- | --- |
| `uint8()`, `int8()`, `uint16()`, `int16()`, `uint32()`, `int32()` | `number` | An integer of 1, 2, or 4 bytes. |
| `bigUint64()`, `bigInt64()` | `bigint` | A 64-bit integer. |
| `float32()`, `float64()` | `number` | An IEEE 754 float. |
| `uint(byteLength)`, `int(byteLength)` | `number` | An integer of 1 to 6 bytes, such as the 24-bit lengths in TLS. |
| `varint(options)` | `number` | A varint that fits in a safe integer. A larger one throws `Binary.InvalidInputError`. |
| `bigVarint(options)` | `bigint` | A varint of up to 64 bits. |
| `bytes(byteLength)` | `Uint8Array` | The next bytes, as a view of the reader's bytes. Use `.slice()` to keep them after the input changes. |
| `string(byteLength, options)` | `string` | The next bytes, decoded as UTF-8. A leading byte order mark is kept. |
| `cstring(options)` | `string` | UTF-8 up to the next zero byte. `offset` moves past the zero byte. |
| `skip(byteLength)` | | Moves `offset` forward. |
| `offset` | `number` | Where the next read starts. You can set it to any position from 0 to `length`. |
| `endian` | `'big' \| 'little'` | The byte order. You can change it between reads. |
| `length` | `number` | The number of bytes the reader was created with. |
| `remaining` | `number` | `length - offset`. |
=======
| Member                                                            | Returns             | Description                                                                                                      |
| ----------------------------------------------------------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `uint8()`, `int8()`, `uint16()`, `int16()`, `uint32()`, `int32()` | `number`            | An integer of 1, 2, or 4 bytes.                                                                                  |
| `bigUint64()`, `bigInt64()`                                       | `bigint`            | A 64-bit integer.                                                                                                |
| `float32()`, `float64()`                                          | `number`            | An IEEE 754 float.                                                                                               |
| `uint(byteLength)`, `int(byteLength)`                             | `number`            | An integer of 1 to 6 bytes, such as the 24-bit lengths in TLS.                                                   |
| `varint(options)`                                                 | `number`            | A varint that fits in a safe integer. A larger one throws `Binary.InvalidInputError`.                            |
| `bigVarint(options)`                                              | `bigint`            | A varint of up to 64 bits.                                                                                       |
| `bytes(byteLength)`                                               | `Uint8Array`        | The next bytes, as a view of the reader's bytes. Copy them with `.slice()` to keep them after the input changes. |
| `string(byteLength, options)`                                     | `string`            | The next bytes, decoded as UTF-8. A leading byte order mark is kept.                                             |
| `cstring(options)`                                                | `string`            | UTF-8 up to the next zero byte. `offset` moves past the zero byte.                                               |
| `skip(byteLength)`                                                |                     | Moves `offset` forward.                                                                                          |
| `offset`                                                          | `number`            | Where the next read starts. You can set it to any position from 0 to `length`.                                   |
| `endian`                                                          | `'big' \| 'little'` | The byte order. You can change it between reads.                                                                 |
| `length`                                                          | `number`            | The number of bytes the reader was created with.                                                                 |
| `remaining`                                                       | `number`            | `length - offset`.                                                                                               |
>>>>>>> origin/main

`varint` and `bigVarint` take an `encoding` option, which defaults to `'unsigned'`:

| `encoding`   | Format                            | Used by                                                                                   |
| ------------ | --------------------------------- | ----------------------------------------------------------------------------------------- |
| `'unsigned'` | LEB128                            | protobuf `uint32`, `uint64`, and `int64`; Minecraft VarInt and VarLong; WebAssembly `u32` |
| `'zigzag'`   | 0, -1, 1, -2 stored as 0, 1, 2, 3 | protobuf `sint32` and `sint64`                                                            |
| `'signed'`   | SLEB128                           | WebAssembly `i32` and `i64`, DWARF                                                        |

Protobuf writes `int32` and `int64` values as the unsigned LEB128 of their two's complement, and Minecraft does the same for VarInt and VarLong. `'unsigned'` therefore reads a negative value as a large positive one. Convert the result with `reader.varint() | 0` for a Minecraft VarInt, and with `BigInt.asIntN(64, reader.bigVarint())` for a VarLong or a protobuf `int32` or `int64`. A negative protobuf `int32` takes 10 bytes, so it needs `bigVarint` too. To write a negative value, pass `value >>> 0` to `writer.varint` for a VarInt, or `BigInt.asUintN(64, value)` to `writer.bigVarint`.

Protobuf `int32` and `int64`, and Minecraft VarInt and VarLong, store negative values as two's complement, so `'unsigned'` reads them as large positive numbers. Convert with `reader.varint() | 0` for a VarInt, and `BigInt.asIntN(64, reader.bigVarint())` for a VarLong or a protobuf `int32` or `int64`.

A negative protobuf `int32` takes 10 bytes, so read it with `bigVarint`. To write a negative value, pass `value >>> 0` to `writer.varint` for a VarInt, or `BigInt.asUintN(64, value)` to `writer.bigVarint`.

`string` and `cstring` take `fatal`, which defaults to `false`. With `fatal: true`, malformed UTF-8 throws `Binary.InvalidInputError` instead of decoding to U+FFFD.

## Writing

`Binary.createWriter(options)` returns a `Writer` whose buffer grows as you write. It takes the same `endian` option as `createReader`. Each read method has a write method of the same name that takes the value, such as `writer.uint16(value)`, `writer.uint(byteLength, value)`, `writer.varint(value, options)`, `writer.bytes(value)`, `writer.string(text)`, and `writer.cstring(text)`. `writer.toBytes()` returns a copy of the bytes written so far.

<<<<<<< HEAD
A write method throws a `TypeError` for a value of the wrong type, such as a number passed to `bigUint64`. It throws a `RangeError` and writes nothing for an integer that doesn't fit its type (`DataView` would write the low bits instead).

`float32` rounds to the nearest float32, as `DataView.setFloat32` does, so a value outside its range becomes `Infinity`.

`varint` takes a safe integer, or with `encoding: 'zigzag'` one from -2^52 to 2^52 − 1. Use `bigVarint` for larger values.

`string` writes only the UTF-8 bytes, so write the length first with `Binary.utf8Length(text)`. `cstring` throws a `RangeError` for text that contains U+0000.
=======
Each write method throws a `RangeError` for an integer that doesn't fit its type and writes nothing, as `Buffer.writeUInt8(256)` does. `DataView.setUint8(0, 256)` writes 0 instead. `float32` rounds to the nearest float32, as `DataView.setFloat32` does, so a value outside its range becomes `Infinity`. `varint` takes a safe integer, and with `encoding: 'zigzag'` one from -2^52 to 2^52 − 1. Use `bigVarint` for larger values. A write method throws a `TypeError` for a value of the wrong type, such as a number passed to `bigUint64`. `string` writes only the UTF-8 bytes, so write the length first with `Binary.utf8Length(text)`. `cstring` throws a `RangeError` for text that contains U+0000.
>>>>>>> origin/main

To fill in a length after writing what it counts, set `offset` back, write the length, and set `offset` to `length` to continue at the end:

```ts
import * as Binary from '@portable/binary';

const writer = Binary.createWriter();
writer.uint32(0);
writer.string('hello');
writer.cstring('world');
const end = writer.offset;
writer.offset = 0;
writer.uint32(end - 4);
writer.offset = writer.length;
```

Writing at an earlier offset overwrites bytes and doesn't shorten the output.

## `Binary.utf8Length(text)`

Returns the length of `text` in UTF-8 bytes without encoding it. A lone surrogate counts as 3 bytes, because `TextEncoder` and `writer.string` write it as U+FFFD.

## Frames

`Binary.FrameDecoderStream` is a `TransformStream<Uint8Array, Uint8Array>` that reads a length prefix and emits that many bytes, without the prefix, as a copy. Frames can be split across chunks, and one chunk can hold many frames.

`Binary.FrameEncoderStream` does the reverse: it writes each chunk as one output chunk with a length prefix.

<<<<<<< HEAD
| Option | Default | Description |
| --- | --- | --- |
| `prefix` | `'varint'` | `'uint8'`, `'uint16'`, `'uint32'`, or `'varint'`. The length counts only the frame's bytes, not the prefix. |
| `endian` | `'big'` | Byte order of a `uint16` or `uint32` prefix. |
| `maxBytes` | `Infinity` | `FrameDecoderStream` only. The largest frame, not counting the prefix. A larger length errors the stream with `Binary.MaxBytesError` before any of the frame is buffered. Set it for untrusted input. |
| `signal` | none | Aborting errors the stream with `signal.reason` and cancels the source piped into it. |

`FrameDecoderStream` errors with `Binary.TruncatedError` if the input ends inside a frame or prefix, and with `Binary.InvalidInputError` if a varint prefix is longer than 10 bytes or above `Number.MAX_SAFE_INTEGER`. `FrameEncoderStream` errors with `Binary.InvalidInputError` for a chunk too long for its prefix, such as 256 bytes with `prefix: 'uint8'`.

## Errors

| Error | Thrown when |
| --- | --- |
| `Binary.TruncatedError` | A read needs more bytes than remain, or a stream ends inside a frame. `offset` is where the value starts in the reader's bytes, or, for a stream, the number of bytes before the frame. |
| `Binary.InvalidInputError` | A varint is longer than 10 bytes or too large for its type, `fatal` text isn't valid UTF-8, or a frame is too long for its prefix. For a `Reader`, `offset` is where the value starts in the reader's bytes. The error from `FrameEncoderStream` has no `offset`. |
| `Binary.MaxBytesError` | A frame's length is larger than `maxBytes`. `maxBytes` holds the limit. |
=======
| Option     | Default    | Description                                                                                                                                                                                                                                                                       |
| ---------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `prefix`   | `'varint'` | `'uint8'`, `'uint16'`, `'uint32'`, or `'varint'`. The length counts only the frame's bytes, not the prefix.                                                                                                                                                                       |
| `endian`   | `'big'`    | Byte order of a `uint16` or `uint32` prefix.                                                                                                                                                                                                                                      |
| `maxBytes` | `Infinity` | `FrameDecoderStream` only. The largest frame, not counting the prefix. If a prefix gives a larger length, the stream errors with `Binary.MaxBytesError` as soon as it reads the prefix, before it buffers any of the frame. Set it when the input comes from outside the program. |
| `signal`   | none       | Aborting errors the stream with `signal.reason` and cancels the source piped into it.                                                                                                                                                                                             |

`FrameDecoderStream` errors with `Binary.TruncatedError` if the input ends inside a frame or a prefix, and with `Binary.InvalidInputError` if a varint prefix is longer than 10 bytes or larger than `Number.MAX_SAFE_INTEGER`. `FrameEncoderStream` errors with `Binary.InvalidInputError` for a chunk too long for its prefix, such as 256 bytes with `prefix: 'uint8'`.

## Errors

| Error                      | Thrown when                                                                                                                                                                                                                                                                                    |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Binary.TruncatedError`    | A read needs more bytes than remain, or a stream ends inside a frame. `offset` is where the value starts in the reader's bytes, or, for a stream, the number of bytes before the frame.                                                                                                        |
| `Binary.InvalidInputError` | A varint is longer than 10 bytes or too large for its type, `fatal` text isn't valid UTF-8, or a frame is too long for its prefix. `offset` is where the value starts in the reader's bytes, or, for `FrameDecoderStream`, in the stream. The error from `FrameEncoderStream` has no `offset`. |
| `Binary.MaxBytesError`     | A frame's length is larger than `maxBytes`. `maxBytes` holds the limit.                                                                                                                                                                                                                        |
>>>>>>> origin/main

## Types

| Type                    | Description                                                                                                                         |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `Binary.Reader`         | What `createReader` returns. `Binary.Reader.VarintOptions` and `Binary.Reader.StringOptions` are the types of its methods' options. |
| `Binary.Writer`         | What `createWriter` returns. `Binary.Writer.VarintOptions` is the type of the options that `varint` and `bigVarint` take.           |
| `Binary.Endian`         | `'big' \| 'little'`.                                                                                                                |
| `Binary.VarintEncoding` | `'unsigned' \| 'zigzag' \| 'signed'`.                                                                                               |
| `Binary.Prefix`         | `'uint8' \| 'uint16' \| 'uint32' \| 'varint'`.                                                                                      |

## Why use this over smart-buffer, varint, and it-length-prefixed

smart-buffer needs a `Buffer` polyfill outside Node. it-length-prefixed reads iterables of `Uint8ArrayList` instead of streams and installs six other packages. This package uses only web APIs and covers what all three do.

- In Node, it wrote mixed records about 5 times as fast as smart-buffer and read them about 10 times as fast. It encoded and decoded unsigned varints slightly faster than @bufbuild/protobuf, and 18 to 38 times as fast as varint.
- `FrameDecoderStream` split frames at about half the speed of it-length-prefixed, because a `TransformStream` costs more per frame than an async generator.
- varint's `decode` throws the same `RangeError` for a truncated varint and an overlong one, and returns rounded values from 2<sup>53</sup> to 2<sup>56</sup>. `reader.varint()` throws `Binary.TruncatedError` or `Binary.InvalidInputError` instead, and never rounds.
- `bigVarint` throws `Binary.InvalidInputError` for a 10-byte varint with bits above 64. @bufbuild/protobuf keeps the low 64 bits.
- smart-buffer's write methods take an offset that inserts bytes. Here a write at an earlier `offset` overwrites bytes.
- `string` keeps a leading byte order mark. `TextDecoder` and `Buffer.toString` remove it by default.
- `FrameDecoderStream` defaults `maxBytes` to `Infinity`, and it-length-prefixed rejects frames over 4 MB by default, so set `maxBytes` for network input.

<!-- bench:start -->
<table>
<thead><tr><th align="left">Library</th><th align="right">Ops/s</th><th align="left">Relative</th><th></th></tr></thead>
<tbody>
<tr><th colspan="4" align="left">Write 1,000 mixed records</th></tr>
<tr><td>@portable/binary</td><td align="right">6,250</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>smart-buffer</td><td align="right">1,110</td><td>5.6× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="28" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Read 1,000 mixed records</th></tr>
<tr><td>@portable/binary</td><td align="right">8,630</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td><code>DataView</code> and <code>TextDecoder</code></td><td align="right">1,390</td><td>6.2× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="26" height="12" alt="" /></td></tr>
<tr><td>smart-buffer</td><td align="right">878</td><td>9.8× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="16" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Encode 10,000 varints</th></tr>
<tr><td>@portable/binary</td><td align="right">4,740</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>@bufbuild/protobuf</td><td align="right">4,370</td><td>1.1× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="148" height="12" alt="" /></td></tr>
<tr><td>varint</td><td align="right">255</td><td>19× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="9" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Decode 10,000 varints</th></tr>
<tr><td>@portable/binary</td><td align="right">18,600</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>@bufbuild/protobuf</td><td align="right">15,600</td><td>1.2× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="134" height="12" alt="" /></td></tr>
<tr><td>varint</td><td align="right">492</td><td>38× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="4" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Split 2,000 frames from a stream</th></tr>
<tr><td>it-length-prefixed</td><td align="right">1,080</td><td>1.9× faster</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>@portable/binary</td><td align="right">575</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="85" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Write 2,000 frames to a stream</th></tr>
<tr><td>it-length-prefixed</td><td align="right">456</td><td>1.5× faster</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>@portable/binary</td><td align="right">305</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="107" height="12" alt="" /></td></tr>
</tbody>
</table>

Operations per second from `pnpm bench`, higher is better, in Node 24.22.1, on Intel(R) Xeon(R) Processor @ 2.10GHz (4 cores). Each benchmark lists only the libraries that can do the same work, fastest first. The relative speed compares each library with @portable/binary, and the bars are scaled to the fastest library.

| Library                      | Version | Minified and gzipped | Runtime dependencies | Node built-ins | TypeScript types |
| ---------------------------- | ------- | -------------------: | -------------------: | -------------- | ---------------- |
| @portable/binary             | –       |               4.7 kB |                    3 | none           | included         |
| smart-buffer                 | 4.2.0   |               3.1 kB |                    0 | `buffer`       | included         |
| varint                       | 6.0.0   |               0.8 kB |                    0 | none           | @types/varint    |
| @bufbuild/protobuf           | 2.16.0  |               3.4 kB |                    0 | none           | included         |
| it-length-prefixed           | 11.0.1  |               3.0 kB |                    6 | none           | included         |
| `DataView` and `TextDecoder` | –       |             built in |                    – | none           | –                |

Sizes cover the imports in the usage example, or the equivalent imports of each library, bundled for the browser by `scripts/bundle-size.ts`. Runtime dependencies count every package installed with the published package. A library that uses Node built-ins needs polyfills in a browser and the `nodejs_compat` flag in Cloudflare Workers.
<!-- bench:end -->
