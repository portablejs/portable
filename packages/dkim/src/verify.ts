import type { Instant } from '@portable/timers';
import { toDate } from '@portable/timers/internal';
import * as Bytes from '@portable/bytes';
import type * as Dns from '@portable/dns';
import { toBinary } from './internal/bytes.js';
import type { Hash, Hasher } from '@portable/web-crypto';
import { type BodyDigest, bodyHashKey, hashBody, type Plan } from './internal/digest.js';
import { type Field, parseFields } from './internal/header.js';
import { type Message, splitMessage } from './internal/message.js';
import { assertResolver, check, fetchKey, type KeyRecord, prepare } from './internal/signature.js';

/**
 * The DNS lookup DKIM needs: a `Dns.Resolver` from the dns package, `node:dns/promises`, or any
 * object with `resolveTxt`. `verify` treats a rejection with `code` `ENOTFOUND`, `ENODATA`, or
 * `EBADNAME` as no key, and any other rejection as a temporary DNS error.
 */
export type Resolver = Pick<Dns.Resolver, 'resolveTxt'>;

/**
 * The outcome of one DKIM-Signature field.
 */
export type Result = {
  /** The RFC 8601 result. */
  result: Result.Code;
  /** The signing domain (`d=`), in lower-case A-label form. Empty when the tag is missing. */
  domain: string;
  /** The selector (`s=`), in lower-case A-label form. */
  selector: string;
  /** The algorithm (`a=`) in lower case, such as `rsa-sha256` or `ed25519-sha256`. */
  algorithm: string;
  /** The agent or user identifier (`i=`), or `@` and the signing domain when there is no `i=`. */
  identity: string;
  /** The signature (`b=`) in base64 without whitespace, for `header.b` (RFC 6008). */
  signature: string;
  /** Why the result is not `pass`, such as `body hash did not verify` or `no key`. */
  reason?: string | undefined;
  /** The resolver's error behind a `temperror`. */
  cause?: unknown;
  /** The key record has `t=y`: the domain is testing DKIM, so treat a pass as unsigned mail. */
  testing: boolean;
  /** The `l=` value: only this many bytes of the canonicalized body are signed. */
  bodyLength?: number | undefined;
  /** With `l=`, the canonicalized body bytes after `bodyLength`, which anyone could have added. */
  unsignedBodyBytes?: number | undefined;
};

export declare namespace Result {
  type Code = 'pass' | 'fail' | 'policy' | 'neutral' | 'temperror' | 'permerror';
}

export declare namespace verify {
  type Options = {
    /** Looks up the keys. Pass `Dns.create()` or `node:dns/promises`. */
    resolver: Resolver;
    /** The time to check `x=` against, as a `Date` or a `Temporal.Instant`. @default new Date() */
    now?: Instant | undefined;
    /** RSA keys shorter than this give `policy` (RFC 8301 section 3.2). @default 1024 */
    minKeyBits?: number | undefined;
    /**
     * The most DKIM-Signature fields to check. Each field can need its own body hash and key
     * lookup, so a sender could otherwise make one message cost any amount of work. Fields after
     * this many give `neutral` with the reason `too many signatures`. @default 10
     */
    maxSignatures?: number | undefined;
    /** Creates the body hash. @default buffers the canonicalized body for `crypto.subtle.digest` */
    hasher?: ((hash: Hash) => Hasher) | undefined;
    /** Stops reading the message and the key lookups, and rejects with `signal.reason`. */
    signal?: AbortSignal | undefined;
  };
}

/**
 * Verifies every DKIM-Signature field of a message, as RFC 6376, RFC 8301, and RFC 8463 describe.
 * It resolves to one result per field, in header order. If the message has no signatures, the
 * array is empty. `verify` reads the body once, whatever the number of signatures, and looks up
 * the keys while it reads.
 *
 * The results use the values of RFC 8601. A body or signature that doesn't match gives `fail`.
 * An rsa-sha1 signature or a short RSA key gives `policy`, and a signature that can't be
 * processed gives `neutral`. A missing, revoked, or unusable key gives `permerror`, and a DNS
 * failure gives `temperror`. The promise rejects only for invalid options, a failing message
 * stream, or an aborted `signal`.
 *
 * @example
 * ```ts
 * import * as Dns from '@portable/dns';
 * import * as Dkim from '@portable/dkim';
 *
 * const results = await Dkim.verify(request.body!, {
 *   resolver: Dns.create(),
 *   signal: AbortSignal.timeout(10_000),
 * });
 * for (const r of results) {
 *   console.log(`dkim=${r.result} header.d=${r.domain} header.s=${r.selector}`);
 * }
 * ```
 */
export async function verify(message: Message, options: verify.Options): Promise<Result[]> {
  assertResolver(options.resolver);
  const now = toDate(options.now);
  const { header, body } = await splitMessage(message, options.signal);
  const plan = planVerify(parseFields(toBinary(header)), { ...options, now });
  const digests = await hashBody(body, plan.requests, options.hasher);
  options.signal?.throwIfAborted();
  return plan.finish(digests);
}

/**
 * Reads the DKIM-Signature fields, starts the key lookups and returns the body hashes the
 * signatures need, with the step that checks them once the body is hashed. `MailAuth.authenticate`
 * uses it to hash the body once for DKIM, ARC, and the seal.
 */
export function planVerify(fields: readonly Field[], options: verify.Options): Plan<Result[]> {
  const { resolver, minKeyBits = 1024, maxSignatures = 10, signal } = options;
  assertMaxSignatures(maxSignatures);
  const now = toDate(options.now);
  const signatures = fields
    .filter((field) => field.name === 'dkim-signature')
    .map((field, index) => {
      const signature = prepare(field, now);
      if (index >= maxSignatures && !signature.outcome) {
        signature.outcome = { result: 'neutral', reason: 'too many signatures' };
        signature.result.result = 'neutral';
        signature.result.reason = 'too many signatures';
      }
      return signature;
    });
  const pending = signatures.filter((signature) => !signature.outcome);
  const keys = new Map<string, Promise<KeyRecord>>();
  for (const { keyName } of pending) {
    if (keys.has(keyName)) {
      continue;
    }
    const key = fetchKey(resolver, keyName, signal);
    key.catch(() => {});
    keys.set(keyName, key);
  }

  const finish = (digests: ReadonlyMap<string, BodyDigest>) =>
    Promise.all(
      signatures.map(async (signature) => {
        if (signature.outcome) {
          return signature.result;
        }
        const { result } = signature;
        const digest = digests.get(bodyHashKey(signature.body))!;
        const { length } = signature.body;
        if (length !== undefined) {
          result.bodyLength = length;
          result.unsignedBodyBytes = Math.max(0, digest.total - length);
        }
        const outcome =
          length !== undefined && length > digest.total
            ? { result: 'neutral' as const, reason: 'l= is longer than the body' }
            : !Bytes.equal(digest.digest, signature.bodyHash)
              ? { result: 'fail' as const, reason: 'body hash did not verify' }
              : await check(signature, fields, await keys.get(signature.keyName)!, minKeyBits);
        result.result = outcome.result;
        if (outcome.reason) {
          result.reason = outcome.reason;
        }
        if ('cause' in outcome) {
          result.cause = outcome.cause;
        }
        return result;
      }),
    );
  return { requests: pending.map((signature) => signature.body), finish };
}

function assertMaxSignatures(value: number): void {
  if (!(value >= 0)) {
    throw new RangeError(`options.maxSignatures must be 0 or more, got ${value}.`);
  }
}
