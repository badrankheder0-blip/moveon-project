"use client";

import { useQuery } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { AdminShell } from "@/app/components/admin/AdminShell";
import { FilterSelect, type FilterOption } from "@/app/components/admin/FilterSelect";
import { ADMIN_PATHS } from "@/lib/admin/nav";
import { useText } from "@/lib/admin/text";
import { useApi } from "@/lib/api";
import { useI18n } from "@/lib/i18n/provider";
import { LIVE_MESSAGE } from "@/lib/site/live-markers";

import { ALL_LOCALES, LOCALE_NAMES, useContent, type Loc } from "../_lib/cms";
import { usePageSubnav } from "../_lib/subnav";
import { BackLink, KIT_TEXT, PAGE_INFO, pageName, useMatch } from "../_lib/ui";
import { LivePanel, type Mode, type Outgoing, type Selection } from "./LivePanel";
import { TEXT } from "./live-text";

type Device = "desktop" | "tablet" | "phone";

type Incoming = { type: "ready"; path: string; title: string } | { type: "select"; ref: string; kind: "text" | "image"; value: string };

const DEVICE_WIDTH: Record<Device, string> = { desktop: "100%", tablet: "820px", phone: "390px" };

const EXIT_URL = "/api/live-preview?exit=1&quiet=1";

let openEditors = 0;

function exitPreview() {
  void fetch(EXIT_URL, { keepalive: true, cache: "no-store", credentials: "same-origin" }).catch(() => undefined);
}

function useExitOnLeave() {
  useEffect(() => {
    openEditors += 1;
    window.addEventListener("pagehide", exitPreview);
    return () => {
      openEditors -= 1;
      window.removeEventListener("pagehide", exitPreview);
      window.setTimeout(() => {
        if (openEditors === 0) exitPreview();
      }, 0);
    };
  }, []);
}

function isLoc(value: string | undefined): value is Loc {
  return ALL_LOCALES.some((loc) => loc === value);
}

