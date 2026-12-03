import { assertUint8Array, crc32, toBufferSource } from '@portable/bytes/internal';
import { adler32, assertTrailer, needsTrailerCheck } from './adler32.js';
import { assertMaxBytes, concat } from './bytes.js';
import { InvalidInputError, MaxBytesError, TruncatedError, classify } from './errors.js';
import { assertHeader, checksTrailerAtClose, rawHeader, trailer, trailerCheck } from './gzip.js';

/** A format that `CompressionStream` and `DecompressionStream` support: gzip (RFC 1952), zlib (RFC 1950), or raw deflate (RFC 1951). */
export type Format = 'gzip' | 'deflate' | 'deflate-raw';

export declare namespace encode {
  type Options = {
    /** The compressed format: `'gzip'`, `'deflate'` (zlib), or `'deflate-raw'`. @default 'gzip' */
    format?: Format | undefined;
    /** Rejects with `signal.reason` when aborted, and stops the compression stream. */
    signal?: AbortSignal | undefined;
  };
}

/**
 * Compresses bytes or UTF-8 text with `CompressionStream`.
 *
 * @example
 * ```ts
 * import * as Compress from '@portable/compress';
 *
 * const gzipped = await Compress.encode('hello world');
 * const zlib = await Compress.encode(bytes, { format: 'deflate' });
 * ```
 */
export async function encode(
  data: Uint8Array | string,
  options: encode.Options = {},
): Promise<Uint8Array<ArrayBuffer>> {
  const { format = 'gzip', signal } = options;
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : assertUint8Array(data);
  const chunks: Uint8Array[] = [];
  await run(bytes, new CompressionStream(format), (chunk) => chunks.push(chunk), signal);
  return concat(chunks);
}

export declare namespace decode {
  type Options = {
    /** The compressed format: `'gzip'`, `'deflate'` (zlib), or `'deflate-raw'`. @default 'gzip' */
    format?: Format | undefined;
    /** Fail with `MaxBytesError` once the output grows past this many bytes. @default Infinity */
    maxBytes?: number | undefined;
    /** Aborting rejects `decode` with `signal.reason` and stops the decompression stream. */
    signal?: AbortSignal | undefined;
  };
}

/**
 * Decompresses bytes with `DecompressionStream`. A gzip file with several members decodes to
 * all of them joined, as `gunzip` does.
 *
 * @example
 * ```ts
 * import * as Compress from '@portable/compress';
 *
 * const response = await fetch('https://example.com/data.json.gz');
 * const bytes = await Compress.decode(await response.bytes(), { maxBytes: 100_000_000 });
 * ```
 */
