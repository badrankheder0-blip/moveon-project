/**
 * "1,5 MB" on a German page, "1.5 MB" on an English one: a file size with the
 * decimal sign of the page's language (Arabic keeps Latin digits, as the rest
 * of the site does). Read from <html lang>, so it works in any component.
 */
export function fileSize(bytes: number): string {
  const lang = typeof document !== "undefined" ? document.documentElement.lang || "de" : "de";
  const tag = lang === "ar" ? "ar-u-nu-latn" : lang;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toLocaleString(tag, { maximumFractionDigits: 1 })} MB`;
}
