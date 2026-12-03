const special = /[\0-\x20/\\?#%@:[\]]/;

/**
 * Converts a domain to lower-case ASCII. The URL host parser cuts a host at `/`, `?`, or `#`,
 * percent-decodes it, and removes tabs and newlines. For that reason, `hostToAscii` first returns
 * `undefined` if the domain contains a space, a control character, or a character with a special
 * meaning in a URL authority. It lowercases a domain of printable ASCII. It passes any other domain
 * to the parser, which applies UTS #46 with the runtime's own tables, and returns `undefined` if
 * the parser rejects it. Unlike `toAscii` and `toUnicode`, it doesn't check `xn--` labels in ASCII
 * input or apply the bidi rule.
 */
export function hostToAscii(domain: string): string | undefined {
  if (special.test(domain)) {
    return undefined;
  }
  if (/^[\x21-\x7e]*$/.test(domain)) {
    return domain.toLowerCase();
  }
  try {
    return new URL(`http://${domain}/`).hostname;
  } catch {
    return undefined;
  }
}
