/** True for an https:// URL with a host and no user info, query, fragment or whitespace. */
export function isCredentialFreeHttpsUrl(value: string): boolean {
  if (/\s/u.test(value)) return false;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  return parsed.protocol === "https:" && parsed.hostname !== ""
    && parsed.username === "" && parsed.password === ""
    && parsed.search === "" && parsed.hash === "";
}
