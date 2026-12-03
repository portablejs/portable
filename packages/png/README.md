# @portable/png

Decodes PNG files to RGBA pixels and encodes pixels back to PNG. It uses the platform's `CompressionStream` and `DecompressionStream` for zlib instead of Node's zlib module. Runs in browsers, Cloudflare Workers, Node 24+, Bun, and Deno.

Replaces [pngjs](https://www.npmjs.com/package/pngjs).

```sh
npm install @portable/png
```

```ts
import * as Png from '@portable/png';

const response = await fetch('https://example.com/photo.png');
const { width, height, data } = await Png.decode(await response.bytes());

for (let i = 0; i < data.length; i += 4) {
  data[i] = 255 - data[i]!;
} // invert red
const bytes = await Png.encode({ width, height, data });
```

`decode` reads every PNG color type, with or without alpha, at bit depths 1, 2, 4, 8, and 16. It also reads Adam7 interlacing and `tRNS` transparency. The result is always 8-bit RGBA. `decode` rounds 16-bit samples to 8 bits and scales lower depths up, so a 1-bit white becomes 255.

Gamma is reported but not applied. For an animated PNG, `decode` returns the default image stored in `IDAT` and ignores the other frames.

## Sync or async

`decode` and `encode` are async because `CompressionStream` and `DecompressionStream` are. `decodeSync` and `encodeSync` run synchronously with a zlib function you pass:

```ts
import * as Png from '@portable/png';
import { unzlibSync, zlibSync } from 'fflate';

const image = Png.decodeSync(bytes, { inflate: unzlibSync });
const png = Png.encodeSync(image, { deflate: (raw) => zlibSync(raw, { level: 9 }) });
```

The functions must use the zlib format from RFC 1950, not raw deflate. In Node, you can also pass `inflateSync` and `deflateSync` from `node:zlib`.

## API

### `decode(bytes: Uint8Array, options?): Promise<Decoded>`

### `decodeSync(bytes: Uint8Array, options): Decoded`

| Option      | Default                          | Description                                                                                                                                                                                                      |
| ----------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `inflate`   | `DecompressionStream('deflate')` | Decompresses zlib data. Required for `decodeSync`. `decode` also accepts an async function.                                                                                                                      |
| `checkCrc`  | `true`                           | Verify each chunk's CRC. The inflate function always verifies the zlib checksum.                                                                                                                                 |
| `maxPixels` | `Infinity`                       | Most pixels (`width * height`) to decode. For a larger image, `decode` throws `MaxPixelsError` as soon as it reads `IHDR`, before it decompresses or allocates anything. Set it when you decode untrusted files. |
| `signal`    | none                             | `decode` only. Aborting rejects with `signal.reason` and stops the default decompression. A custom `inflate` isn't interrupted, and `decode` rejects after it returns.                                           |

`Decoded` is a plain object:

| Field             | Description                                                                           |
| ----------------- | ------------------------------------------------------------------------------------- |
| `width`, `height` | Pixels.                                                                               |
| `data`            | `Uint8Array` of 8-bit RGBA, four bytes per pixel, row by row from the top left.       |
| `depth`           | The file's bit depth: 1, 2, 4, 8, or 16.                                              |
| `colorType`       | The file's color type: 0 grayscale, 2 RGB, 3 palette, 4 grayscale with alpha, 6 RGBA. |
| `interlace`       | Whether the file is Adam7 interlaced.                                                 |
| `alpha`           | Whether the file has an alpha channel or a `tRNS` chunk.                              |
| `gamma`           | The `gAMA` value, such as `0.45455`, or `undefined`.                                  |

Bytes after `IEND` are ignored. `decode` skips every ancillary chunk except `tRNS` and `gAMA`, including `iCCP`, `sRGB`, `pHYs`, and text chunks. It doesn't apply or report a color profile.

### `encode(image: RgbaImage, options?): Promise<Uint8Array>`

### `encodeSync(image: RgbaImage, options): Uint8Array`

`image` is `{ width, height, data, gamma? }`, where `data` is 8-bit RGBA in a `Uint8Array` or `Uint8ClampedArray`. You can pass a `Decoded` result or a canvas `ImageData` as is. If `gamma` is set and isn't 0, it is written to a `gAMA` chunk.

| Option       | Default                               | Description                                                                                                                                                                                                                                         |
| ------------ | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `deflate`    | `CompressionStream('deflate')`        | Compresses to zlib format. Required for `encodeSync`. Pass one to choose a compression level.                                                                                                                                                       |
| `colorType`  | `6`                                   | `0` grayscale, `2` RGB, `4` grayscale with alpha, or `6` RGBA. Gray is the BT.709 luma of each pixel.                                                                                                                                               |
| `background` | `{ red: 255, green: 255, blue: 255 }` | For color types without alpha, the color that semi-transparent pixels are blended onto.                                                                                                                                                             |
| `filter`     | `[0, 1, 2, 3, 4]`                     | One filter for every row (0 none, 1 sub, 2 up, 3 average, 4 Paeth), or a list to choose from for each row. With a list, each row gets the filter whose output has the smallest sum of absolute values. Each byte is read as signed, as libpng does. |
| `signal`     | none                                  | `encode` only. Aborting rejects with `signal.reason` and stops the default compression. A custom `deflate` isn't interrupted, and `encode` rejects after it returns.                                                                                |

The encoder writes 8-bit, non-interlaced files with `IHDR`, `gAMA` if `gamma` is set, one `IDAT`, and `IEND`. It writes no other chunks. If you re-encode a decoded file, you lose its palette, `tRNS` chunk, color profile, and text chunks.

### Errors

| Error               | Thrown when                                                                                                                                                                                                                                                                                                       |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TruncatedError`    | The file ends before `IEND` or inside a chunk, or holds less image data than its header describes.                                                                                                                                                                                                                |
| `InvalidInputError` | The input is malformed: a bad signature, a CRC mismatch, an invalid header, a bad filter type, a palette index out of range, or zlib data that fails to decompress. The zlib error is in `error.cause`. `encode` throws it for `data` of the wrong length or a `width` or `height` that isn't a positive integer. |
| `UnsupportedError`  | The file has an unknown critical chunk, or a compression, filter, or interlace method PNG doesn't define. `encode` throws it for `colorType` 3.                                                                                                                                                                   |
| `MaxPixelsError`    | The image has more pixels than `maxPixels`. The error stores the limit in `maxPixels`.                                                                                                                                                                                                                            |

Their `name`s are `Png.TruncatedError`, `Png.InvalidInputError`, `Png.UnsupportedError`, and `Png.MaxPixelsError`.

`decode` throws a `RangeError` for an invalid `maxPixels`, such as a negative number. `encode` throws a `RangeError` for an invalid `filter`. It throws a `TypeError` if `data` isn't a `Uint8Array` or `Uint8ClampedArray`.

If your `inflate` function throws, `decode` wraps the error in `InvalidInputError`. If your `deflate` function throws, `encode` passes the error on unchanged.

## Types

| Type             | Description                                                                       |
| ---------------- | --------------------------------------------------------------------------------- |
| `Png.ColorType`  | `0 \| 2 \| 3 \| 4 \| 6`: grayscale, RGB, palette, grayscale with alpha, and RGBA. |
| `Png.BitDepth`   | `1 \| 2 \| 4 \| 8 \| 16`, bits per sample, or per palette index for color type 3. |
| `Png.FilterType` | `0 \| 1 \| 2 \| 3 \| 4`: none, sub, up, average, and Paeth.                       |

## Why use this over pngjs

pngjs is built on Node's `zlib` and streams. This package runs in browsers and Workers with no dependencies outside `@portable/*`, because it uses `CompressionStream` and `DecompressionStream`.

- If a header claims more pixels than the data holds, `decode` throws `TruncatedError` before allocating. pngjs sizes its buffer from the header, and a 100000×100000 header with 19 bytes of data made it try to allocate 40 GB.
- Even a valid file can decode to a huge image. A 1-bit 100000×100000 image is about 1.2 MB and decodes to 40 GB. `maxPixels` rejects it from the header, like sharp's `limitInputPixels`. pngjs has no limit.
- In Node, `decodeSync` with `node:zlib` was about 1.3× faster than pngjs, and `decode` about 1.2× slower, because Node's `DecompressionStream` is slow.
- `encode` was about 1.2× faster than pngjs at the same zlib settings, and `encodeSync` with pngjs's defaults about 1.3× faster.
- `decode` throws `InvalidInputError` for a file with no `IDAT`. pngjs's stream parser returns neither an error nor an image.
- Bytes after `IEND` are ignored. pngjs's `PNG.sync.read` throws on them.
- If a pixel matches the `tRNS` color, it gets alpha 0 and keeps its color. pngjs makes it black.
- `encode` computes gray as BT.709 luma. pngjs averages the channels.
- The default encoder uses zlib level 6, as `CompressionStream` does. pngjs uses level 9 with `Z_RLE`, which is faster and makes photos about 17% larger. To choose a level, pass a `deflate` function instead of pngjs's `deflateLevel`.
- `decode` returns `gamma: undefined` when there is no `gAMA` chunk. pngjs sets it to `0`.
- Pixels are always 8-bit RGBA. pngjs's `skipRescale`, `bitDepth: 16`, `inputColorType`, and `inputHasAlpha` have no equivalent. Neither do `bitblt` and `adjustGamma`.

### Performance

<!-- bench:start -->
<table>
<thead><tr><th align="left">Library</th><th align="right">Ops/s</th><th align="left">Relative</th><th></th></tr></thead>
<tbody>
<tr><th colspan="4" align="left">Decode a 1024×1024 PNG</th></tr>
<tr><td>pngjs</td><td align="right">26.7</td><td>1.2× faster</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>@portable/png</td><td align="right">21.5</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="129" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Decode a 1024×1024 PNG with <code>decodeSync</code> and <code>node:zlib</code></th></tr>
<tr><td>@portable/png</td><td align="right">35.9</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>pngjs</td><td align="right">26.7</td><td>1.3× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="119" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Encode a 1024×1024 PNG at zlib level 6</th></tr>
<tr><td>@portable/png</td><td align="right">6.84</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>pngjs</td><td align="right">5.94</td><td>1.2× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="139" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Encode a 1024×1024 PNG at level 9 with <code>Z_RLE</code>, through <code>node:zlib</code></th></tr>
<tr><td>@portable/png</td><td align="right">13.1</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>pngjs</td><td align="right">9.84</td><td>1.3× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="120" height="12" alt="" /></td></tr>
</tbody>
</table>

Operations per second from `pnpm bench`, higher is better, in Node 24.22.0, on Intel(R) Xeon(R) Processor @ 2.10GHz (4 cores). Each benchmark lists only the libraries that can do the same work, fastest first. The relative speed compares each library with @portable/png, and the bars are scaled to the fastest library.

| Library       | Version | Minified and gzipped | Runtime dependencies | Node built-ins                               | TypeScript types |
| ------------- | ------- | -------------------: | -------------------: | -------------------------------------------- | ---------------- |
| @portable/png | –       |               4.9 kB |                    2 | none                                         | included         |
| pngjs         | 7.0.0   |               9.1 kB |                    0 | `assert`, `buffer`, `stream`, `util`, `zlib` | @types/pngjs     |

Sizes cover the imports in the usage example, or the equivalent imports of each library, bundled for the browser by `scripts/bundle-size.ts`. Runtime dependencies count every package installed with the published package. A library that uses Node built-ins needs polyfills in a browser and the `nodejs_compat` flag in Cloudflare Workers.
<!-- bench:end -->