export async function decode(
  data: Uint8Array,
  options: decode.Options = {},
): Promise<Uint8Array<ArrayBuffer>> {
  const { format = 'gzip', maxBytes = Infinity, signal } = options;
  assertUint8Array(data);
  assertMaxBytes(maxBytes);
  if (format === 'gzip') {
    assertHeader(data, 0);
  }
  const chunks: Uint8Array[] = [];
  let length = 0;
  const decodeAll = async (input: Uint8Array) => {
    try {
      await run(
        input,
        new DecompressionStream(format),
        (chunk) => {
          length += chunk.byteLength;
          if (length > maxBytes) {
            throw new MaxBytesError({ maxBytes });
          }
          chunks.push(chunk);
        },
        signal,
      );
    } catch (error) {
      if (format === 'gzip' && error instanceof TruncatedError && (await checksTrailerAtClose())) {
        const check = trailerCheck();
        check.write(input);
        if (await check.isInvalid()) {
          throw new InvalidInputError('Compressed input is invalid.', { cause: error.cause });
        }
      }
      throw error;
    }
  };

  let firstError: unknown;
  try {
    await decodeAll(data);
    if (format !== 'gzip' && (await needsTrailerCheck())) {
      if (format === 'deflate') {
        assertTrailer(
          data,
          chunks.reduce((checksum, chunk) => adler32(chunk, checksum), 1),
        );
      } else {
        await assertRawEnd(data, chunks, signal);
      }
    }
    return concat(chunks);
  } catch (error) {
    if (format !== 'gzip' || error instanceof MaxBytesError || signal?.aborted) {
      throw error;
    }
    firstError = error;
  }

  // DecompressionStream rejects anything after the first gzip member. Members start with
  // 1f 8b 08. If another member follows, the current member ends where one of those sequences
  // starts. If a decoded prefix ends before the member's end, decoding fails with TruncatedError.
  // If it runs past the end, decoding fails with InvalidInputError. memberEnd uses these two
  // errors to binary search the positions. Trying each position in turn would take quadratic time
  // when the member's data contains 1f 8b 08 many times.
  chunks.length = 0;
  length = 0;
  const memberEnd = async (offset: number): Promise<number> => {
    const ends: number[] = [];
    const end = (index: number): number => {
      while (ends.length <= index) {
        const next = nextMember(data, ends.length === 0 ? offset + 18 : ends.at(-1)! + 1);
        if (next === -1) {
          return -1;
        }
        ends.push(next);
      }
      return ends[index]!;
    };
    const attempt = async (end: number): Promise<'before' | 'at' | 'after'> => {
      const before = chunks.length;
      try {
        await decodeAll(data.subarray(offset, end));
        return 'at';
      } catch (error) {
        if (error instanceof MaxBytesError || signal?.aborted) {
          throw error;
        }
        for (const chunk of chunks.splice(before)) {
          length -= chunk.byteLength;
        }
        return error instanceof TruncatedError ? 'before' : 'after';
      }
    };
    let low = 0;
    let high = -1;
    for (let index = 0; high === -1; index = index * 2 + 1) {
      const position = end(index);
      if (position === -1) {
        high = ends.length;
      } else {
        const result = await attempt(position);
        if (result === 'at') {
          return position;
        }
        if (result === 'before') {
          low = index + 1;
        } else {
          high = index;
        }
      }
    }
    while (low < high) {
      const index = (low + high) >>> 1;
      const result = await attempt(ends[index]!);
      if (result === 'at') {
        return ends[index]!;
      }
      if (result === 'before') {
        low = index + 1;
      } else {
        high = index;
      }
    }
    return -1;
  };

  let offset = 0;
  for (let end = await memberEnd(0); end !== -1; end = await memberEnd(offset)) {
    offset = end;
  }
  if (offset === 0) {
    throw firstError;
  }
  await decodeAll(data.subarray(offset));
  return concat(chunks);
}

/**
 * Throws `TruncatedError` if the raw deflate stream in `data` is cut short. `decode` calls it only
 * on runtimes whose `DecompressionStream('deflate-raw')` returns partial output for a cut-short
 * stream instead of failing. Deno's gzip decoder does notice a cut-short deflate stream, so this
 * decodes `data` again inside a gzip member whose trailer holds the CRC-32 and length of `output`.
 */
async function assertRawEnd(
  data: Uint8Array,
  output: readonly Uint8Array[],
  signal: AbortSignal | undefined,
): Promise<void> {
  const crc = output.reduce((sum, chunk) => crc32(chunk, sum), 0);
  const length = output.reduce((sum, chunk) => sum + chunk.byteLength, 0);
  const member = concat([rawHeader, data, trailer(crc, length)]);
  try {
    await run(member, new DecompressionStream('gzip'), () => {}, signal);
  } catch (error) {
    signal?.throwIfAborted();
    throw new TruncatedError('Compressed input ended early.', { cause: error });
  }
}

function nextMember(data: Uint8Array, from: number): number {
  for (let i = from; i + 2 < data.length; i++) {
    if (data[i] === 0x1f && data[i + 1] === 0x8b && data[i + 2] === 0x08) {
      return i;
    }
  }
  return -1;
}

async function run(
  data: Uint8Array,
  stream: ReadableWritablePair<Uint8Array<ArrayBuffer>, BufferSource>,
  onChunk: (chunk: Uint8Array<ArrayBuffer>) => void,
  signal: AbortSignal | undefined,
): Promise<void> {
  signal?.throwIfAborted();
  const writer = stream.writable.getWriter();
  let closing = false;
  writer
    .write(toBufferSource(data))
    .then(() => {
      closing = true;
      return writer.close();
    })
    .catch(() => {});
  const reader = stream.readable.getReader();
  const onAbort = () => {
    reader.cancel(signal!.reason).catch(() => {});
    writer.abort(signal!.reason).catch(() => {});
  };
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    for (;;) {
      let result: ReadableStreamReadResult<Uint8Array<ArrayBuffer>>;
      try {
        result = await reader.read();
      } catch (error) {
        signal?.throwIfAborted();
        throw classify(error, closing);
      }
      signal?.throwIfAborted();
      if (result.done) {
        return;
      }
      try {
        onChunk(result.value);
      } catch (error) {
        await reader.cancel(error).catch(() => {});
        throw error;
      }
    }
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
}
