import type { Instant } from '@portable/timers';
import { toDate } from '@portable/timers/internal';
import * as Arc from '@portable/arc';
import { createSealer, planVerify as planArc } from '@portable/arc/internal';
import * as Dkim from '@portable/dkim';
import {
  hashBody,
  parseFields,
  planVerify as planDkim,
  splitMessage,
  toBinary,
} from '@portable/dkim/internal';
import * as Dmarc from '@portable/dmarc';
import * as Spf from '@portable/spf';
import { author, type SkipReason } from './internal/author.js';
import { assertAuthservId, formatResults } from './internal/results.js';

/**
 * The DNS lookups SPF, DKIM, DMARC, and ARC need: a `Dns.Resolver` from the dns package,
 * `node:dns/promises`, or a plain object with these methods.
 */
export type Resolver = Spf.Resolver & Dmarc.Resolver & Dkim.Resolver;

/**
 * What `authenticate` found, and the header fields to add to the message.
 */
export type Result = {
  /** The SPF result for the MAIL FROM address, or the HELO name for a bounce. */
  spf: Spf.Result;
  /** One result per DKIM-Signature, in header order. */
  dkim: readonly Dkim.Result[];
  /** The ARC chain's result. */
  arc: Arc.Result;
  /** The DMARC result for the From domain. Not set when `dmarcSkipReason` is. */
  dmarc?: Dmarc.Result | undefined;
  /**
   * Why DMARC wasn't checked: the message has no From field or more than one, no mailbox or
   * mailboxes of several domains in it, or a From field that isn't a valid address list (RFC 9989
   * section 5.3.1). Such a message has no DMARC protection, and section 11.5 suggests treating it
   * as suspicious.
   */
  dmarcSkipReason?: Result.DmarcSkipReason | undefined;
  /** The Authentication-Results value (RFC 8601), without the field name. */
  authResults: string;
  /**
   * The header fields to put above the message, each ending in CRLF: the new ARC set when the
   * message was sealed, then Authentication-Results.
   */
  headers: string;
  /**
   * Why the message wasn't sealed when `seal` was given: the reason from
   * `Arc.InvalidInputError`.
   */
  sealSkipReason?: string | undefined;
};

export declare namespace Result {
  type DmarcSkipReason = SkipReason;
}

export declare namespace authenticate {
  type Options = {
    /** Looks up DNS records. Pass `Dns.create()` or `node:dns/promises`. */
    resolver: Resolver;
    /**
     * The authserv-id of Authentication-Results (RFC 8601 section 2.5), usually this server's host
     * name in A-label form. It must be a token, so a value such as `mx; dkim=pass` is rejected.
     */
    authservId: string;
    /** The SMTP client's IP address. */
    ip: string;
    /** The HELO or EHLO name. */
    helo?: string | undefined;
    /**
     * The MAIL FROM address. Empty or missing for a bounce, for which SPF checks the HELO name
     * instead.
     */
    sender?: string | undefined;
    /** Seals the message with an ARC set that records these results. */
    seal?: Seal | undefined;
    /**
     * The time to check DKIM and ARC signature expiry against and to use for `%{t}` in SPF
     * explanations, as a `Date` or a `Temporal.Instant`. @default new Date()
     */
    now?: Instant | undefined;
    /** RSA keys shorter than this give DKIM `policy` and fail the ARC chain. @default 1024 */
    minKeyBits?: number | undefined;
    /** The most DKIM-Signature fields to check, as in `Dkim.verify`. @default 10 */
    maxSignatures?: number | undefined;
    /**
     * Creates the body hashes, as in `Dkim.verify`.
     * @default buffers the body for `crypto.subtle.digest`
     */
    hasher?: ((hash: Dkim.Hash) => Dkim.Hasher) | undefined;
    /**
     * Finds organizational domains from a public suffix list, as in `Dmarc.check`.
     * @default the DNS tree walk
     */
    organizationalDomain?: Dmarc.check.Options['organizationalDomain'] | undefined;
    /** Stops reading the message and every lookup, and rejects with `signal.reason`. */
    signal?: AbortSignal | undefined;
  };

