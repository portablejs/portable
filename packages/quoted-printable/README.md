# @portable/quoted-printable

Encodes and decodes quoted-printable (RFC 2045 section 6.7), as functions and streams. Runs in browsers, Cloudflare Workers, Node 24+, Bun, and Deno.

Replaces [libqp](https://www.npmjs.com/package/libqp) and [quoted-printable](https://www.npmjs.com/package/quoted-printable).

```sh
npm install @portable/quoted-printable
```

```ts
import * as QuotedPrintable from '@portable/quoted-printable';

QuotedPrintable.encode('tere jõgeva'); // 'tere j=C3=B5geva'
new TextDecoder().decode(QuotedPrintable.decode('tere j=C3=B5geva')); // 'tere jõgeva'

const body = file.stream().pipeThrough(new QuotedPrintable.EncoderStream());
<<<<<<< HEAD
const text = response.body!
  .pipeThrough(new QuotedPrintable.DecoderStream())
=======
const text = response
  .body!.pipeThrough(new QuotedPrintable.DecoderStream())
>>>>>>> origin/main
  .pipeThrough(new TextDecoderStream());
```

## API

| Export                        | Takes                                       | Returns                                                        |
| ----------------------------- | ------------------------------------------- | -------------------------------------------------------------- |
| `encode(input, options?)`     | `Uint8Array` or `string` (encoded as UTF-8) | `string`                                                       |
| `decode(input)`               | `string` (read as UTF-8) or `Uint8Array`    | `Uint8Array`                                                   |
| `new EncoderStream(options?)` | `Uint8Array` or `string` chunks             | a `TransformStream` that emits the encoded text as ASCII bytes |
| `new DecoderStream(options?)` | `string` or `Uint8Array` chunks             | a `TransformStream` that emits the decoded bytes               |

<<<<<<< HEAD
`encode()` keeps line breaks as they are, so convert a mail body to CRLF first. Pass `binary: true` to escape a lone CR or LF instead.
=======
`encode()` keeps line breaks as they are. A lone CR or LF stays a lone CR or LF unless you pass `binary: true`, which escapes it. For a mail body, convert line endings to CRLF before you encode. `encode()` escapes `=`; bytes outside printable ASCII; and a space or tab before a line break or at the end of the input. It also escapes a hyphen that would start a line, so no line of the output can read as a MIME boundary. It inserts soft line breaks (`=` and CRLF) to keep each line within `lineLength`, preferring to break after a space or punctuation, and never breaks inside an escape or a UTF-8 sequence.
>>>>>>> origin/main

`encode()` escapes `=`, bytes outside printable ASCII, and a space or tab before a line break or at the end. It also escapes a hyphen at the start of a line, so no line reads as a MIME boundary.

`encode()` adds soft line breaks (`=` and CRLF) to keep lines within `lineLength`. It prefers to break after a space or punctuation, and never breaks inside an escape or a UTF-8 sequence.

`decode()` removes soft line breaks (`=` before CRLF, LF, or the end) and trailing whitespace on each line, and decodes `=XX` escapes in either case. It copies anything else as is, including a malformed escape or a raw 8-bit byte, and never throws. For a charset other than UTF-8, pass the bytes to `new TextDecoder(charset)`.

The streams give the same output as the functions, however the input is chunked.

## Options

`encode` and `EncoderStream` take these options.
<<<<<<< HEAD

| Option | Default | Description |
| --- | --- | --- |
| `lineLength` | `76` | Longest line, counting the `=` of a soft line break but not the CRLF. An integer of at least 4, or `false` for no soft line breaks. Any other value throws a `RangeError`. |
| `binary` | `false` | Escape a CR or LF that isn't part of a CRLF pair, so a transport that rewrites line endings can't change the data. |
| `signal` | none | `EncoderStream` and `DecoderStream` only. Aborting errors the stream with `signal.reason` and cancels the source piped into it. |

=======

| Option       | Default | Description                                                                                                                                                                                                |
| ------------ | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lineLength` | `76`    | Longest line, counting the `=` of a soft line break but not the CRLF. An integer of at least 4, or `false` for no soft line breaks. `encode` and `EncoderStream` throw a `RangeError` for any other value. |
| `binary`     | `false` | Escape a CR or LF that isn't part of a CRLF pair, so a transport that rewrites line endings can't change the data.                                                                                         |
| `signal`     | none    | `EncoderStream` and `DecoderStream` only. Aborting errors the stream with `signal.reason` and cancels the source piped into it.                                                                            |

>>>>>>> origin/main
`decode` takes no options, and `DecoderStream` takes only `signal`.

## Why use this over libqp and quoted-printable

Output matches libqp 3.0.1 byte for byte, with web streams instead of Node streams. libqp 2.x and quoted-printable still have the bugs below that libqp 3 fixed.

- Encoding 512 KB of text was about 1.2× faster than libqp 3.0.1 and 3× faster than quoted-printable. Decoding 256 KB of random bytes was about 3× faster than libqp.
- `encode` escapes a hyphen at the start of a line. libqp before 2.1.3 could start a line with `--`, and the libqp 2.x `Encoder` missed a hyphen after a lone CR.
- `EncoderStream` output doesn't depend on chunking, and a soft line break never splits a UTF-8 sequence. libqp before 3.0.0 got both wrong, and quoted-printable still splits UTF-8 sequences.
- `decode` removes all trailing whitespace on a line, in linear time. quoted-printable removes one character ([quoted-printable #8](https://github.com/mathiasbynens/quoted-printable/issues/8)), and libqp before 2.1.3 took quadratic time.
- `encode` takes a `Uint8Array` and text above U+00FF. quoted-printable takes neither and throws a `RangeError` on that text ([quoted-printable #4](https://github.com/mathiasbynens/quoted-printable/issues/4)).
- `encode` breaks lines at 76 characters by default, and libqp's `encode` doesn't break lines. Pass `lineLength: false` to match libqp.
- libqp's `wrap` has no equivalent. Set `lineLength` when you encode.
- `lineLength` must be `false` or an integer of at least 4. libqp treats 0, `NaN`, and non-numbers as 76 and raises anything below 4 to 4.
- `decode` reads a string as UTF-8 and returns a `Uint8Array`, not a `Buffer`. libqp reads each character's low byte, so pass a `Uint8Array` to decode raw 8-bit data.
- `EncoderStream` doesn't count `inputBytes` and `outputBytes` as libqp's `Encoder` does.
- quoted-printable escapes every CR and LF and keeps lines within 75 characters. `encode` keeps line breaks, escapes a lone CR or LF only with `binary: true`, and allows 76.
- quoted-printable's `decode` treats `=` before a lone CR as a soft line break. RFC 2045, libqp, and `decode` don't.

<!-- bench:start -->
<table>
<thead><tr><th align="left">Library</th><th align="right">Ops/s</th><th align="left">Relative</th><th></th></tr></thead>
<tbody>
<tr><th colspan="4" align="left">Encode 512 KB of text</th></tr>
<tr><td>@portable/quoted-printable</td><td align="right">106</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>libqp</td><td align="right">90.6</td><td>1.2× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="137" height="12" alt="" /></td></tr>
<tr><td>quoted-printable</td><td align="right">38.2</td><td>2.8× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="58" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Encode 256 KB of random bytes</th></tr>
<tr><td>@portable/quoted-printable</td><td align="right">155</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>libqp</td><td align="right">132</td><td>1.2× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="136" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Encode a 512 KB text stream in 16 KB chunks</th></tr>
<tr><td>@portable/quoted-printable</td><td align="right">97.0</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>libqp</td><td align="right">94.2</td><td>same</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="155" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Decode the encoded 512 KB of text</th></tr>
<tr><td>@portable/quoted-printable</td><td align="right">97.8</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>libqp</td><td align="right">86.3</td><td>1.1× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="141" height="12" alt="" /></td></tr>
<tr><td>quoted-printable</td><td align="right">34.3</td><td>2.9× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="56" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Decode the encoded 256 KB of random bytes</th></tr>
<tr><td>@portable/quoted-printable</td><td align="right">255</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>libqp</td><td align="right">76.3</td><td>3.3× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="48" height="12" alt="" /></td></tr>
<tr><td>quoted-printable</td><td align="right">19.0</td><td>13× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="12" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Decode the encoded text as a stream</th></tr>
<tr><td>@portable/quoted-printable</td><td align="right">105</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>libqp</td><td align="right">78.1</td><td>1.3× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="119" height="12" alt="" /></td></tr>
</tbody>
</table>

Operations per second from `pnpm bench`, higher is better, in Node 24.22.0, on Intel(R) Xeon(R) Processor @ 2.10GHz (4 cores). Each benchmark lists only the libraries that can do the same work, fastest first. The relative speed compares each library with @portable/quoted-printable, and the bars are scaled to the fastest library.

| Library                    | Version | Minified and gzipped | Runtime dependencies | Node built-ins     | TypeScript types        |
| -------------------------- | ------- | -------------------: | -------------------: | ------------------ | ----------------------- |
| @portable/quoted-printable | –       |               2.3 kB |                    3 | none               | included                |
| libqp                      | 3.0.1   |               1.8 kB |                    0 | `Buffer`, `stream` | included                |
| quoted-printable           | 1.0.1   |               1.1 kB |                    1 | none               | @types/quoted-printable |

Sizes cover the imports in the usage example, or the equivalent imports of each library, bundled for the browser by `scripts/bundle-size.ts`. Runtime dependencies count every package installed with the published package. A library that uses Node built-ins needs polyfills in a browser and the `nodejs_compat` flag in Cloudflare Workers.
<!-- bench:end -->
