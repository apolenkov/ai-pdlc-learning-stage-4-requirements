/** Code-point order: identical on every machine and locale, unlike localeCompare. */
export function byCodePoint(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
