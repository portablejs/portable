# @portable/errors

The error classes that every `@portable/*` package extends, and `is`, which checks an error's kind even when two copies of a package are installed. Runs in browsers, Cloudflare Workers, Node 24+, Bun, and Deno.

Replaces hand-written `class XError extends Error` classes and `instanceof` checks.

```sh
npm install @portable/errors
```

```ts
import * as Errors from '@portable/errors';

try {
  const body = await Streams.toBytes(request.body!.pipeThrough(Streams.limitBytes(1_000_000)));
  const image = await Compress.decode(body, { maxBytes: 10_000_000 });
} catch (error) {
  if (Errors.is(error, 'MaxBytes')) {
    return new Response(`Over ${error.maxBytes} bytes`, { status: 413 });
  }
  throw error;
}
```

`Errors.is(error, 'MaxBytes')` matches both `Streams.MaxBytesError` and `Compress.MaxBytesError`, from any copy of either package.

## Why not `instanceof`

If your app and one of its dependencies need different versions of a package, npm installs two copies, and an error from one copy fails `instanceof` against the class from the other. This is more likely with `@portable/*` packages, because they depend on each other at exact versions.

Each error stores the `kind` of its class and of every parent class under `Symbol.for('portable.error')`, which is the same symbol in every copy. `JSON.stringify` and `Object.keys` skip it. The classes define `static [Symbol.hasInstance]` to read it, so `instanceof` works across copies too:

```ts
error instanceof Errors.MaxBytesError; // any package's MaxBytesError, from any copy
error instanceof Compress.MaxBytesError; // only compress's, from any copy of compress
error instanceof Errors.BaseError; // any @portable/* error, from any copy
```

## API

<<<<<<< HEAD
| Export | Does | Fields |
| --- | --- | --- |
| `is(error, kind)` | Whether `error` is a `@portable/*` error of `kind`, and narrows its type. `kind` is `'InvalidInput'`, `'Truncated'`, `'Unsupported'`, `'MaxBytes'`, `'MaxLength'`, or `'Response'`. | |
| `BaseError` | The base class. A subclass sets `static override readonly kind`, and the constructor copies it to `name`. Constructed as `new BaseError(message?, { cause })`, like `Error`. | `name`, `message`, and `cause` |
| `InvalidInputError` | The main input of a function is malformed, such as bytes that don't decode or a header that doesn't parse. `new InvalidInputError(message?, { offset, cause })`. | `offset`: where the parser found the problem, or `undefined` |
| `TruncatedError` | Input ended before a value was complete. `new TruncatedError(message?, { offset, cause })`. | `offset`: how much input arrived, in bytes or characters as the throwing package documents, or `undefined` |
| `UnsupportedError` | The input is valid, but the package doesn't handle it. `new UnsupportedError(message?, { cause })`. | |
| `MaxBytesError` | Input or output exceeded a `maxBytes` option. `new MaxBytesError({ maxBytes, message, cause })`. The default message is `` `Exceeded maxBytes of ${maxBytes}.` ``. | `maxBytes` |
| `MaxLengthError` | Text exceeded a `maxLength` option. `new MaxLengthError({ maxLength, message, cause })`. The default message is `` `Exceeded maxLength of ${maxLength}.` ``. | `maxLength` |
| `ResponseError` | The package can't use the status or body of a server's response. `new ResponseError({ response, body, message, cause })`. The default message is `` `${response.url} answered ${response.status}.` ``. A `Response` you construct yourself has an empty `url`, so pass `message` for it. | `response`; `body`; and `status`, which reads `response.status` |
=======
| Export              | Does                                                                                                                                                                                                                                                                                     | Fields                                                                                                     |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `is(error, kind)`   | Whether `error` is a `@portable/*` error of `kind`, and narrows its type. `kind` is `'InvalidInput'`, `'Truncated'`, `'Unsupported'`, `'MaxBytes'`, `'MaxLength'`, or `'Response'`.                                                                                                      |                                                                                                            |
| `BaseError`         | The base class. A subclass sets `static override readonly kind`, and the constructor copies it to `name`. Constructed as `new BaseError(message?, { cause })`, like `Error`.                                                                                                             | `name`, `message`, and `cause`                                                                             |
| `InvalidInputError` | The main input of a function is malformed, such as bytes that don't decode or a header that doesn't parse. `new InvalidInputError(message?, { offset, cause })`.                                                                                                                         | `offset`: where the parser found the problem, or `undefined`                                               |
| `TruncatedError`    | Input ended before a value was complete. `new TruncatedError(message?, { offset, cause })`.                                                                                                                                                                                              | `offset`: how much input arrived, in bytes or characters as the throwing package documents, or `undefined` |
| `UnsupportedError`  | The input is valid, but the package doesn't handle it. `new UnsupportedError(message?, { cause })`.                                                                                                                                                                                      |                                                                                                            |
| `MaxBytesError`     | Input or output exceeded a `maxBytes` option. `new MaxBytesError({ maxBytes, message, cause })`. The default message is `` `Exceeded maxBytes of ${maxBytes}.` ``.                                                                                                                       | `maxBytes`                                                                                                 |
| `MaxLengthError`    | Text exceeded a `maxLength` option. `new MaxLengthError({ maxLength, message, cause })`. The default message is `` `Exceeded maxLength of ${maxLength}.` ``.                                                                                                                             | `maxLength`                                                                                                |
| `ResponseError`     | The package can't use the status or body of a server's response. `new ResponseError({ response, body, message, cause })`. The default message is `` `${response.url} answered ${response.status}.` ``. A `Response` you construct yourself has an empty `url`, so pass `message` for it. | `response`; `body`; and `status`, which reads `response.status`                                            |
>>>>>>> origin/main

Each `@portable/*` package throws subclasses of these classes:

```ts
export class MaxBytesError extends Errors.MaxBytesError {
  static override readonly kind: string = 'Compress.MaxBytesError';
}
```

<<<<<<< HEAD
Set a `kind` on each subclass, namespaced by package. `instanceof` and `is` compare `kind` strings, so two classes with the same `kind` match each other's errors, and a subclass without its own `kind` matches every error of its parent's kind.
=======
A subclass must set its own `kind`, namespaced by package, such as `'Compress.MaxBytesError'`. `instanceof` and `is` compare these strings, so two classes with the same `kind` match each other's errors. A subclass without its own `kind` inherits its parent's, so `instanceof` against the subclass matches every error of the parent's kind.
>>>>>>> origin/main

## Types

| Type                                                                                                                              | Description                                   |
| --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `Kinds`                                                                                                                           | Maps each kind accepted by `is` to its class. |
| `InvalidInputError.Options`, `TruncatedError.Options`, `MaxBytesError.Options`, `MaxLengthError.Options`, `ResponseError.Options` | The constructor options.                      |

## Why use this over a hand-written error class

- `instanceof` and `is` give the same answer when two copies of a package are installed.
- `Errors.is(error, 'MaxBytes')` matches an exceeded size limit from streams, compress, exif, or any other package.
- `ResponseError` keeps the whole `Response`, so you can read `Retry-After` and other headers.
