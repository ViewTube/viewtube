/** For MongoDB's `$regex`, which rejects the `\uXXXX` escapes that `RegExp.escape` can produce. */
export const escapeRegExp = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
