# @portable/exif

Reads EXIF metadata from photos, and removes it without re-encoding the image. It reads JPEG, TIFF, PNG, WebP, HEIC, and AVIF files, and removes EXIF and XMP from all of them except TIFF. Runs in browsers, Cloudflare Workers, Node 24+, Bun, and Deno.

Replaces [exif-parser](https://www.npmjs.com/package/exif-parser).

```sh
npm install @portable/exif
```

```ts
import * as Exif from '@portable/exif';

const response = await fetch('https://example.com/photo.jpg', {
  headers: { range: 'bytes=0-65535' },
});
const exif = Exif.parse(new Uint8Array(await response.arrayBuffer()));

exif.ifd0.Make; // 'Apple'
exif.exif.DateTimeOriginal; // '2019:10:20 18:34:30'
exif.latitude; // 38.046641666666666
exif.imageSize; // { width: 4032, height: 3024 }
exif.thumbnail?.bytes; // Uint8Array of the embedded JPEG thumbnail
```

The input can be the whole file or its start. In a JPEG, the EXIF data is in the first 64 KB, but `imageSize` can be missing if the frame header comes later. PNG, WebP, and many TIFF files store EXIF after the image data. For those, pass the whole file or use `parseStream`.

If a tag's values lie past the end of the input, the tag is left out. If the thumbnail does, `thumbnail.bytes` is `undefined`.

## `Exif.parse(bytes)`

Takes raw EXIF data or a JPEG, TIFF, PNG, WebP, or HEIF file such as HEIC or AVIF. Raw EXIF data starts with `Exif\0\0` or a TIFF header. It reads the PNG `eXIf` chunk, the WebP `EXIF` chunk, and the HEIF `Exif` item. Returns:

| Property                | Type                                     | Description                                                                                                                                                                                                                          |
| ----------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ifd0`                  | `Tags`                                   | Main image tags, such as `Make`, `Model`, `Orientation`, `ModifyDate`.                                                                                                                                                               |
| `exif`                  | `Tags`                                   | Exif IFD tags, such as `DateTimeOriginal`, `ExposureTime`, `ISO`, `LensModel`.                                                                                                                                                       |
| `gps`                   | `Tags`                                   | GPS IFD tags, such as `GPSLatitude` and `GPSLatitudeRef`.                                                                                                                                                                            |
| `interop`               | `Tags`                                   | Interoperability IFD tags.                                                                                                                                                                                                           |
| `ifd1`                  | `Tags`                                   | Thumbnail tags.                                                                                                                                                                                                                      |
| `latitude`, `longitude` | `number \| undefined`                    | Decimal degrees, negative for south and west. Set when both coordinates are present.                                                                                                                                                 |
| `imageSize`             | `{ width, height } \| undefined`         | Pixel size of the stored image, before any `Orientation` rotation. It is read from the JPEG SOF segment; the TIFF `ImageWidth` and `ImageHeight` tags; PNG `IHDR`; the WebP header; or the HEIF `ispe` property of the primary item. |
| `thumbnail`             | `{ offset, length, bytes } \| undefined` | The JPEG thumbnail that IFD1 points to, set when its `ThumbnailOffset` and `ThumbnailLength` tags are both positive. `offset` and `length` are its position and size in bytes in the input. `bytes` is a view into the input.        |

`parse` returns an empty object for a missing IFD. Tags use [ExifTool's names](https://exiftool.org/TagNames/EXIF.html), or the id, such as `'0xC4A5'`, for a tag without a name. If an IFD holds a tag twice, the first is kept.

`parse` leaves out the pointer tags to the Exif, GPS, and interoperability IFDs.

Values have these types:

| EXIF type                                            | Value                                                                                                                          |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| ASCII                                                | `string`, decoded as UTF-8 and cut at the first NUL.                                                                           |
| BYTE, SHORT, LONG, their signed forms, FLOAT, DOUBLE | `number` for one value, `number[]` for more.                                                                                   |
| RATIONAL, SRATIONAL                                  | The same, with each fraction divided: `ExposureTime` is `0.004`, not `[1, 250]`. A zero denominator gives `NaN` or `Infinity`. |
| UNDEFINED                                            | `Uint8Array`, a view into the input.                                                                                           |

Dates stay strings, such as `'2019:10:20 18:34:30'`, because EXIF dates have no time zone. Use `Exif.parseDate` to get a `Date`.

### Errors

| Error                    | When                                                                                                                              |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `Exif.UnsupportedError`  | The input is none of the formats above.                                                                                           |
| `Exif.InvalidInputError` | The TIFF header is malformed: no `II` or `MM` byte order mark, a magic number other than 42, or an IFD0 offset inside the header. |
| `Exif.TruncatedError`    | TIFF or raw EXIF input is shorter than its 8-byte header.                                                                         |

`parse` doesn't throw for a broken IFD. It skips a tag if its type is unknown or its values point outside the data, and returns the other tags. It also skips every tag after the decoded values add up to more than twice the size of the TIFF data. That only happens when tags point at the same bytes. Without the limit, a 32 KB file whose tags all point at one value would decode to about 250 MB of numbers. If the EXIF data starts past the end of the input, `parse` returns empty IFDs.

## `Exif.parseStream(stream, options?)`

Reads a `ReadableStream<Uint8Array>`, such as a `fetch` body or `File.stream()`, until it has the metadata, then cancels it. Returns what `parse` returns for the whole file.

```ts
const response = await fetch('https://example.com/photo.jpg');
const exif = await Exif.parseStream(response.body!);
```

How far it reads depends on the format:

| Format         | Stops after                                                                                                                                                      | Bytes held in memory                                                                                                                                                       |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| JPEG           | The Exif APP1 segment and the frame header, or the first start-of-scan marker if there is no EXIF. That is the first 30 KB of the 329 KB `starfish.jpg` fixture. | The APP1 segment, at most 64 KB.                                                                                                                                           |
| PNG            | The `eXIf` chunk. It may come after the image data, so a PNG without EXIF is read to `IEND`.                                                                     | The `eXIf` chunk. Other chunks are skipped.                                                                                                                                |
| WebP           | The `EXIF` chunk and the size. The `EXIF` chunk usually follows the image data, so most WebP files are read to the end.                                          | The `EXIF` chunk. Other chunks are skipped.                                                                                                                                |
| HEIC, AVIF     | The `Exif` item that the `meta` box locates.                                                                                                                     | Everything before the end of `meta`, then the `Exif` item. If `mdat` comes before `meta`, that includes the whole `mdat`.                                                  |
| TIFF, raw EXIF | The last IFD or thumbnail byte that the IFDs reference. Many TIFF writers put IFD0 after the image strips, so expect to read the whole file.                     | Everything read. `parseStream` rejects with `Exif.MaxBytesError` for a TIFF larger than `maxBytes` with IFD0 at the end, so raise `maxBytes` for large scans or raw files. |

| Option     | Default             | Description                                                                                                                                          |
| ---------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `maxBytes` | `16777216` (16 MiB) | The most bytes of the stream that `parseStream` holds in memory at once. Skipped bytes don't count. A negative or `NaN` value throws a `RangeError`. |
| `signal`   | none                | An `AbortSignal`. Aborting rejects with `signal.reason` and cancels the stream.                                                                      |

Besides the errors `parse` throws, `parseStream` rejects with `Exif.MaxBytesError`, whose `maxBytes` holds the limit, when it would need to hold more than `maxBytes` bytes. Errors from the stream are passed on unchanged.

## `Exif.strip(bytes, options?)` and `Exif.StripStream`

Remove the EXIF and XMP metadata from a JPEG, PNG, WebP, HEIC, or AVIF file without re-encoding it. The image data is copied byte for byte. `strip` takes and returns a `Uint8Array`. `StripStream` is a `TransformStream` that does the same to a stream. With it, you can store a stripped upload and read its EXIF from the same body:

```ts
const [stored, inspected] = request.body!.tee();
const [, exif] = await Promise.all([
  bucket.put(key, stored.pipeThrough(new Exif.StripStream())),
  Exif.parseStream(inspected),
]);
```

What is removed:

| Format     | Removed                                                                                                                                                                | Kept by default                                       |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| JPEG       | APP1 `Exif` and XMP segments (including extended XMP), and every APP13 segment, which holds Photoshop's IPTC data.                                                     | APP2 `ICC_PROFILE` segments, and every other segment. |
| PNG        | `eXIf`, and `tEXt`, `zTXt`, and `iTXt` chunks with the keyword `XML:com.adobe.xmp` or ImageMagick's `Raw profile type exif`, `APP1`, `xmp`, and `iptc`.                | `iCCP`, and every other text chunk.                   |
| WebP       | `EXIF` and `XMP ` chunks. The RIFF size and the `VP8X` flags are updated to match.                                                                                     | `ICCP`.                                               |
| HEIC, AVIF | `Exif` items, and `mime` items of type `application/rdf+xml` (XMP), from `iinf`, `iloc`, `iref`, and `ipma`. Their data in `mdat` or `idat` is overwritten with zeros. | Every item property, including `colr` and `irot`.     |

| Option             | Default | Description                                                                                                                                                                                                                                                               |
| ------------------ | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `keepOrientation`  | `true`  | If the original has an `Orientation` from 2 to 8, write an EXIF block with only that tag in place of the original block, so that viewers and resizers still rotate the image. HEIC and AVIF files store their rotation in an `irot` property, which `strip` always keeps. |
| `keepColorProfile` | `true`  | Keep the ICC profile. `strip` keeps the `colr` property of a HEIC or AVIF file either way.                                                                                                                                                                                |
| `signal`           | none    | `StripStream` only. Aborting errors the stream with `signal.reason`.                                                                                                                                                                                                      |

`StripStream` writes a JPEG or PNG as it arrives and holds at most one metadata segment or chunk. It holds a whole WebP file before writing it, because the RIFF size and the `VP8X` flags at the start of the file depend on the `EXIF` chunk, which usually comes last. For a HEIC or AVIF file, it holds the bytes up to the end of the `meta` box. In an iPhone photo, `meta` ends within the first few kilobytes. If `mdat` comes before `meta`, `StripStream` holds the whole `mdat` too. Pipe an untrusted upload through `Streams.limitBytes` from [@portable/streams](https://portablejs.com/packages/streams) first, because `StripStream` has no size limit.

A stripped HEIC or AVIF file has the same length as the original. Because `iloc` stores the byte offset of every item, `strip` keeps every byte outside `meta` at its offset. It writes the smaller `meta` box and fills the bytes that `meta` no longer uses with a `free` box. Then it overwrites the data of the removed items with zeros.

`strip` copies everything in a JPEG from the first start-of-scan marker on unchanged. It strips a truncated file as far as it goes.

`strip` throws `Exif.UnsupportedError` for TIFF files and raw EXIF data. It also throws it for a HEIC or AVIF file if an `Exif` or XMP item shares bytes with another item or is inside the `meta` box. It throws it too if such an item has an extent of length 0, or is built from other items with construction method 2. In each of those cases, overwriting the item's data would also change another item or the `meta` box.

`strip` throws `Exif.InvalidInputError` if a JPEG has bytes other than a marker between its segments, or a segment length below 2. It also throws it if a HEIC or AVIF file has no `meta` box, or if a box in `meta` is too short for its fields. If a HEIC or AVIF file ends inside its `ftyp` or `meta` box, `strip` throws `Exif.TruncatedError`. `StripStream` errors the stream with the same errors.

## `Exif.parseDate(value, options?)`

Parses `'YYYY:MM:DD HH:MM:SS'`, with optional fractional seconds, or ISO 8601 such as `'2004-09-04T23:39:06-08:00'`, into a `Date`. Returns `undefined` for anything else, including a missing tag, a non-string, and the `'0000:00:00 00:00:00'` that cameras write when their clock is unset.

| Option   | Default | Description                                                                                                                                                                                                       |
| -------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `offset` | none    | UTC offset such as `'+02:00'`, used when `value` has none. Pass the matching `OffsetTimeOriginal`, `OffsetTimeDigitized`, or `OffsetTime` tag as it is. A missing tag or a value that isn't an offset is ignored. |

If you pass no offset, `parseDate` reads the date as UTC. The `getUTC*` methods then return the time the camera recorded.

```ts
const { exif } = Exif.parse(bytes);
const taken = Exif.parseDate(exif.DateTimeOriginal, { offset: exif.OffsetTimeOriginal });
```

## Types

| Type            | Description                                                                                                                             |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `Exif.Metadata` | What `parse` and `parseStream` return. Every IFD is an object, empty when the file doesn't have it.                                     |
| `Exif.Tags`     | One IFD, keyed by tag name.                                                                                                             |
| `Exif.TagValue` | A tag value: a string for ASCII tags; a number or `number[]` for numeric tags; and a `Uint8Array` view of the input for UNDEFINED tags. |

## Why use this over exif-parser

exif-parser reads only JPEG. This package also reads TIFF, PNG, WebP, HEIC, and AVIF.

- Parsing a phone JPEG was about 3× faster than exif-parser and 11× faster than exifr.
- `parse` skips bad tags and returns the rest. exif-parser throws a `RangeError` if an IFD runs past the buffer (#29). It throws `Invalid format: 0` for an unknown tag type (#17).
- Tags are grouped by IFD. exif-parser can report the thumbnail's `Orientation` as the image's (#30).
- A coordinate without its `GPSLatitudeRef` or `GPSLongitudeRef` stays positive. exif-parser negates it (#36, #37). SSHORT and SLONG values are signed.
- `parseDate` applies the `OffsetTime*` tag you pass to the date string. exif-parser converts the camera's local time to seconds as if it were UTC (#14, #23, #40).
- `parse` returns Exif IFD tags such as `DateTimeOriginal` in `exif`. exif-parser returns them in its interop section.
- exif-parser converts `GPSLatitude` and `GPSLongitude` to decimal degrees. `parse` keeps the stored degrees, minutes, and seconds in those tags and returns decimal degrees in `latitude` and `longitude`.
- exif-parser leaves out binary tags unless you call `enableBinaryFields(true)`. `parse` always returns them, as `Uint8Array` views of the input.
- exif-parser's `enableTagNames(false)`, `enableSimpleValues(false)`, `enableImageSize(false)`, `enableReturnTags(false)`, and `enablePointers(true)` have no equivalent.

<!-- bench:start -->
<table>
<thead><tr><th align="left">Library</th><th align="right">Ops/s</th><th align="left">Relative</th><th></th></tr></thead>
<tbody>
<tr><th colspan="4" align="left">Parse a 329 KB phone JPEG</th></tr>
<tr><td>@portable/exif</td><td align="right">203,000</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>exif-reader</td><td align="right">80,400</td><td>2.5× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="63" height="12" alt="" /></td></tr>
<tr><td>exif-parser</td><td align="right">61,500</td><td>3.3× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="48" height="12" alt="" /></td></tr>
<tr><td>exifr</td><td align="right">18,000</td><td>11× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="14" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Parse a phone JPEG from a stream</th></tr>
<tr><td>@portable/exif</td><td align="right">36,700</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
</tbody>
</table>

Operations per second from `pnpm bench`, higher is better, in Node 24.22.0, on Intel(R) Xeon(R) Processor @ 2.10GHz (4 cores). Each benchmark lists only the libraries that can do the same work, fastest first. The relative speed compares each library with @portable/exif, and the bars are scaled to the fastest library.

| Library        | Version | Minified and gzipped | Runtime dependencies | Node built-ins | TypeScript types |
| -------------- | ------- | -------------------: | -------------------: | -------------- | ---------------- |
| @portable/exif | –       |               8.0 kB |                    3 | none           | included         |
| exif-parser    | 0.1.12  |               7.8 kB |                    0 | none           | none             |
| exif-reader    | 2.0.3   |               4.7 kB |                    0 | none           | included         |
| exifr          | 7.1.3   |                27 kB |                    0 | `Buffer`       | included         |

Sizes cover the imports in the usage example, or the equivalent imports of each library, bundled for the browser by `scripts/bundle-size.ts`. Runtime dependencies count every package installed with the published package. A library that uses Node built-ins needs polyfills in a browser and the `nodejs_compat` flag in Cloudflare Workers.
<!-- bench:end -->
