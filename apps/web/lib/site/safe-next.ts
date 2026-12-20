/**
 * The page to go to after signing in (`?next=`), only when it is a page of
 * this site. Browsers read `/\evil.com` and a path with a tab or line break in
 * it as a link to another site, so a plain "starts with /" check would make
 * the sign-in page an open redirect: anything with a backslash or a control
 * character is refused, and what is left must resolve to this site's origin.
 */
export function safeNextPath(next: string | null | undefined): string | null {
  if (!next || !next.startsWith("/") || next.startsWith("//")) return null;
  for (const char of next) {
    const code = char.charCodeAt(0);
    if (char === "\\" || code < 0x20 || code === 0x7f) return null;
  }
  try {
    const url = new URL(next, window.location.origin);
    if (url.origin !== window.location.origin) return null;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}
