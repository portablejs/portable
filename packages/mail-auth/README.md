# @portable/mail-auth

Checks SPF, DKIM, DMARC, and ARC on a received message in one call. It writes the results as an Authentication-Results header field, and it can also ARC-seal the message. Runs in browsers, Cloudflare Workers, Node 24+, Bun, and Deno.

Replaces `authenticate` from [mailauth](https://www.npmjs.com/package/mailauth).

```sh
npm install @portable/mail-auth @portable/dns
```

```ts
import * as Dns from '@portable/dns';
import * as MailAuth from '@portable/mail-auth';

const result = await MailAuth.authenticate(message, {
  resolver: Dns.create(),
  authservId: 'mx.example.net',
  ip: '192.0.2.1',
  helo: 'mail.example.com',
  sender: 'alice@example.com',
  signal: AbortSignal.timeout(10_000),
});

if (result.dmarc?.disposition === 'reject') {
  reject('550 5.7.1 Rejected by DMARC policy');
}
const delivered = result.headers + message;
```

If you forward mail, as a mailing list does, also pass `seal`. `result.headers` then starts with a new ARC set that records the results:

```ts
const result = await MailAuth.authenticate(message, {
  resolver,
  authservId: 'lists.example.org',
  ip,
  helo,
  sender,
  seal: { domain: 'lists.example.org', selector: 'arc', privateKey: env.ARC_PRIVATE_KEY },
});
const forwarded = result.headers + message;
```

The message can be a `ReadableStream<Uint8Array>`, a `Uint8Array`, or a string, which is encoded as UTF-8. Bare LF line endings are read as CRLF.

`authenticate` reads the message once and computes each body hash once for DKIM, ARC, and the seal. The default WebCrypto hasher keeps the canonicalized body in memory. To hash it incrementally, pass `hasher`.

To cap a stream's size, pipe it through `Streams.limitBytes` from [@portable/streams](https://portablejs.com/packages/streams). If you deliver the stream afterwards, `tee` it first.

## Options

| Option                 | Default           | Description                                                                                                                                                                                                               |
| ---------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `resolver`             | required          | `Dns.create()`, `node:dns/promises`, or any object with `resolveTxt`, `resolve4`, `resolve6`, `resolveMx`, `resolvePtr`, and `resolveCname`.                                                                              |
| `authservId`           | required          | The authserv-id that starts Authentication-Results, usually this server's host name in A-label form (RFC 8601 section 2.5). A value that isn't an RFC 2045 token, such as `mx.example; dkim=pass`, throws a `RangeError`. |
| `ip`                   | required          | The SMTP client's IPv4 or IPv6 address. Anything else throws a `RangeError`.                                                                                                                                              |
| `helo`                 | none              | The HELO or EHLO name.                                                                                                                                                                                                    |
| `sender`               | none              | The MAIL FROM address. Leave it empty or out for a bounce, and SPF checks the HELO name instead.                                                                                                                          |
| `seal`                 | none              | `{ domain, selector, privateKey, headers?, now? }`, as `Arc.seal` takes them. `authenticate` fills in the ARC-Authentication-Results and `cv=`.                                                                           |
| `now`                  | `new Date()`      | The time used to check DKIM and ARC signature expiry and for `%{t}` in SPF explanations, as a `Date` or a `Temporal.Instant`. To set the seal's `t=`, pass `seal.now`.                                                    |
| `minKeyBits`           | `1024`            | RSA keys shorter than this give DKIM `policy` and fail the ARC chain.                                                                                                                                                     |
| `maxSignatures`        | `10`              | The most DKIM-Signature fields to check, as in [`Dkim.verify`](https://portablejs.com/packages/dkim#verifying).                                                                                                           |
| `hasher`               | WebCrypto         | Creates the body hashes. See [Crypto in @portable/dkim](https://portablejs.com/packages/dkim#crypto).                                                                                                                     |
| `organizationalDomain` | the DNS tree walk | Finds organizational domains from a public suffix list, as in [`Dmarc.check`](https://portablejs.com/packages/dmarc#options).                                                                                             |
| `signal`               | none              | Stops reading the message and all DNS lookups, and rejects with `signal.reason`.                                                                                                                                          |

## Result

`authenticate` resolves to a plain object. For a DNS failure, it resolves to a result such as `temperror` instead of rejecting.

It rejects with a `TypeError` or `RangeError` for an invalid `authservId`, `resolver`, `ip`, or `seal`, including an RSA key shorter than 1024 bits. If the message stream fails, it rejects with the stream's error. If `signal` aborts, it rejects with `signal.reason`.

| Field             | Description                                                                                                                                                                                                                                                                                                                                                                |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `spf`             | The [`Spf.check`](https://portablejs.com/packages/spf) result for the MAIL FROM address, or for the HELO name of a bounce.                                                                                                                                                                                                                                                 |
| `dkim`            | One [`Dkim.verify`](https://portablejs.com/packages/dkim) result per DKIM-Signature, in header order. Empty if the message is unsigned.                                                                                                                                                                                                                                    |
| `arc`             | The [`Arc.verify`](https://portablejs.com/packages/arc) result.                                                                                                                                                                                                                                                                                                            |
| `dmarc`           | The [`Dmarc.check`](https://portablejs.com/packages/dmarc) result for the From domain, with the SPF and DKIM results above. Missing when `dmarcSkipReason` is set.                                                                                                                                                                                                         |
| `dmarcSkipReason` | Why DMARC wasn't checked: `'no-author-domain'` (no From field, or no mailbox in it), `'multiple-author-domains'`, `'multiple-from-fields'`, or `'invalid-author-domain'` (an invalid From field, or an address without a local-part or domain). RFC 9989 section 5.3.1 says DMARC can't be applied to such a message, and section 11.5 suggests treating it as suspicious. |
| `authResults`     | The Authentication-Results value, without the field name.                                                                                                                                                                                                                                                                                                                  |
| `headers`         | The fields to put above the message, each ending in CRLF: the ARC set when the message was sealed, then Authentication-Results.                                                                                                                                                                                                                                            |
| `sealSkipReason`  | Set when `seal` was passed but the message couldn't be sealed: the message of the `Arc.InvalidInputError`, e.g. no From field, a newest ARC-Seal with `cv=fail`, 50 ARC sets already, or a broken ARC chain. You can still deliver the message unsealed.                                                                                                                   |

## Authentication-Results

Each method has its own line:

```
Authentication-Results: mx.example.net;
 dkim=pass header.d=example.com header.i=@example.com header.s=test
 header.a=rsa-sha256 header.b=Gk813IlW;
 spf=pass (mx.example.net: domain of alice@example.com designates 192.0.2.1 as
 permitted sender) smtp.mailfrom=example.com;
 arc=pass (i=1 spf=pass dkim=pass dkdomain=example.com dmarc=pass
 fromdomain=example.com) smtp.remote-ip=192.0.2.1;
 dmarc=pass (p=REJECT arc=pass) policy.dmarc=reject header.from=example.com
```

- `dkim` is `none` if the message is unsigned. Otherwise each signature gets a line with `header.d`, `header.i`, `header.s`, and `header.a`. As RFC 6008 describes, `header.b` holds the first 8 characters of `b=`. The comment gives the failure reason, test mode from `t=y`, or the number of unsigned body bytes from `l=`.
- `spf` reports the MAIL FROM domain as `smtp.mailfrom`, or the HELO name as `smtp.helo` for a bounce, with a comment in mailauth's style.
- `arc` reports `smtp.remote-ip`, as RFC 8617 section 6 describes. On a pass, the comment repeats the newest sealer's results. Because the sealer's text is untrusted, it copies only keyword results and host-name domains. On a fail, the comment gives the reason.
- `dmarc` reports the applied policy as `policy.dmarc` and the From domain as `header.from`, as RFC 9989 section 9.1 describes. Its comment lists the record's `p`, `sp` if set, and the ARC result, or the reason there is no record. It is left out when `dmarcSkipReason` is set.

`authenticate` keeps the field valid whatever the message, sender, or HELO name contains. It quotes values that aren't a token or an address, and balances the parentheses in each comment. No line is longer than 998 octets, the limit in RFC 5322 section 2.1.1. A property value over 900 bytes is left out. If a word in a comment is longer than 200 bytes, it is cut to 200 bytes and followed by `...`.

## Types

| Type                | Description                                                                                                                                                                                                  |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `MailAuth.Resolver` | The lookups SPF, DKIM, DMARC, and ARC need together: `Spf.Resolver & Dmarc.Resolver & Dkim.Resolver`.                                                                                                        |
| `MailAuth.Result`   | What `authenticate` resolves to, as above.                                                                                                                                                                   |
| `MailAuth.Hasher`   | An incremental hash with `update(data)` and `digest()`, returned by the `hasher` option `(hash: MailAuth.Hash) => MailAuth.Hasher`. Re-exported from [@portable/dkim](https://portablejs.com/packages/dkim). |
| `MailAuth.Hash`     | A hash name such as `'SHA-256'`, passed to `hasher`. Re-exported from [@portable/dkim](https://portablejs.com/packages/dkim).                                                                                |

## Why use this over mailauth

- It runs anywhere. mailauth uses `node:crypto`, `node:dns`, `node:os`, and Buffers.
- It follows the RFCs, with no lenient mode. mailauth's default mode accepts what its `strict: true` mode rejects. On 400 generated messages, it matched mailauth's strict results and Authentication-Results properties. The one difference is that a DKIM key record problem gives `permerror` instead of `neutral`, as in [@portable/dkim](https://portablejs.com/packages/dkim).
- It never writes an authserv-id that isn't a token. mailauth quotes one in its default mode, but a quoted `mx.example; dkim=pass` can still fool a parser that splits the field on semicolons.
- In Node, it authenticates and seals a short message faster than mailauth's strict mode, and is about as fast on a 250 KB signed message.
- It has no dependencies outside `@portable/*`.

Differences from mailauth:

- `authservId` has no default. mailauth's `mta` defaults to `os.hostname()`.
- `resolver` is an object with `resolveTxt` and the other methods, such as `node:dns/promises`. It isn't a function of `(name, type)`.
- It always behaves like mailauth with `strict` and `rejectRsaSha1` set. An rsa-sha1 signature gives DKIM `policy`.
- `result.headers` has no Received-SPF field.
- `result.dmarc` is `undefined`, not `false`, when DMARC wasn't checked.
- `trustReceived` isn't supported. Pass the address and HELO name from your SMTP server.
- There is no `disableArc`, `disableDmarc`, or `disableBimi`. To run one check, call `Arc.verify`, `Dmarc.check`, or `Dkim.verify` directly.
- BIMI, `result.receivedChain`, and `dkim2` aren't supported, so there is no `result.bimi`.

<!-- bench:start -->
<table>
<thead><tr><th align="left">Library</th><th align="right">Ops/s</th><th align="left">Relative</th><th></th></tr></thead>
<tbody>
<tr><th colspan="4" align="left">Authenticate a 250 KB message with a DKIM signature and an ARC set</th></tr>
<tr><td>@portable/mail-auth</td><td align="right">246</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>mailauth</td><td align="right">238</td><td>same</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="155" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Authenticate and seal a short message</th></tr>
<tr><td>@portable/mail-auth</td><td align="right">433</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>mailauth</td><td align="right">323</td><td>1.3× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="119" height="12" alt="" /></td></tr>
</tbody>
</table>

Operations per second from `pnpm bench`, higher is better, in Node 24.22.0, on Intel(R) Xeon(R) Processor @ 2.10GHz (4 cores). Each benchmark lists only the libraries that can do the same work, fastest first. The relative speed compares each library with @portable/mail-auth, and the bars are scaled to the fastest library.

| Library             | Version | Minified and gzipped | Runtime dependencies | Node built-ins                                                                                                                                                                                                                                                                   | TypeScript types |
| ------------------- | ------- | -------------------: | -------------------: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| @portable/mail-auth | –       |                32 kB |                   15 | none                                                                                                                                                                                                                                                                             | included         |
| mailauth            | 7.3.0   |               775 kB |                   38 | `assert`, `async_hooks`, `buffer`, `console`, `crypto`, `diagnostics_channel`, `dns`, `events`, `fs`, `http`, `http2`, `https`, `net`, `os`, `path`, `perf_hooks`, `querystring`, `sqlite`, `stream`, `string_decoder`, `timers`, `tls`, `url`, `util`, `worker_threads`, `zlib` | included         |

Sizes cover the imports in the usage example, or the equivalent imports of each library, bundled for the browser by `scripts/bundle-size.ts`. Runtime dependencies count every package installed with the published package. A library that uses Node built-ins needs polyfills in a browser and the `nodejs_compat` flag in Cloudflare Workers.
<!-- bench:end -->
