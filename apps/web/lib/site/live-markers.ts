const EDGE = "⁤";
const DIGITS = ["⁠", "⁡", "⁢", "⁣"] as const;
const MARKER = /⁤([⁠-⁣]+)⁤/g;

export const LIVE_MESSAGE = "mon-live";

export function encodeRef(ref: string): string {
  let out = EDGE;
  for (let i = 0; i < ref.length; i += 1) {
    const code = ref.charCodeAt(i) & 0xff;
    out += DIGITS[(code >> 6) & 3]! + DIGITS[(code >> 4) & 3]! + DIGITS[(code >> 2) & 3]! + DIGITS[code & 3]!;
  }
  return out + EDGE;
}

function decodePayload(payload: string): string {
  let out = "";
  for (let i = 0; i + 3 < payload.length; i += 4) {
    let code = 0;
    for (let k = 0; k < 4; k += 1) code = (code << 2) | (payload.charCodeAt(i + k) - 0x2060);
    out += String.fromCharCode(code);
  }
  return out;
}

export function refsIn(text: string): string[] {
  const refs: string[] = [];
  for (const match of text.matchAll(MARKER)) refs.push(decodePayload(match[1]!));
  return refs;
}

export const stripMarkers = (text: string) => text.replace(MARKER, "");

const SKIP_LAST = /^(href|[a-z0-9]+Href|icon|date|id|capacity|price|shown|slug|value|minutes|readMin|minRead|size|[a-z]+Options|prefixes|link|email|phone|tiktok|facebook|instagram|youtube|service|cat|pos|type|section|time|de|en|ar|tr)$/;

export function markable(slot: string, kind: string): boolean {
  if (kind !== "text" && kind !== "textarea") return false;
  if (slot.startsWith("layout.") || slot.startsWith("meta.")) return false;
  return !SKIP_LAST.test(slot.split(".").pop() ?? "");
}

export function markValue(section: string, slot: string, value: string): string {
  const trimmed = value.replace(/\s+$/, "");
  return trimmed.trim() ? `${trimmed}${encodeRef(`${section}|${slot}`)}` : value;
}
