"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import type { Locale } from "@/lib/i18n/config";
import { encodeRef, LIVE_MESSAGE, refsIn, stripMarkers } from "@/lib/site/live-markers";

type Mode = "edit" | "browse";

interface Hit {
  ref: string;
  kind: "text" | "image";
  rect: DOMRect;
  value: string;
}

interface Tracked {
  node: Text;
  ref: string;
}

interface Box {
  key: string;
  ref: string;
  top: number;
  left: number;
  width: number;
  height: number;
}

type Incoming =
  | { type: "mode"; mode: Mode }
  | { type: "patch"; ref: string; value: string }
  | { type: "refresh" }
  | { type: "navigate"; path: string }
  | { type: "focus"; ref: string | null };

const EXIT_TEXT: Record<Locale, [string, string]> = {
  de: ["Entwurfsvorschau", "Beenden"],
  en: ["Draft preview", "Exit"],
  ar: ["معاينة المسودات", "خروج"],
  tr: ["Taslak önizleme", "Çık"],
};

function textRect(node: Text): DOMRect | null {
  const range = document.createRange();
  range.selectNodeContents(node);
  const rect = range.getBoundingClientRect();
  return rect.width || rect.height ? rect : null;
}

function caretText(x: number, y: number): Text | null {
  const doc = document as Document & {
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node } | null;
  };
  const node = doc.caretRangeFromPoint?.(x, y)?.startContainer ?? doc.caretPositionFromPoint?.(x, y)?.offsetNode ?? null;
  return node && node.nodeType === Node.TEXT_NODE ? (node as Text) : null;
}

const within = (rect: DOMRect, x: number, y: number, pad: number) => x >= rect.left - pad && x <= rect.right + pad && y >= rect.top - pad && y <= rect.bottom + pad;

function subtreeRef(el: Element): { ref: string; node: Text } | null {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let found: { ref: string; node: Text } | null = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const refs = refsIn((node as Text).data);
    for (const ref of refs) {
      if (found && found.ref !== ref) return null;
      found ??= { ref, node: node as Text };
    }
  }
  return found;
}

function normalise(url: string): string {
  try {
    const parsed = new URL(url, window.location.href);
    if (parsed.pathname === "/_next/image") {
      const inner = parsed.searchParams.get("url");
      if (inner) return normalise(inner);
    }
    return parsed.origin === window.location.origin ? `${parsed.pathname}${parsed.search}` : parsed.href;
  } catch {
    return url;
  }
}

const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "TEXTAREA"]);

function sameBoxes(a: Box[], b: Box[]): boolean {
  return a.length === b.length && a.every((box, i) => {
    const other = b[i];
    return !!other && box.key === other.key && box.top === other.top && box.left === other.left && box.width === other.width && box.height === other.height;
  });
}

function pageZoom(): number {
  let zoom = 1;
  for (const el of [document.documentElement, document.body]) {
    const value = Number.parseFloat(getComputedStyle(el).getPropertyValue("zoom"));
    if (Number.isFinite(value) && value > 0) zoom *= value;
  }
  return zoom;
}

function visible(node: Text): boolean {
  const parent = node.parentElement;
  if (!parent) return false;
  const check = (parent as Element & { checkVisibility?: (options: { opacityProperty: boolean; visibilityProperty: boolean }) => boolean }).checkVisibility;
  return check ? check.call(parent, { opacityProperty: true, visibilityProperty: true }) : true;
}

const itemOf = (ref: string) => ref.replace(/\.[^.|]+$/, "");
const groupOf = (ref: string) => {
  const [section = "", slot = ""] = ref.split("|");
  return `${section}|${slot.split(".")[0] ?? ""}`;
};

function pickRef(el: Element, refs: string[], tracked: Tracked[]): string {
  if (refs.length < 2) return refs[0] ?? "";
  for (let node: Element | null = el, depth = 0; node && depth < 10; node = node.parentElement, depth += 1) {
    const scope = node;
    const inside = tracked.filter((item) => scope.contains(item.node)).map((item) => item.ref);
    if (!inside.length) continue;
    const items = new Set(inside.map(itemOf));
    const groups = new Set(inside.map(groupOf));
    const hit = refs.find((ref) => items.has(itemOf(ref))) ?? refs.find((ref) => groups.has(groupOf(ref)));
    if (hit) return hit;
  }
  const sections = new Set(tracked.map((item) => item.ref.split("|")[0]));
  return refs.find((ref) => sections.has(ref.split("|")[0])) ?? refs[0] ?? "";
}

