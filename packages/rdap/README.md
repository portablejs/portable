# @portable/rdap

Looks up who holds a domain name, an IP address, or an AS number. WHOIS needs a raw TCP connection, which browsers and Workers can't open, and every registry formats its answer differently. RDAP is the JSON protocol that replaced it. This package finds the right server through IANA, follows referrals to the registrar, and returns dates as `Date`s and contacts as plain fields. Runs in browsers, Cloudflare Workers, Node 24+, Bun, and Deno.

Replaces [whoiser](https://www.npmjs.com/package/whoiser), [whois-json](https://www.npmjs.com/package/whois-json), and [node-rdap](https://www.npmjs.com/package/node-rdap).

```sh
npm install @portable/rdap
```

```ts
import * as Rdap from '@portable/rdap';

const domain = await Rdap.domain('example.com');
domain.events.expiration; // Date
domain.status; // ['client delete prohibited', 'client transfer prohibited', 'client update prohibited']
domain.nameservers; // ['elliott.ns.cloudflare.com', 'hera.ns.cloudflare.com']
domain.entities.find((entity) => entity.roles.includes('registrar'))?.name;

const network = await Rdap.ip('8.8.8.8');
network.cidrs; // ['8.8.8.0/24']
network.entities.find((entity) => entity.roles.includes('abuse'))?.email; // 'network-abuse@google.com'

const autnum = await Rdap.asn(15169);
autnum.name; // 'GOOGLE'
```

To check whether a name is registered, catch `NotFoundError`:

```ts
async function isRegistered(name: string) {
  try {
    await Rdap.domain(name, { follow: false });
    return true;
  } catch (error) {
    if (error instanceof Rdap.NotFoundError) {
      return false;
    }
    throw error;
  }
}
```

## API

The package implements the RDAP queries and responses of RFC 9082 and RFC 9083. It finds servers with the bootstrap files of RFC 9224.

| Function                     | Looks up                                                    | Server comes from                                                  |
| ---------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------ |
| `Rdap.domain(name, options)` | A domain name, in Unicode or A-labels                       | IANA's DNS bootstrap file, by the longest matching label suffix    |
| `Rdap.ip(address, options)`  | An IPv4 or IPv6 address, or a prefix such as `192.0.2.0/24` | IANA's IPv4 or IPv6 bootstrap file, by the longest matching prefix |
| `Rdap.asn(number, options)`  | An AS number from 0 to 4294967295                           | IANA's ASN bootstrap file                                          |

Each function returns a plain object. All three objects have these fields:

| Field      | Type                                        | Description                                                                                                                                                                                                                      |
| ---------- | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `handle`   | `string \| undefined`                       | The registry's ID for the object.                                                                                                                                                                                                |
| `status`   | `readonly string[]`                         | RDAP status values, lowercased, such as `client transfer prohibited` or `active`.                                                                                                                                                |
| `events`   | `{ registration, expiration, lastChanged }` | Each is a `Date`, or `undefined` when the response has no such event or its date doesn't parse. When an action appears more than once, the first one with a date that parses is used. A date without a time zone is read as UTC. |
| `entities` | `readonly Entity[]`                         | Every contact in the response. An entity nested inside another one, such as a registrar's abuse contact, comes after it in the list.                                                                                             |
| `raw`      | `Record<string, unknown>`                   | The response JSON, for fields such as `secureDNS`, `remarks`, and `notices`.                                                                                                                                                     |

An `Entity` is `{ handle, roles, name, org, email, phone, address }`. `roles` lists RDAP roles, lowercased, such as `registrar`, `registrant`, `administrative`, `technical`, and `abuse`.

The other fields come from the entity's jCard. They hold the first `fn`, `org`, and `email`; the first `tel` that isn't a fax, without its `tel:` prefix; and the `adr` label or its parts joined by line breaks. Redacted values, such as `REDACTED FOR PRIVACY`, are returned as the server sent them.

`Rdap.domain` also returns `name`, `unicodeName`, `nameservers`, and `referral`. `name` is in lowercase A-labels. `nameservers` are lowercased and have no trailing dots.

`Rdap.ip` also returns `name`, `version`, `startAddress`, `endAddress`, `cidrs`, `type`, `country`, and `parentHandle`. `version` is 4 or 6. `Rdap.asn` also returns `name`, `start`, `end`, `type`, and `country`.

### Options

| Option   | Default            | Description                                                                                                                                                    |
| -------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fetch`  | `globalThis.fetch` | Called as `fetch(request)` with a `Request`. Pass one to add headers, set a timeout, route through a proxy, or mock responses.                                 |
| `signal` |                    | Aborting rejects the lookup with `signal.reason` and cancels any bootstrap request that no other lookup is waiting for.                                        |
| `now`    | the current time   | The current time, as a `Date` or a `Temporal.Instant`. A lookup compares it with the time the bootstrap files were cached to decide whether they have expired. |
| `follow` | `true`             | `Rdap.domain` only. Fetches the registrar's response when the registry links to it.                                                                            |

For a timeout, pass `signal: AbortSignal.timeout(5000)`.

### Registrar referrals

gTLD registries such as Verisign and PIR link to the registrar's RDAP response, which has the registrant and other contacts. With `follow` on, `Rdap.domain` fetches it. `entities` then lists the registrar's entities, plus registry entities in roles the registrar lacks. `status`, `events`, and `nameservers` stay the registry's.

`referral` is `{ url, raw }` with the registrar's JSON, or `{ url, error }` when that request failed. A failed referral doesn't fail the lookup. Registrar servers are less reliable than registries, and the registry's data is still correct.

`Rdap.domain` follows a link only if its type is `application/rdap+json` or missing. The link must point to another `https` URL ending in `/domain/<name>`. Its host must be a domain name, not an IP address or `localhost`. The registrar's server can't redirect the request, because a redirect could point to a host that these checks reject.

### Bootstrap files

The package fetches the bootstrap files from `https://data.iana.org/rdap/` on first use. It caches them in memory for 24 hours, which is IANA's `max-age`. Concurrent lookups share one request, and a failed request isn't cached. When a service lists both an `https` and an `http` URL, the package uses the `https` one.

The package keeps one cache for each `fetch` function. A mocked `fetch` in a test therefore never sees files that another `fetch` loaded. Create your `fetch` wrapper once and reuse it. If you pass a new function on each call, it starts with an empty cache, and every lookup downloads the bootstrap file again.

### Errors

| Error               | When                                                                                                                                                                                          |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `InvalidInputError` | The name, address, or number is malformed. No request is sent.                                                                                                                                |
| `UnsupportedError`  | IANA lists no RDAP server for it, as for `.de` domains or `10.0.0.1`.                                                                                                                         |
| `NotFoundError`     | The server answered 404. `url` is the URL and `response` is the response. It extends `Errors.ResponseError` but not `Rdap.ResponseError`.                                                     |
| `ResponseError`     | Any other HTTP error, or a body that isn't a JSON object. `status`, `url`, the whole `response`, and the parsed `body` (such as an RDAP error with `errorCode` and `title`) are on the error. |

When `fetch` rejects, the lookup rejects with the same error. An argument of the wrong type throws a `TypeError`.

`Rdap.domain` converts the name with the IDNA conversion of `URL`. The result must have at least two labels and at most 253 characters in total. Each label has up to 63 letters, digits, and hyphens, and doesn't start or end with a hyphen. The last label can't be all digits. To look up a TLD itself, fetch `https://rdap.iana.org/domain/<tld>`.

`Rdap.ip` looks up an IPv4-mapped IPv6 address such as `::ffff:192.0.2.1` as IPv4. It sends other IPv6 addresses in the RFC 5952 form.

## Types

| Type            | Description                                                                                |
| --------------- | ------------------------------------------------------------------------------------------ |
| `Rdap.Domain`   | What `domain` returns.                                                                     |
| `Rdap.Network`  | What `ip` returns.                                                                         |
| `Rdap.Autnum`   | What `asn` returns.                                                                        |
| `Rdap.Entity`   | A contact, with its jCard reduced to common fields.                                        |
| `Rdap.Events`   | Registration, expiration, and other dates, as `Date`s.                                     |
| `Rdap.Referral` | The registrar's response that a registry response links to, or the error from fetching it. |

## Why use this over whoiser, whois-json, and node-rdap

whoiser and whois-json use WHOIS over TCP port 43, which browsers and Workers can't open. They parse free text that differs for each registry. node-rdap uses RDAP, but it runs only in Node, returns the raw JSON, and can't cancel a lookup.

This package returns the same fields for every registry, with dates as `Date`s and contacts as flat objects. whois-json joins repeated keys into one string, such as all nameservers in `nameServer`.

Like whoiser, it follows registrar referrals. node-rdap returns only the registry's response, which for `.com` has no contacts.

It sends Unicode domain names in A-labels. node-rdap converts only the TLD, so it sends `münchen.com` as `domain/münchen.com`.

`Rdap.ip` picks the server by the longest matching prefix, as RFC 9224 says. node-rdap takes the first match. The package also uses the `https` URL of a bootstrap service even when `http` is listed first, where node-rdap takes the first URL.

Every lookup takes a `signal` and a `fetch`. node-rdap sets the timeout and cache lifetime for the whole process with `configure`.

You can look up a prefix such as `8.8.8.0/24` and an IPv4-mapped IPv6 address. node-rdap rejects the first and finds no server for the second.

Differences to check when you switch:

- node-rdap's `domain` returns the registry's JSON. To get the same, call `Rdap.domain(name, { follow: false })` and read `.raw`.
- node-rdap's `flushCaches` and `resetCaches` have no equivalent. Pass a new `fetch` function to start with an empty bootstrap cache.
- Instead of node-rdap's `RdapTimeoutError` and `RdapNetworkError`, a lookup rejects with the `TimeoutError` from `AbortSignal.timeout` or with the error from `fetch`.
- node-rdap's `nameserver` and `entity` lookups have no equivalent. Read `nameservers` and `entities` from the domain, or fetch a `self` link from `raw` yourself.
- whoiser returns one object per WHOIS server it queried. `Rdap.domain` returns one merged result.
- whoiser's `host` option has no equivalent. Pass a `fetch` that rewrites the URL.
- whoiser's `whoisTld` has no equivalent. IANA's own RDAP server answers `https://rdap.iana.org/domain/com`.
- `status` uses RDAP's words, such as `client transfer prohibited`. WHOIS output uses EPP's, such as `clientTransferProhibited`.
- For a TLD without an RDAP server, such as `.de`, `.ch`, or `.io`, the lookup rejects with `UnsupportedError`. whoiser and whois-json can look these up over WHOIS, which needs TCP.

The benchmarks serve recorded responses from memory. node-rdap returns the JSON as is, so its numbers measure only `response.json()`.

<!-- bench:start -->
<table>
<thead><tr><th align="left">Library</th><th align="right">Ops/s</th><th align="left">Relative</th><th></th></tr></thead>
<tbody>
<tr><th colspan="4" align="left">Look up google.com (Verisign response)</th></tr>
<tr><td><code>fetch</code> and <code>response.json()</code></td><td align="right">51,500</td><td>1.4× faster</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>node-rdap</td><td align="right">46,400</td><td>1.2× faster</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="144" height="12" alt="" /></td></tr>
<tr><td>@portable/rdap</td><td align="right">37,800</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="117" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Look up google.com and follow the registrar referral</th></tr>
<tr><td>node-rdap</td><td align="right">17,600</td><td>1.1× faster</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>@portable/rdap</td><td align="right">15,700</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="143" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Look up a RIPE network with 16 entities</th></tr>
<tr><td><code>fetch</code> and <code>response.json()</code></td><td align="right">12,800</td><td>1.2× faster</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>node-rdap</td><td align="right">11,800</td><td>1.1× faster</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="148" height="12" alt="" /></td></tr>
<tr><td>@portable/rdap</td><td align="right">10,500</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="131" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Look up an ARIN AS number</th></tr>
<tr><td><code>fetch</code> and <code>response.json()</code></td><td align="right">28,700</td><td>1.1× faster</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>node-rdap</td><td align="right">28,100</td><td>1.1× faster</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="157" height="12" alt="" /></td></tr>
<tr><td>@portable/rdap</td><td align="right">25,000</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="139" height="12" alt="" /></td></tr>
</tbody>
</table>

Operations per second from `pnpm bench`, higher is better, in Node 24.22.0, on Intel(R) Xeon(R) Processor @ 2.10GHz (4 cores). Each benchmark lists only the libraries that can do the same work, fastest first. The relative speed compares each library with @portable/rdap, and the bars are scaled to the fastest library.

| Library                       | Version | Minified and gzipped | Runtime dependencies | Node built-ins            | TypeScript types |
| ----------------------------- | ------- | -------------------: | -------------------: | ------------------------- | ---------------- |
| @portable/rdap                | –       |               4.9 kB |                    5 | none                      | included         |
| node-rdap                     | 1.0.0   |               9.9 kB |                    5 | `Buffer`, `events`, `net` | included         |
| `fetch` and `response.json()` | –       |             built in |                    – | none                      | –                |

Sizes cover the imports in the usage example, or the equivalent imports of each library, bundled for the browser by `scripts/bundle-size.ts`. Runtime dependencies count every package installed with the published package. A library that uses Node built-ins needs polyfills in a browser and the `nodejs_compat` flag in Cloudflare Workers.
<!-- bench:end -->
