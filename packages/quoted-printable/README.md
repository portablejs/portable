# @portable/quoted-printable

Encodes and decodes quoted-printable. Email uses this encoding to keep mostly-ASCII text readable. The package has functions and streams, and it follows RFC 2045 section 6.7. Runs in browsers, Cloudflare Workers, Node 24+, Bun, and Deno.

Replaces [libqp](https://www.npmjs.com/package/libqp) and [quoted-printable](https://www.npmjs.com/package/quoted-printable).

```sh
npm install @portable/quoted-printable
```

```ts
import * as QuotedPrintable from '@portable/quoted-printable';

QuotedPrintable.encode('tere jõgeva'); // 'tere j=C3=B5geva'
new TextDecoder().decode(QuotedPrintable.decode('tere j=C3=B5geva')); // 'tere jõgeva'

const body = file.stream().pipeThrough(new QuotedPrintable.EncoderStream());
const text = response
  .body!.pipeThrough(new QuotedPrintable.DecoderStream())
  .pipeThrough(new TextDecoderStream());
```

## API

| Export                        | Takes                                       | Returns                                                        |
| ----------------------------- | ------------------------------------------- | -------------------------------------------------------------- |
| `encode(input, options?)`     | `Uint8Array` or `string` (encoded as UTF-8) | `string`                                                       |
| `decode(input)`               | `string` (read as UTF-8) or `Uint8Array`    | `Uint8Array`                                                   |
| `new EncoderStream(options?)` | `Uint8Array` or `string` chunks             | a `TransformStream` that emits the encoded text as ASCII bytes |
| `new DecoderStream(options?)` | `string` or `Uint8Array` chunks             | a `TransformStream` that emits the decoded bytes               |

`encode()` keeps line breaks as they are. A lone CR or LF stays as it is unless you pass `binary: true`, which escapes it. For a mail body, convert line endings to CRLF before you encode.

`encode()` escapes `=`, bytes outside printable ASCII, and a space or tab before a line break or at the end of the input. It also escapes a hyphen at the start of a line. No line of the output can then read as a MIME boundary.

`encode()` adds soft line breaks to keep each line within `lineLength`. A soft line break is `=` and CRLF. `encode()` prefers to break after a space or punctuation. It never breaks inside an escape or a UTF-8 sequence.

`decode()` removes soft line breaks, which are `=` before CRLF, LF, or the end of the input. It also removes trailing whitespace on each line, and it decodes `=XX` escapes in either case. It copies anything else as is, including a malformed escape or a raw 8-bit byte, and never throws. For a charset other than UTF-8, pass the bytes to `new TextDecoder(charset)`.

The streams give the same output as the functions, however the input is chunked.

## Options

`encode` and `EncoderStream` take these options.

| Option       | Default | Description                                                                                                                                                                                                |
| ------------ | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lineLength` | `76`    | Longest line, counting the `=` of a soft line break but not the CRLF. An integer of at least 4, or `false` for no soft line breaks. `encode` and `EncoderStream` throw a `RangeError` for any other value. |
| `binary`     | `false` | Escape a CR or LF that isn't part of a CRLF pair, so a transport that rewrites line endings can't change the data.                                                                                         |
| `signal`     | none    | `EncoderStream` and `DecoderStream` only. Aborting errors the stream with `signal.reason` and cancels the source piped into it.                                                                            |

`decode` takes no options. `DecoderStream` takes only `signal`.

## Why use this over libqp and quoted-printable

The output matches libqp 3.0.1 byte for byte, with web streams instead of Node streams. libqp 2.x and quoted-printable still have the bugs below, which libqp 3 fixed.

Encoding 512 KB of text was about 1.2× faster than libqp 3.0.1 and 3× faster than quoted-printable. Decoding 256 KB of random bytes was about 3× faster than libqp.

`encode` escapes a hyphen at the start of a line. libqp before 2.1.3 could start a line with `--`. The libqp 2.x `Encoder` missed a hyphen after a lone CR.

`EncoderStream` output doesn't depend on chunking. A soft line break never splits a UTF-8 sequence. Versions of libqp before 3.0.0 got both wrong, and quoted-printable still splits UTF-8 sequences.

`decode` removes all trailing whitespace on a line, in linear time. As [quoted-printable #8](https://github.com/mathiasbynens/quoted-printable/issues/8) reports, quoted-printable removes one character. Versions of libqp before 2.1.3 took quadratic time.

`encode` takes a `Uint8Array` and text above U+00FF. As [quoted-printable #4](https://github.com/mathiasbynens/quoted-printable/issues/4) reports, quoted-printable takes neither and throws a `RangeError` on that text.

Differences to check when you switch:

- `encode` breaks lines at 76 characters by default. libqp's `encode` doesn't break lines. To match it, pass `lineLength: false`.
- libqp's `wrap` has no equivalent. Set `lineLength` when you encode.
- `lineLength` must be `false` or an integer of at least 4. libqp treats 0, `NaN`, and non-numbers as 76. It raises anything below 4 to 4.
- `decode` reads a string as UTF-8 and returns a `Uint8Array`, not a `Buffer`.
- libqp reads each character's low byte. To decode raw 8-bit data, pass a `Uint8Array`.
- `EncoderStream` doesn't count `inputBytes` and `outputBytes` as libqp's `Encoder` does.
- quoted-printable escapes every CR and LF and keeps lines within 75 characters. `encode` keeps line breaks and allows 76. It escapes a lone CR or LF only with `binary: true`.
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
