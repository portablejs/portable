# @portable/dns-packet

Encodes and decodes DNS messages in wire format. Runs in browsers, Cloudflare Workers, Node 24+, Bun, and Deno.

Replaces [dns-packet](https://www.npmjs.com/package/dns-packet).

```sh
npm install @portable/dns-packet
```

```ts
import * as DnsPacket from '@portable/dns-packet';

const query = DnsPacket.encode({
  id: 0,
  flags: { rd: true },
  questions: [{ name: 'example.com', type: 'A' }],
  additionals: [{ type: 'OPT', dnssecOk: true }],
});
const response = await fetch('https://cloudflare-dns.com/dns-query', {
  method: 'POST',
  headers: { 'content-type': 'application/dns-message' },
  body: query,
});
const packet = DnsPacket.decode(new Uint8Array(await response.arrayBuffer()));
for (const answer of packet.answers) {
  if (answer.type === 'A') {
    console.log(answer.data);
  }
}
```

`data` is typed by the record's `type`: a string for A, AAAA, CNAME, DNAME, NS, and PTR, and an object for the rest. For a type without a codec here, such as SVCB or HTTPS, `data` is the raw RDATA as a `Uint8Array`.

<<<<<<< HEAD
Supported types: A, AAAA, CAA, CDNSKEY, CDS, CNAME, DNAME, DNSKEY, DS, HINFO, MX, NAPTR, NS, NSEC, NSEC3, NULL, OPT, PTR, RP, RRSIG, SOA, SRV, SSHFP, TLSA, and TXT. Unnamed types and classes are written `TYPE<n>` and `CLASS<n>` (RFC 3597).
=======
Decoded names have no trailing dot and keep the case of the response. The root is `'.'`. A `.` or `\` inside a label is escaped as `\.` or `\\`.

Supported types: A, AAAA, CAA, CDNSKEY, CDS, CNAME, DNAME, DNSKEY, DS, HINFO, MX, NAPTR, NS, NSEC, NSEC3, NULL, OPT, PTR, RP, RRSIG, SOA, SRV, SSHFP, TLSA, and TXT.
>>>>>>> origin/main

Decoded names have no trailing dot and keep the response's case. The root is `'.'`, and a `.` or `\` inside a label is escaped as `\.` or `\\`.

<<<<<<< HEAD
TXT strings decode as `Uint8Array`, because TXT data is often binary. Use `new TextDecoder().decode(bytes)` if you know it is text. `encode` writes strings as UTF-8.

`encode` writes names as given, without converting them to punycode, so convert an internationalized name to its `xn--` form first. [@portable/dns](https://portablejs.com/packages/dns) does this for you.

Defaults: `ttl` is 0, so caches don't store the record; `class` is `IN`; and an OPT record has `name: '.'` and `udpPayloadSize: 4096`.

`decode` throws `DnsPacket.TruncatedError` when the message ends early, and `DnsPacket.InvalidInputError` when it is malformed, such as a compression loop or record data that doesn't match its length.

`encode` throws `InvalidInputError` for names, addresses, and strings DNS can't represent, and `UnsupportedError` for an EDNS option it can't encode and that has no `data`. Numeric fields aren't range-checked: a value too large for its field is written modulo 2^8, 2^16, or 2^32.
=======
`encode` writes names as given, so a non-ASCII name is written as UTF-8 labels and not converted to punycode. Convert an internationalized name to its A-label (`xn--…`) first. [@portable/dns](https://portablejs.com/packages/dns) does this for you.

A record without `ttl` is written with a TTL of 0, which tells caches not to store it. `class` defaults to `IN`. An OPT record defaults to `name: '.'` and `udpPayloadSize: 4096`.

`decode` throws `DnsPacket.TruncatedError` when the message ends early, and `DnsPacket.InvalidInputError` when the message is malformed, such as a compression loop or record data that doesn't match its length. `encode` throws `InvalidInputError` for names, addresses, and strings DNS can't represent, and `UnsupportedError` for an EDNS option it has no encoder for and no `data`. It also throws `InvalidInputError` for a number that isn't an integer in its field's range, such as a `port` above 65535.
>>>>>>> origin/main

## Options

`encode(packet, options)`:

<<<<<<< HEAD
| Option | Default | Description |
| --- | --- | --- |
| `compress` | `false` | Compress repeated names with pointers. Useful for responses, rarely for queries. |
| `framing` | `'none'` | `'tcp'` prefixes the message with its 2-byte length, for DNS over TCP or TLS. Throws `InvalidInputError` if the message is over 65,535 bytes. |

`decode(bytes, options)`:

| Option | Default | Description |
| --- | --- | --- |
| `framing` | `'none'` | `'tcp'` reads the 2-byte length first, and throws `TruncatedError` until the whole message has arrived. Bytes after the message are ignored. The next message starts at `2 + ((bytes[0] << 8) | bytes[1])`. |
=======
| Option     | Default  | Description                                                                                                                                   |
| ---------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `compress` | `false`  | Compress repeated names with pointers. This saves space in responses, but queries rarely gain anything from it.                               |
| `framing`  | `'none'` | `'tcp'` prefixes the message with its 2-byte length, for DNS over TCP or TLS. Throws `InvalidInputError` if the message is over 65,535 bytes. |

`decode(bytes, options)`:

| Option    | Default  | Description                                                                                                                                                                                                         |
| --------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `framing` | `'none'` | `'tcp'` reads the 2-byte length first, and throws `TruncatedError` until the whole message has arrived. `decode` reads one message and ignores the bytes after it. The next message starts at `2 + ((bytes[0] << 8) | bytes[1])`. |
>>>>>>> origin/main

## Types

| Type                       | Description                                                                                                                                                            |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DnsPacket.Packet`         | What `encode` takes: header fields, flags, and the four record sections.                                                                                               |
| `DnsPacket.DecodedPacket`  | What `decode` returns. Every field is present, and record data is decoded.                                                                                             |
| `DnsPacket.Question`       | `{ name, type, class?, qu? }`. `DecodedQuestion` is its decoded form.                                                                                                  |
| `DnsPacket.ResourceRecord` | A record to encode. `DecodedResourceRecord` is its decoded form.                                                                                                       |
| `DnsPacket.OptRecord`      | The EDNS pseudo-record (RFC 6891). `DecodedOptRecord` is its decoded form.                                                                                             |
| `DnsPacket.RecordData`     | The `data` of each record type, keyed by type. `DecodedRecordData` is its decoded form.                                                                                |
| `DnsPacket.EdnsOption`     | One option of an OPT record.                                                                                                                                           |
| `DnsPacket.Flags`          | The header flags as booleans.                                                                                                                                          |
| `DnsPacket.RecordType`     | A record type name, such as `A` or `TXT`, or `TYPE` and a number for a type without a name. `UnknownType` is a type with no codec here, whose `data` is the raw RDATA. |
| `DnsPacket.RecordClass`    | A class name, such as `IN`.                                                                                                                                            |
| `DnsPacket.Opcode`         | A header opcode name, such as `QUERY`.                                                                                                                                 |
| `DnsPacket.Rcode`          | A response code name, such as `NXDOMAIN`.                                                                                                                              |
| `DnsPacket.OptionCode`     | An EDNS option name, such as `CLIENT_SUBNET`.                                                                                                                          |

## Why use this over dns-packet

This package checks names, addresses, and lengths in both directions, where dns-packet writes corrupt packets for some invalid input and reads past bad length fields. It uses `Uint8Array` instead of `Buffer`. Addresses are parsed and formatted by [@portable/ip](https://portablejs.com/packages/ip).

<<<<<<< HEAD
- `encode` throws `InvalidInputError` for a label over 63 bytes, a TXT string over 255 bytes, or an empty label. dns-packet writes the first two with overflowing length bytes, and an empty label ends the name early.
=======
- `encode` throws `InvalidInputError` for a label over 63 bytes, a TXT string over 255 bytes, or an empty label. dns-packet writes the first two with overflowing length bytes, and writes an empty label as a zero length byte, which ends the name early.
>>>>>>> origin/main
- Names are checked before any bytes are allocated, and buffers are zero-filled. dns-packet before 5.2.2 could send uninitialized memory (CVE-2021-23386).
- `decode` requires each record's data to fill its RDLENGTH exactly. dns-packet ignores RDLENGTH for most types, so after one bad record it misreads the rest of the message.
- `encode` doesn't modify the packet you pass. dns-packet adds empty sections to it and overwrites CAA `flags`.
- Encoding a DNS-over-HTTPS query was about 3.4× faster than dns-packet, and encoding or decoding 48 captured responses about 2× faster.

<!-- bench:start -->
<table>
<thead><tr><th align="left">Library</th><th align="right">Ops/s</th><th align="left">Relative</th><th></th></tr></thead>
<tbody>
<tr><th colspan="4" align="left">Decode 48 captured responses</th></tr>
<tr><td>@portable/dns-packet</td><td align="right">10,000</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>dns-packet</td><td align="right">4,560</td><td>2.2× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="73" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Encode 48 captured responses</th></tr>
<tr><td>@portable/dns-packet</td><td align="right">5,970</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>dns-packet</td><td align="right">3,070</td><td>1.9× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="82" height="12" alt="" /></td></tr>
<tr><th colspan="4" align="left">Encode a DNS-over-HTTPS query</th></tr>
<tr><td>@portable/dns-packet</td><td align="right">1,820,000</td><td></td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="160" height="12" alt="" /></td></tr>
<tr><td>dns-packet</td><td align="right">528,000</td><td>3.4× slower</td><td><img src="https://portablejs.com/readme/benchmark-bar.svg" width="46" height="12" alt="" /></td></tr>
</tbody>
</table>

Operations per second from `pnpm bench`, higher is better, in Node 24.22.0, on Intel(R) Xeon(R) Processor @ 2.10GHz (4 cores). Each benchmark lists only the libraries that can do the same work, fastest first. The relative speed compares each library with @portable/dns-packet, and the bars are scaled to the fastest library.

| Library              | Version | Minified and gzipped | Runtime dependencies | Node built-ins | TypeScript types  |
| -------------------- | ------- | -------------------: | -------------------: | -------------- | ----------------- |
| @portable/dns-packet | –       |               7.4 kB |                    3 | none           | included          |
| dns-packet           | 5.6.1   |               8.7 kB |                    1 | `buffer`       | @types/dns-packet |

Sizes cover the imports in the usage example, or the equivalent imports of each library, bundled for the browser by `scripts/bundle-size.ts`. Runtime dependencies count every package installed with the published package. A library that uses Node built-ins needs polyfills in a browser and the `nodejs_compat` flag in Cloudflare Workers.
<!-- bench:end -->

Other differences to check when you switch:

- dns-packet compresses names by default. `encode` compresses only with `compress: true`, and inside RDATA only in NS, CNAME, PTR, MX, and SOA records (RFC 3597).
- dns-packet's `encode(packet, buffer, offset)`, `encode.bytes`, and `encodingLength` have no equivalent. `encode` returns a new `Uint8Array` of the exact size.
- dns-packet writes unnamed types and classes as `UNKNOWN_<n>`, not `TYPE<n>` and `CLASS<n>`.
- dns-packet reads the mDNS unicast-response bit as `class: 'UNKNOWN_32769'`. `decode` reads it as `qu: true` with `class: 'IN'`.
- dns-packet accepts a string as TXT `data`. TXT `data` here is always an array, such as `['text']`.
- dns-packet's CAA `issuerCritical` has no equivalent. `flags` holds the whole byte, so the critical flag is `flags: 128`.
- dns-packet's `rcodes`, `opcodes`, `types`, `classes`, and `optioncodes` have no equivalent. Packets use names such as `'NXDOMAIN'`, and unnamed values are written `RCODE<n>`, `OPCODE<n>`, and `OPTION<n>`.
- dns-packet encodes an unknown type, class, opcode, rcode, or option name as 0. `encode` throws for it.
- `\.`, `\\`, and `\DDD` escapes work in every name. In a decoded label that isn't UTF-8, bytes outside printable ASCII are written as `\DDD`, so the label encodes back to the same bytes.
- `decode` checks that each EDNS option has the right length for its fields.
- IPv6 addresses decode in RFC 5952 form, as `Ip.format` from [@portable/ip](https://portablejs.com/packages/ip) writes them, so an IPv4-mapped address is `::ffff:192.0.2.1`. dns-packet writes `::ffff:c000:201`.
- `encode` throws for an invalid address, an IPv6 zone such as `%eth0`, and an IPv4 address with a leading zero, such as `010.0.0.1`. dns-packet writes that as 10.0.0.1, but `inet_aton` reads it as 8.0.0.1.
- `encode` clears the bits of a CLIENT_SUBNET address past the source prefix (RFC 7871).