function splitPath(path: string, fallback: Loc): { lang: Loc; route: string } {
  const [pathname = "/"] = path.split(/[?#]/);
  const [, first, ...rest] = pathname.split("/");
  if (!isLoc(first)) return { lang: fallback, route: pathname || "/" };
  const route = `/${rest.filter(Boolean).join("/")}`;
  return { lang: first, route };
}

const sitePath = (lang: Loc, route: string) => `/${lang}${route === "/" ? "" : route}`;

function safeStart(value: string | null): string | null {
  return value && value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\") ? value : null;
}

export default function LiveEditingPage() {
  return (
    <Suspense fallback={null}>
      <LiveEditingFrame />
    </Suspense>
  );
}

function LiveEditingFrame() {
  const tx = useText(TEXT);
  const subnav = usePageSubnav(null);
  return (
    <AdminShell view="pages" pages={subnav} crumb={tx("title")} wide>
      <LiveEditor />
    </AdminShell>
  );
}

function LiveEditor() {
  const tx = useText(TEXT);
  const kx = useText(KIT_TEXT);
  const { locale } = useI18n();
  const { sdk } = useApi();
  const params = useSearchParams();
  const router = useRouter();
  const c = useContent();
  const stack = useMatch("(max-width: 1099px)");
  const frame = useRef<HTMLIFrameElement>(null);
  const adminLang: Loc = isLoc(locale) ? locale : "de";

  const [load, setLoad] = useState(() => ({ path: safeStart(params.get("path")) ?? sitePath(adminLang, "/"), n: 0 }));
  const [path, setPath] = useState(load.path);
  const [ready, setReady] = useState(false);
  const [device, setDevice] = useState<Device>("desktop");
  const [mode, setMode] = useState<Mode>("edit");
  const [selected, setSelected] = useState<Selection | null>(null);
  const modeRef = useRef<Mode>(mode);
  const pathRef = useRef(path);
  const readyRef = useRef(false);

  useExitOnLeave();

  const token = useQuery({
    queryKey: ["admin", "site", "preview-token"],
    queryFn: () => sdk.http.post<{ token: string; expiresAt: string }>("/api/site/editor/preview-token", {}),
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const send = useCallback((message: Outgoing) => {
    frame.current?.contentWindow?.postMessage({ source: LIVE_MESSAGE, ...message }, window.location.origin);
  }, []);

  useEffect(() => {
    const onMessage = (event: MessageEvent<unknown>) => {
      if (event.origin !== window.location.origin || !frame.current || event.source !== frame.current.contentWindow) return;
      const data = event.data as ({ source?: unknown } & Incoming) | null;
      if (!data || typeof data !== "object" || data.source !== LIVE_MESSAGE) return;
      if (data.type === "ready") {
        if (data.path !== pathRef.current) setSelected(null);
        pathRef.current = data.path;
        readyRef.current = true;
        setPath(data.path);
        setReady(true);
        send({ type: "mode", mode: modeRef.current });
      } else if (data.type === "select") {
        const [section, slot] = data.ref.split("|");
        if (section && slot) setSelected({ section, slot });
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [send]);

  const firstDrafts = useRef(true);
  useEffect(() => {
    if (firstDrafts.current) {
      firstDrafts.current = false;
      return;
    }
    const timer = window.setTimeout(() => send({ type: "refresh" }), 200);
    return () => window.clearTimeout(timer);
  }, [c.drafts, send]);

  const { lang, route } = splitPath(path, adminLang);

  const reload = (next: string) => {
    readyRef.current = false;
    setReady(false);
    setSelected(null);
    setLoad((prev) => ({ path: next, n: prev.n + 1 }));
  };

  const go = (next: string) => {
    if (next === pathRef.current) return;
    setSelected(null);
    if (readyRef.current) {
      pathRef.current = next;
      setPath(next);
      send({ type: "navigate", path: next });
    } else reload(next);
  };

  const changeMode = (next: Mode) => {
    modeRef.current = next;
    setMode(next);
    send({ type: "mode", mode: next });
  };

  const pageOptions = useMemo(() => {
    const seen = new Set<string>();
    const options: FilterOption<string>[] = [];
    for (const [section, info] of Object.entries(PAGE_INFO)) {
      if (section === "chrome" || seen.has(info.route)) continue;
      seen.add(info.route);
      options.push({ value: info.route, label: info.route === "/" ? tx("homePage") : pageName(section, adminLang) });
    }
    if (!seen.has(route)) options.unshift({ value: route, label: `${tx("otherPage")} · ${route}` });
    return options;
  }, [route, tx, adminLang]);

  const langOptions: FilterOption<Loc>[] = ALL_LOCALES.map((loc) => ({ value: loc, label: LOCALE_NAMES[loc] }));
  const src = token.data ? `/api/live-preview?token=${encodeURIComponent(token.data.token)}&path=${encodeURIComponent(load.path)}` : null;
  const tabHref = token.data ? `/api/live-preview?token=${encodeURIComponent(token.data.token)}&path=${encodeURIComponent(path)}` : undefined;

  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <BackLink label={tx("toPages")} rtl={locale === "ar"} onClick={() => router.push(`/${locale}${ADMIN_PATHS.pages}`)} />
        <div className="a-page-head" style={{ display: "block" }}>
          <h1 style={{ lineHeight: 1.2 }}>{tx("title")}</h1>
          <p style={{ maxWidth: 760 }}>{tx("sub")}</p>
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: 10, border: "1px solid #e3e5de", borderRadius: 12, background: "#ffffff" }}>
        <FilterSelect label={tx("page")} value={route} options={pageOptions} onChange={(next) => go(sitePath(lang, next))} />
        <FilterSelect label={tx("siteLang")} value={lang} options={langOptions} onChange={(next) => go(sitePath(next, route))} />
        <Segmented<Device>
          value={device}
          onChange={setDevice}
          items={[
            { value: "desktop", label: tx("desktop"), icon: "M3 5h18v11H3zM8 20h8M12 16v4" },
            { value: "tablet", label: tx("tablet"), icon: "M6 3h12v18H6zM11 18h2" },
            { value: "phone", label: tx("phone"), icon: "M8 3h8v18H8zM11 18h2" },
          ]}
        />
        <Segmented<Mode>
          value={mode}
          onChange={changeMode}
          items={[
            { value: "edit", label: tx("modeEdit"), icon: "M4 20h4L19 9l-4-4L4 16zM14 6l4 4" },
            { value: "browse", label: tx("modeBrowse"), icon: "M5 3l14 8-6 2-3 6z", title: tx("modeHint") },
          ]}
        />
        <span style={{ display: "flex", gap: 8, marginInlineStart: "auto" }}>
          <button type="button" className="a-btn is-line is-sm" onClick={() => reload(path)}>
            {tx("reload")}
          </button>
          {tabHref ? (
            <a className="a-btn is-line is-sm" href={tabHref} target="_blank" rel="noopener noreferrer">
              {tx("openTab")}
            </a>
          ) : null}
        </span>
      </div>

      {token.isError || c.error ? <p role="alert" className="a-note is-error">{token.isError ? tx("tokenFailed") : kx("loadFailed")}</p> : null}

      <div style={{ display: "grid", gridTemplateColumns: stack ? "minmax(0,1fr)" : "minmax(0,1fr) 340px", gap: 16, alignItems: "start" }}>
        <div style={{ position: "relative", display: "flex", justifyContent: "center", padding: device === "desktop" ? 0 : 16, border: "1px solid #e3e5de", borderRadius: 12, background: device === "desktop" ? "#ffffff" : "#eceee8", overflow: "auto" }}>
          {src ? (
            <iframe
              key={load.n}
              ref={frame}
              src={src}
              title={tx("title")}
              style={{
                display: "block",
                width: DEVICE_WIDTH[device],
                maxWidth: "100%",
                height: "max(560px, calc(100vh - 290px))",
                border: device === "desktop" ? 0 : "1px solid #d9dcd4",
                borderRadius: device === "desktop" ? 12 : 18,
                background: "#ffffff",
                boxShadow: device === "desktop" ? "none" : "0 18px 40px #1d22201f",
              }}
            />
          ) : (
            <div style={{ height: "max(560px, calc(100vh - 290px))" }} />
          )}
          {!ready && !token.isError ? (
            <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", background: "#ffffffcc", borderRadius: 12, fontSize: 13, color: "#4a514d" }}>{tx("loading")}</div>
          ) : null}
        </div>

        <aside
          style={{
            position: stack ? "static" : "sticky",
            top: 84,
            maxHeight: stack ? undefined : "calc(100vh - 110px)",
            overflowY: "auto",
            padding: 14,
            background: "#ffffff",
            border: "1px solid #e3e5de",
            borderRadius: 12,
            boxShadow: "0 12px 36px #202a2308",
          }}
        >
          {c.loading ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div className="a-skel" style={{ width: "70%" }} />
              <div className="a-skel" style={{ width: "90%" }} />
              <div className="a-skel" style={{ width: "50%" }} />
            </div>
          ) : (
            <LivePanel key={route} c={c} lang={lang} route={route} selected={selected} onSelect={setSelected} send={send} />
          )}
        </aside>
      </div>
    </section>
  );
}

function Segmented<V extends string>({ value, onChange, items }: { value: V; onChange: (next: V) => void; items: { value: V; label: string; icon: string; title?: string }[] }) {
  return (
    <div role="group" style={{ display: "inline-flex", padding: 3, border: "1px solid #e3e5de", borderRadius: 9, background: "#ffffff" }}>
      {items.map((item) => (
        <SegmentButton key={item.value} active={item.value === value} onClick={() => onChange(item.value)} title={item.title ?? item.label}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={item.icon} />
          </svg>
          {item.label}
        </SegmentButton>
      ))}
    </div>
  );
}

function SegmentButton({ active, onClick, title, children }: { active: boolean; onClick: () => void; title: string; children: ReactNode }) {
  const style: CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    minHeight: 32,
    padding: "0 11px",
    border: 0,
    borderRadius: 7,
    background: active ? "#252b28" : "transparent",
    color: active ? "#ffffff" : "#4a514d",
    fontSize: 12,
    fontWeight: 600,
    whiteSpace: "nowrap",
  };
  return (
    <button type="button" aria-pressed={active} title={title} onClick={onClick} style={style}>
      {children}
    </button>
  );
}