function mediaUrls(el: Element): string[] {
  const urls: string[] = [];
  if (el instanceof HTMLImageElement) urls.push(el.currentSrc, el.src);
  if (el instanceof HTMLVideoElement) {
    urls.push(el.currentSrc, el.src, el.poster);
    el.querySelectorAll("source").forEach((source) => urls.push(source.src));
  }
  const background = getComputedStyle(el).backgroundImage;
  for (const match of background.matchAll(/url\(["']?([^"')]+)["']?\)/g)) urls.push(match[1]!);
  return urls.filter(Boolean);
}

export function LiveEditBridge({ locale, images, edited }: { locale: Locale; images: Record<string, string[]>; edited: string[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const [framed, setFramed] = useState(false);
  const [mode, setMode] = useState<Mode>("edit");
  const [hover, setHover] = useState<Hit | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [zoom, setZoom] = useState(1);
  const tracked = useRef<Tracked[]>([]);
  const overlay = useRef<HTMLDivElement>(null);
  const modeRef = useRef<Mode>("edit");
  const editedSet = useMemo(() => new Set(edited), [edited]);
  const imageMap = useMemo(() => {
    const map = new Map<string, string[]>();
    if (typeof window === "undefined") return map;
    for (const [url, refs] of Object.entries(images)) map.set(normalise(url), refs);
    return map;
  }, [images]);
  const admin = pathname.split("/")[2] === "admin";

  const post = useCallback((message: Record<string, unknown>) => {
    window.parent.postMessage({ source: LIVE_MESSAGE, ...message }, window.location.origin);
  }, []);

  useEffect(() => {
    setFramed(window.parent !== window);
  }, []);

  const scan = useCallback(() => {
    const list: Tracked[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => (SKIP_TAGS.has(node.parentElement?.tagName ?? "") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      for (const ref of refsIn((node as Text).data)) list.push({ node: node as Text, ref });
    }
    tracked.current = list;
  }, []);

  const measure = useCallback(() => {
    const next: Box[] = [];
    const height = window.innerHeight;
    tracked.current.forEach(({ node, ref }, i) => {
      if (!node.isConnected || !visible(node)) return;
      const rect = textRect(node);
      if (!rect || rect.bottom < -40 || rect.top > height + 40) return;
      next.push({ key: `${ref}-${i}`, ref, top: Math.round(rect.top), left: Math.round(rect.left), width: Math.round(rect.width), height: Math.round(rect.height) });
    });
    setBoxes((prev) => (sameBoxes(prev, next) ? prev : next));
    setZoom(pageZoom());
  }, []);

  const hitAt = useCallback(
    (x: number, y: number, target: EventTarget | null): Hit | null => {
      const caret = caretText(x, y);
      if (caret) {
        const refs = refsIn(caret.data);
        const rect = textRect(caret);
        if (refs[0] && rect && within(rect, x, y, 4)) return { ref: refs[0], kind: "text", rect, value: stripMarkers(caret.data) };
      }
      let el = target instanceof Element ? target : null;
      for (let depth = 0; el && depth < 4; depth += 1, el = el.parentElement) {
        for (const url of mediaUrls(el)) {
          const refs = imageMap.get(normalise(url));
          if (refs?.[0]) return { ref: pickRef(el, refs, tracked.current), kind: "image", rect: el.getBoundingClientRect(), value: url };
        }
        if (depth < 3 && el !== document.body) {
          const found = subtreeRef(el);
          if (found) return { ref: found.ref, kind: "text", rect: el.getBoundingClientRect(), value: stripMarkers(found.node.data) };
        }
      }
      return null;
    },
    [imageMap],
  );

  useEffect(() => {
    if (!framed || admin) return;
    post({ type: "ready", path: `${window.location.pathname}${window.location.search}`, title: document.title });
  }, [framed, admin, pathname, post]);

  useEffect(() => {
    if (!framed || admin) return;
    let frame = 0;
    let timer = 0;
    const remeasure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    const rescan = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        scan();
        measure();
      }, 250);
    };
    rescan();
    const observer = new MutationObserver((records) => {
      if (records.every((record) => overlay.current?.contains(record.target))) return;
      rescan();
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    window.addEventListener("scroll", remeasure, { passive: true, capture: true });
    window.addEventListener("resize", remeasure);
    window.addEventListener("transitionend", remeasure, true);
    window.addEventListener("animationend", remeasure, true);
    void document.fonts?.ready.then(remeasure);
    const tick = window.setInterval(remeasure, 1000);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", remeasure, { capture: true });
      window.removeEventListener("resize", remeasure);
      window.removeEventListener("transitionend", remeasure, true);
      window.removeEventListener("animationend", remeasure, true);
      window.clearInterval(tick);
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [framed, admin, scan, measure, edited]);

  useEffect(() => {
    if (!framed || admin) return;
    const onMove = (event: MouseEvent) => {
      if (modeRef.current !== "edit") return setHover(null);
      setHover(hitAt(event.clientX, event.clientY, event.target));
    };
    const onClick = (event: MouseEvent) => {
      if (modeRef.current !== "edit") return;
      const hit = hitAt(event.clientX, event.clientY, event.target);
      if (!hit) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      setFocus(hit.ref);
      post({ type: "select", ref: hit.ref, kind: hit.kind, value: hit.value });
    };
    const onLeave = () => setHover(null);
    window.addEventListener("mousemove", onMove, { passive: true });
    window.addEventListener("click", onClick, { capture: true });
    document.documentElement.addEventListener("mouseleave", onLeave);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("click", onClick, { capture: true });
      document.documentElement.removeEventListener("mouseleave", onLeave);
    };
  }, [framed, admin, hitAt, post]);

  useEffect(() => {
    if (!framed || admin) return;
    const onMessage = (event: MessageEvent<unknown>) => {
      if (event.origin !== window.location.origin || event.source !== window.parent) return;
      const data = event.data as ({ source?: string } & Incoming) | null;
      if (!data || data.source !== LIVE_MESSAGE) return;
      if (data.type === "mode") {
        modeRef.current = data.mode;
        setMode(data.mode);
        setHover(null);
      } else if (data.type === "patch") {
        for (const item of tracked.current) {
          if (item.ref !== data.ref || !item.node.isConnected) continue;
          const refs = refsIn(item.node.data);
          if (refs.length !== 1) continue;
          item.node.data = data.value.trim() ? `${data.value}${encodeRef(data.ref)}` : ` ${encodeRef(data.ref)}`;
        }
        requestAnimationFrame(measure);
      } else if (data.type === "refresh") {
        router.refresh();
      } else if (data.type === "navigate") {
        if (data.path.startsWith("/") && !data.path.startsWith("//")) router.push(data.path);
      } else if (data.type === "focus") {
        setFocus(data.ref);
        const target = tracked.current.find((item) => item.ref === data.ref && item.node.isConnected);
        target?.node.parentElement?.scrollIntoView({ block: "center", behavior: "smooth" });
        window.setTimeout(measure, 500);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [framed, admin, router, measure]);

  if (admin) return null;

  if (!framed) {
    const [label, exit] = EXIT_TEXT[locale];
    return (
      <div style={{ position: "fixed", insetInlineStart: 16, bottom: 16, zIndex: 2147483000, display: "flex", alignItems: "center", gap: 10, padding: "8px 8px 8px 14px", borderRadius: 999, background: "#17191a", color: "#ffffff", fontSize: 12.5, fontWeight: 600, boxShadow: "0 12px 30px #00000040" }}>
        <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#ffcb08" }} />
        {label}
        <a href={`/api/live-preview?exit=1&path=${encodeURIComponent(pathname)}`} style={{ padding: "5px 12px", borderRadius: 999, background: "#ffffff", color: "#17191a", textDecoration: "none" }}>
          {exit}
        </a>
      </div>
    );
  }

  if (mode !== "edit") return null;

  const outline = (box: { top: number; left: number; width: number; height: number }, style: CSSProperties): CSSProperties => ({
    position: "fixed",
    top: box.top / zoom - 3,
    left: box.left / zoom - 3,
    width: box.width / zoom + 6,
    height: box.height / zoom + 6,
    borderRadius: 4,
    pointerEvents: "none",
    ...style,
  });

  return (
    <div ref={overlay} aria-hidden="true" style={{ position: "fixed", inset: 0, pointerEvents: "none", zIndex: 2147483000 }}>
      {boxes.map((box) => (
        <div
          key={box.key}
          style={outline(
            box,
            box.ref === focus
              ? { outline: "2px solid #d71635", background: "#d7163514" }
              : editedSet.has(box.ref)
                ? { outline: "1.5px solid #e0b100", background: "#ffcb0826" }
                : { outline: "1px dashed #d7163555" },
          )}
        />
      ))}
      {hover ? (
        <div style={outline(hover.rect, { outline: "2px solid #d71635", background: hover.kind === "image" ? "#d7163522" : "transparent" })}>
          <span style={{ position: "absolute", top: -22, insetInlineStart: 0, padding: "2px 8px", borderRadius: 4, background: "#d71635", color: "#ffffff", fontSize: 11, fontWeight: 700, whiteSpace: "nowrap", fontFamily: "system-ui, sans-serif" }}>
            ✎ {hover.ref.split("|")[1]}
          </span>
        </div>
      ) : null}
    </div>
  );
}