  /** The `Arc.seal` options that `authenticate` doesn't fill in itself. */
  type Seal = Pick<Arc.seal.Options, 'domain' | 'selector' | 'privateKey' | 'headers' | 'now'>;
}

/**
 * Checks a received message's SPF, DKIM signatures, ARC chain, and DMARC policy, and writes the
 * results as an Authentication-Results field. The checks follow RFC 7208, RFC 6376, RFC 8617, and
 * RFC 9989, in that order. The field follows RFC 8601. With `seal`, it also adds an ARC set that
 * records the results, with the chain's result as `cv=`.
 *
 * The promise rejects with a `TypeError` or `RangeError` for an invalid `authservId`, `resolver`,
 * `ip`, or `seal`. If the message stream fails, it rejects with the stream's error. If `signal`
 * aborts, it rejects with `signal.reason`. DNS failures are reported as results, such as
 * `temperror`.
 *
 * @example
 * ```ts
 * import * as Dns from '@portable/dns';
 * import * as MailAuth from '@portable/mail-auth';
 *
 * const result = await MailAuth.authenticate(message, {
 *   resolver: Dns.create(),
 *   authservId: 'mx.example.net',
 *   ip: '192.0.2.1',
 *   helo: 'mail.example.com',
 *   sender: 'alice@example.com',
 *   signal: AbortSignal.timeout(10_000),
 * });
 * result.dmarc?.result; // 'pass'
 * const delivered = result.headers + message;
 * ```
 */
export async function authenticate(
  message: Dkim.Message,
  options: authenticate.Options,
): Promise<Result> {
  const { resolver, ip, helo, sender, minKeyBits, maxSignatures, hasher, signal } = options;
  const authservId = assertAuthservId(options.authservId);
  assertResolver(resolver);
  const now = toDate(options.now);
  signal?.throwIfAborted();
  const sealer = options.seal && (await createSealer(options.seal));
  const spfCheck = Spf.check({ ip, sender, helo }, { resolver, receiver: authservId, now, signal });
  spfCheck.catch(() => {});
  const { header, body } = await splitMessage(message, signal);
  const fields = parseFields(toBinary(header));
  const verifyOptions = { resolver, now, minKeyBits, signal };
  const dkimPlan = planDkim(fields, { ...verifyOptions, maxSignatures });
  const arcPlan = planArc(fields, verifyOptions);
  const digests = await hashBody(
    body,
    [...dkimPlan.requests, ...arcPlan.requests, ...(sealer ? [sealer.request] : [])],
    hasher,
  );
  signal?.throwIfAborted();
  const [spf, dkim, arc] = await Promise.all([
    spfCheck,
    dkimPlan.finish(digests),
    arcPlan.finish(digests),
  ]);
  const from = author(header);
  const dmarc =
    'domain' in from
      ? await Dmarc.check(
          { from: from.domain, spf, dkim },
          { resolver, organizationalDomain: options.organizationalDomain, signal },
        )
      : undefined;
  const authResults = formatResults({ authservId, ip, sender, spf, dkim, arc, dmarc });
  const result: Result = {
    spf,
    dkim,
    arc,
    ...(dmarc ? { dmarc } : { dmarcSkipReason: (from as { skip: SkipReason }).skip }),
    authResults,
    headers: `Authentication-Results: ${authResults}\r\n`,
  };
  if (sealer) {
    try {
      const sign = sealer.prepare(fields, authResults, arc.result);
      result.headers = (await sign(digests)) + result.headers;
    } catch (error) {
      if (!(error instanceof Arc.InvalidInputError)) {
        throw error;
      }
      result.sealSkipReason = error.message;
    }
  }
  return result;
}

const resolverMethods = [
  'resolveTxt',
  'resolve4',
  'resolve6',
  'resolveMx',
  'resolvePtr',
  'resolveCname',
] as const;

function assertResolver(resolver: Resolver): void {
  for (const method of resolverMethods) {
    if (typeof resolver?.[method] !== 'function') {
      throw new TypeError(`options.resolver must have a ${method} method.`);
    }
  }
}
