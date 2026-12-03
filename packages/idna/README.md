# @portable/idna

Converts internationalized domain names to Unicode and back. DNS and URLs use an ASCII form such as xn--bcher-kva.example, and people read bücher.example. The conversion follows [UTS #46](https://www.unicode.org/reports/tr46/). Runs in browsers, Cloudflare Workers, Node 24+, Bun, and Deno.

Replaces [punycode](https://www.npmjs.com/package/punycode), the deprecated `node:punycode`, and [tr46](https://www.npmjs.com/package/tr46).

```sh
npm install @portable/idna
```

```ts
import * as Idna from '@portable/idna';

const { hostname } = new URL('https://bücher.example/');
hostname; // 'xn--bcher-kva.example'
Idna.toUnicode(hostname); // 'bücher.example'

Idna.toAscii('Bücher.example'); // 'xn--bcher-kva.example'
```

`URL` converts hostnames to ASCII, but the platform has no function that converts them back to Unicode. `toUnicode` fills that gap. Every runtime already applies UTS #46 in its URL host parser, so we use that parser instead of shipping our own Unicode tables. We add the bidi rule, which the parsers in Node and Cloudflare Workers skip.

## API

### `toUnicode(domain, options?)`

Converts the domain to ASCII with the runtime's URL host parser, which maps, normalizes, and validates it. It then decodes each `xn--` label.

The parser doesn't validate an `xn--` label in ASCII input. If the input has one, `toUnicode` converts the decoded domain to ASCII again, so the parser checks the code points each label decodes to. `toUnicode` throws if the result differs from the first conversion.

`toUnicode` also applies the bidi rule of RFC 5893, called CheckBidi, because the parsers in Node and Cloudflare Workers skip it. It maps and normalizes Unicode input too, so `toUnicode('BÜCHER.example')` returns `'bücher.example'`.

It throws `Idna.InvalidInputError` when the domain breaks a rule, such as an `xn--` label that isn't valid Punycode. Browsers show the ASCII form instead:

```ts
function displayHost(hostname: string): string {
  try {
    return Idna.toUnicode(hostname);
  } catch {
    return hostname;
  }
}
```

`toUnicode` is for display, so it checks less than `toAscii`. It returns an empty domain as it is. Without `strict`, it also accepts a character such as a space or `/`. To check a domain, call `toAscii`.

### `toAscii(domain, options?)`

Follows the URL Standard's domain parser. It lowercases ASCII input and passes other input to the runtime's URL host parser, with the same checks as `toUnicode`.

It throws `Idna.InvalidInputError` when the domain breaks a rule or the result is empty. It also throws when the domain contains a character that URL forbids in a host or treats as a delimiter. These include a space, `%`, `/`, `?`, and `@`.

The result equals `new URL('http://' + domain).hostname` with three exceptions. `toAscii` applies the bidi rule, and it doesn't parse IPv4 addresses or percent-encoding. It throws for Unicode input that `URL` reads as an IPv4 address, such as `１２７.０.０.１`. It lowercases ASCII input such as `0x7f.1` without converting it to `127.0.0.1`.

### Options

| Option   | Default | Description                                                                                                                                                                                                                                                                                                                                                      |
| -------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `strict` | `false` | Apply the STD 3 hostname rules: only `a-z`, `0-9`, and `-` in a label, and no `-` at either end of a label or in its third and fourth positions. In `toAscii` it also checks DNS lengths: every label is 1 to 63 characters and the name at most 253, so a trailing dot throws. This is the URL Standard's `beStrict`, and what Unicode's conformance tests use. |

### Where runtimes differ

`toUnicode` and `toAscii` use the runtime's parser, so they reject whatever that parser rejects. We ran them on Unicode's `IdnaTestV2.txt` 18.0.0 in Node 24, Bun, Chromium, and Cloudflare Workers. They accepted no invalid domain, and every result they returned was the one the file expects.

They reject some valid domains, but a registry would accept none of them. Node 24, Bun, and Chromium have Unicode tables older than Unicode 18, so they reject the 9 cases with a character added since. Browsers show the ASCII form of such a domain, and so does the `displayHost` example above.

Chromium rejects 42 cases that write `≮` or `≯` as `<` or `>` followed by U+0338 COMBINING LONG SOLIDUS OVERLAY. UTS #46 normalizes these to `≮` and `≯`.

In every runtime, both functions reject the 44 cases with a URL delimiter, such as `?` or `#`. They also reject the 1 case of Unicode input that `URL` reads as an IPv4 address. UTS #46 allows these, but no hostname can contain them.

## Why use this over punycode and tr46

punycode only converts the Punycode encoding of each label. It doesn't map uppercase or compatibility characters, and it doesn't check the result. For example, `punycode.toUnicode('xn--google-')` returns `google`. `punycode.toASCII('ÜBER.COM')` returns `xn--BER-ska.COM`, which no browser produces. tr46 implements UTS #46 with its own tables and depends on punycode.

This package is 3.3 kB minified and gzipped with both functions, against 64 kB for tr46 with punycode. The bidi rule's data is about 1 kB of that. `scripts/generate.ts` generates it from the Unicode data files.

Its results equal tr46 7.0.0's on `IdnaTestV2.txt`, WPT's URL tests for IDNA, and 20,000 random domains. The only exceptions are the domains the runtime's parser rejects.

`toUnicode` on 10 hostnames was about 3× as fast as tr46. It was less than half as fast as punycode, which does no mapping or validation. `toAscii` was about 2× as fast as tr46.

Both functions throw errors instead of returning them. tr46's `toUnicode` returns `{ domain, error }`. If you read only `domain`, you display `xn--google-` as `google`.

Differences to check when you switch:

- tr46's `toASCII` returns `null` for an invalid domain, where `toAscii` throws `InvalidInputError`.
- Without `strict`, `toAscii` lowercases ASCII input without decoding it, as the URL Standard now specifies. `toAscii('xn--b.com')` returns `'xn--b.com'`, where tr46 returns `null`. `toUnicode` still throws for it.
- tr46's `toASCII` returns `'a b'` for `'a b'`. `toAscii` throws for a space and the other characters that URL forbids in a host.
- tr46's `useSTD3ASCIIRules`, `checkHyphens`, and `verifyDNSLength` are one option here. `strict: true` turns on all three.
- tr46's `checkBidi` and `checkJoiners` have no equivalent, because the URL Standard always runs both checks.
- tr46's `transitionalProcessing` isn't supported, because UTS #46 deprecated it. `faß.de` becomes `xn--fa-hia.de`, not `fass.de`.
- tr46's `ignoreInvalidPunycode` isn't supported, because the URL Standard doesn't use it.
- punycode's `encode` and `decode` have no equivalent. `Idna.toAscii(label)` and `Idna.toUnicode('xn--' + label)` convert and validate one label.
- punycode's `toASCII` converts the domain of an email address, but `toAscii` throws for `@`. Split the address at the last `@` and convert only the domain.

<!-- bench:start -->
<table>
<thead><tr><th align="left">Library</th><th align="right">Ops/s</th><th align="left">Relative</th><th></th></tr></thead>
<tbody>
<tr><th colspan="4" align="left">Convert 10 hostnames to Unicode</th></tr>
<tr><td><code>node:url</code></td><td align="right">123,000</td><td>2.4× faster</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>punycode</td><td align="right">120,000</td><td>2.3× faster</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="156" height="12" alt="" /></td></tr>
<tr><td>@portable/idna</td><td align="right">51,500</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="67" height="12" alt="" /></td></tr>
<tr><td>tr46</td><td align="right">17,900</td><td>2.9× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="23" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Convert 10 domains to ASCII</th></tr>
<tr><td><code>new URL()</code></td><td align="right">157,000</td><td>3.7× faster</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td><code>node:url</code></td><td align="right">125,000</td><td>2.9× faster</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="127" height="12" alt="" /></td></tr>
<tr><td>punycode</td><td align="right">116,000</td><td>2.7× faster</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="118" height="12" alt="" /></td></tr>
<tr><td>@portable/idna</td><td align="right">42,700</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="44" height="12" alt="" /></td></tr>
<tr><td>tr46</td><td align="right">21,500</td><td>2.0× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="22" height="12" alt="" /></td></tr>
</tbody>
</table>

Operations per second from `pnpm bench`, higher is better, in Node 24.22.2, on Intel(R) Xeon(R) Processor (4 cores). Each benchmark lists only the libraries that can do the same work, fastest first. The relative speed compares each library with @portable/idna, and the bars are scaled to the fastest library.

| Library        | Version | Minified and gzipped | Runtime dependencies | Node built-ins | TypeScript types |
| -------------- | ------- | -------------------: | -------------------: | -------------- | ---------------- |
| @portable/idna | –       |               3.3 kB |                    1 | none           | included         |
| tr46           | 7.0.0   |                64 kB |                    1 | none           | @types/tr46      |
| punycode       | 2.3.1   |               1.5 kB |                    0 | none           | @types/punycode  |
| `node:url`     | –       |             built in |                    – | Node only      | –                |
| `new URL()`    | –       |             built in |                    – | none           | –                |

Sizes cover the imports in the usage example, or the equivalent imports of each library, bundled for the browser by `scripts/bundle-size.ts`. Runtime dependencies count every package installed with the published package. A library that uses Node built-ins needs polyfills in a browser and the `nodejs_compat` flag in Cloudflare Workers.
<!-- bench:end -->
