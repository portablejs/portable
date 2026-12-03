import type { Record } from './log.js';

function show(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (value instanceof Error) {
    return value.stack ?? String(value);
  }
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

/**
 * Returns a record's arguments as one line of text. It replaces format specifiers as Node's
 * `util.format` does, except that it writes objects with `JSON.stringify` instead of
 * `util.inspect`. Each `%s`, `%d`, `%i`, `%f`, `%j`, `%o`, or `%O` in the first argument is
 * replaced with the next argument. It drops `%c` and its argument, and appends the remaining
 * arguments after spaces. Errors are written as their stack. If a format string has no arguments
 * after it, it is returned unchanged.
 *
 * @example
 * ```ts
 * Log.subscribe((record) => lines.push(Log.format(record)));
 * ```
 */
export function format(record: Record): string {
  const { args } = record;
  const first = args[0];
  let text = '';
  let next = 0;
  if (typeof first === 'string' && args.length === 1) {
    return first;
  }
  if (typeof first === 'string') {
    next = 1;
    let from = 0;
    for (
      let at = first.indexOf('%');
      at !== -1 && at < first.length - 1;
      at = first.indexOf('%', from)
    ) {
      const type = first[at + 1]!;
      text += first.slice(from, at);
      from = at + 2;
      if (type === '%') {
        text += '%';
      } else if (!'sdifjoOc'.includes(type) || next >= args.length) {
        text += first.slice(at, at + 2);
      } else {
        const value = args[next++];
        if (type === 'd' || type === 'f') {
          text += Number(value);
        } else if (type === 'i') {
          text += Math.trunc(Number(value));
        } else if (type !== 'c') {
          text += show(value);
        }
      }
    }
    text += first.slice(from);
  } else if (args.length > 0) {
    text = show(first);
    next = 1;
  }
  for (; next < args.length; next++) {
    text += ` ${show(args[next])}`;
  }
  return text;
}
