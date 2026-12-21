"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { permissionFor } from "@/lib/access/staff-routes";
import { useDraftSummary, usePublishing } from "@/lib/admin/drafts";
import { forgetSignIn, signInExpired } from "@/lib/admin/session";
import { ADMIN_GROUPS, ADMIN_ICONS, ADMIN_PATHS, NAV_TEXT, type AdminView } from "@/lib/admin/nav";
import { useText } from "@/lib/admin/text";
import { pagePermissionsOf, useApi } from "@/lib/api";
import { ServerUnreachable } from "@/app/components/ServerUnreachable";
import { LOCALE_META, LOCALES, type Locale } from "@/lib/i18n/config";
import { useI18n } from "@/lib/i18n/provider";
import { useSiteSettings } from "@/lib/site/useSiteSettings";
import { useRealtimeEvent } from "@/lib/useRealtime";

/**
 * The admin dashboard's frame, as the admin prototype draws it: a floating
 * grey sidebar that collapses to icons (a drawer on phones), a sticky header
 * with the breadcrumb, the global search, the language and the signed-in
 * person, and a 1180px column for the screen itself.
 *
 * As with the old shell, none of this is the authorisation boundary: the edge
 * middleware keeps people out of /admin, and every endpoint checks the
 * capability again. A section someone may not open is simply not shown.
 */

/** The menu's scroll position, carried from one page's shell to the next. */
let navScroll = 0;

const SIDE_KEY = "mon.admin.side";
const AVATAR_COLOURS = ["#d71635", "#252b28", "#3f705a", "#a0661c", "#3d5a99", "#7a3e8f"];
const CHEVRON = "M6 9l6 6 6-6";
const NEXT = "M9 18l6-6-6-6";
const PREV = "M15 18l-6-6 6-6";

// ── Toasts ────────────────────────────────────────────────────────────────

const ToastContext = createContext<(message: string) => void>(() => undefined);

/** Shows a short confirmation at the bottom of the screen. */
export function useToast() {
  return useContext(ToastContext);
}

/** The badges: new orders, unread website messages and (for the owner) requests waiting for approval. */
interface AdminCounts {
  newOrders: number;
  unreadInbox: number;
  pendingApprovals?: number;
  /** Confirmed orders with no date yet. */
  undatedOrders?: number;
  /** Invoices drafted and not sent yet. */
  invoiceDrafts?: number;
  /** Orders holding more money than they bill. */
  refundsDue?: number;
  /** Company settings still holding an example value (the owner only). */
  companySamples?: string[];
}

/** One word per kind of example company value, however many settings hold it. */
const SAMPLE_WORD: Record<string, "s_iban" | "s_address" | "s_director" | "s_phone" | "s_vat"> = {
  "company.iban": "s_iban",
  "company.address": "s_address",
  "contact.address": "s_address",
  "company.managingDirector": "s_director",
  "company.phone": "s_phone",
  "contact.phone": "s_phone",
  "company.vatId": "s_vat",
};

function useAdminCounts(enabled: boolean) {
  const { sdk } = useApi();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["admin", "counts"],
    queryFn: () => sdk.http.get<AdminCounts>("/api/admin/counts"),
    enabled,
    refetchInterval: 30_000,
    staleTime: 15_000,
  });

  // An approval request made or decided anywhere: the owner's badge and every
  // open approvals list refresh at once rather than on the next poll.
  useRealtimeEvent("approval.changed", () => {
    void queryClient.invalidateQueries({ queryKey: ["admin", "counts"] });
    void queryClient.invalidateQueries({ queryKey: ["admin", "approvals"] });
  });

  return query;
}

/** The key of the Homepage editor's entry, shown only to those who may open it. */
export const HOME_SUB = "__home";

/** One page under Content editing in the sidebar; `edited` marks unpublished changes. */
export interface AdminSubPage {
  key: string;
  label: string;
  href: string;
  current: boolean;
  edited: boolean;
}

export function AdminShell({
  view,
  crumb,
  pages: subPages,
  wide,
  children,
}: {
  /** The section this screen belongs to; highlights it in the sidebar. */
  view: AdminView;
  /** What the breadcrumb shows after "Admin" — the section's name by default. */
  crumb?: string;
  /**
   * The website's pages, listed under Content editing while it is open (the
   * content screens know them; elsewhere only the Homepage link shows).
   */
  pages?: AdminSubPage[];
  wide?: boolean;
  children: ReactNode;
}) {
  const { user, loading, unreachable, isStaff, can, signOut } = useApi();
  const { locale, setLocale, t } = useI18n();
  const site = useSiteSettings();
  const tx = useText(NAV_TEXT);
  const router = useRouter();
  const pathname = usePathname();

  const [collapsed, setCollapsed] = useState(false);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const [drawer, setDrawer] = useState(false);
  const [langOpen, setLangOpen] = useState(false);
  const [usersOpen, setUsersOpen] = useState<boolean | null>(null);
  const [query, setQuery] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const [host, setHost] = useState("");
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const counts = useAdminCounts(isStaff).data;
  const drafts = useDraftSummary(isStaff).data;
  // The publish bar belongs to the pages whose changes it publishes (website,
  // prices, areas, services …); on an order or a quote it read as "this quote
  // is not saved". The sidebar's site status still shows the drafts everywhere.
  const onSettingsPage = /\/admin\/(einstellungen|rabatte|bewertungen|buchungsseite|gebiete|preise|leistungen|inhalte|kundennachrichten|faq|bilder|website)(\/|$)/.test(pathname ?? "");
  const publishing = usePublishing();
  const rtl = LOCALE_META[locale].dir === "rtl";
  const href = (path: string) => `/${locale}${path}`;
  const fresh = (target: string) => (event: ReactMouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    if (target.split(/[?#]/)[0] === pathname) {
      event.preventDefault();
      window.location.assign(target);
    }
    setDrawer(false);
  };

  useEffect(() => {
    setHost(window.location.host);
    try {
      setCollapsed(localStorage.getItem(SIDE_KEY) === "1");
    } catch {
      // Without storage the sidebar starts open each time.
    }
  }, []);

  // A session that ends or is demoted while the tab is open: the edge never
  // sees that, because no navigation happens.
  useEffect(() => {
    if (loading) return;
    if (!user) router.replace(`/${locale}/admin/anmelden?next=${encodeURIComponent(pathname)}`);
    else if (!isStaff) router.replace(`/${locale}/konto`);
    // "Keep me signed in" was unticked and the browser has closed since.
    else if (signInExpired()) {
      forgetSignIn();
      void signOut().then(() => router.replace(`/${locale}/admin/anmelden`));
    }
  }, [loading, user, isStaff, router, locale, pathname, signOut]);

  useEffect(() => {
    setDrawer(false);
    setLangOpen(false);
  }, [pathname]);

  // Each page mounts its own shell, so the menu would jump back to the top
  // on every click; the prototype's menu stays where it was, with the
  // current item in sight.
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = navRef.current;
    if (!el) return;
    el.scrollTop = navScroll;
    // The current item together with its open sub-pages.
    const active = el.querySelector<HTMLElement>('[aria-current="page"]')?.closest<HTMLElement>(".a-group > div");
    if (!active) return;
    const box = el.getBoundingClientRect();
    const row = active.getBoundingClientRect();
    if (row.top < box.top || row.bottom > box.bottom) active.scrollIntoView({ block: "nearest" });
  }, [pathname, loading, subPages?.length]);

  useEffect(() => {
    if (!drawer && !langOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setDrawer(false);
      setLangOpen(false);
    };
    const onDown = (event: MouseEvent) => {
      if (!(event.target as Element | null)?.closest("[data-a-lang]")) setLangOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [drawer, langOpen]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3400);
  }, []);

  const toggleSide = () => {
    setCollapsed((current) => {
      try {
        localStorage.setItem(SIDE_KEY, current ? "0" : "1");
      } catch {
        // Not remembered, which is all that is lost.
      }
      return !current;
    });
  };

  // A "selected pages" member sees exactly the pages ticked for them (Content
  // editing also opens the homepage editor, as in the prototype); everyone
  // else by capability. The capability is checked either way, and the API
  // enforces it again.
  const pages = pagePermissionsOf(user);
  const allowed = (key: AdminView) =>
    can(permissionFor(ADMIN_PATHS[key])) &&
    // The audit log is the owner's alone, whatever pages someone was given.
    (key !== "logs" || can("audit.read")) &&
    (pages === null ||
      pages.includes(key) ||
      (key === "home" && pages.includes("pages")) ||
      (key === "pages" && pages.includes("home")) ||
      // Their own approval requests come with the money pages that make them.
      (key === "approvals" && (pages.includes("invoices") || pages.includes("reports"))));
  const userKids = (["customers", "users"] as const).filter(allowed);
  const inUsers = userKids.some((key) => key === view);
  const usersExpanded = usersOpen ?? inUsers;

  const groups = ADMIN_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => (item === "usermgmt" ? userKids.length > 0 : allowed(item))),
  })).filter((group) => group.items.length > 0);

  const samples = [...new Set((counts?.companySamples ?? []).map((key) => SAMPLE_WORD[key]).filter((word) => word !== undefined))].map((word) => tx(word));

  const badge = (key: AdminView): number => {
    if (!counts) return 0;
    if (key === "orders") return counts.newOrders;
    if (key === "inbox") return counts.unreadInbox;
    if (key === "approvals") return counts.pendingApprovals ?? 0;
    // Drafts waiting to be sent and money owed back: both are the office's to act on.
    if (key === "invoices") return (counts.invoiceDrafts ?? 0) + (counts.refundsDue ?? 0);
    return 0;
  };

  const role = user?.role === "super_admin" ? tx("roleOwner") : user?.role === "admin" ? tx("roleAdmin") : tx("roleMember");
  const name = user?.fullName?.trim() || user?.email || "";
  // The prototype's avatar: first letters of the first two words, and a
  // colour picked by a string hash of the email.
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0])
      .join("")
      .toUpperCase() || "·";
  const colour = AVATAR_COLOURS[[...(user?.email ?? "")].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 0) % AVATAR_COLOURS.length];

  const nav = (inDrawer: boolean) => {
    const open = inDrawer || !collapsed;
    return groups.map((group) => (
      <div key={group.key} className="a-group">
        {open ? <span className="a-group-label">{tx(group.key)}</span> : <span className="a-group-rule" />}
        {group.items.map((item) => {
          // A group with one page in it (customer service sees only Kunden) is just that page.
          const only = item === "usermgmt" && userKids.length === 1 ? userKids[0]! : null;
          if (item === "usermgmt" && !only) {
            const highlight = inUsers && (!open || !usersExpanded);
            return (
              <div key={item}>
                <button
                  type="button"
                  className="a-nav"
                  title={tx("usermgmt")}
                  aria-label={tx("usermgmt")}
                  aria-expanded={usersExpanded}
                  aria-current={highlight ? "page" : undefined}
                  onClick={() => {
                    if (!open && userKids[0]) router.push(href(ADMIN_PATHS[userKids[0]]));
                    else setUsersOpen(!usersExpanded);
                  }}
                >
                  {/* Open on its current child, the parent reads as the
                      section you are in: red icon, bold label. */}
                  <span className="a-nav-ic" style={inUsers && !highlight ? { color: "var(--a-red)" } : undefined}>
                    <Svg d={ADMIN_ICONS.usermgmt} />
                  </span>
                  {open ? (
                    <>
                      <b style={inUsers && !highlight ? { fontWeight: 650, color: "var(--a-ink)" } : undefined}>{tx("usermgmt")}</b>
                      <svg className="a-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ transform: usersExpanded ? "rotate(180deg)" : "none" }} aria-hidden="true">
                        <path d={CHEVRON} />
                      </svg>
                    </>
                  ) : null}
                </button>
                {open && usersExpanded ? (
                  <div className="a-subs">
                    {userKids.map((kid) => (
                      <Link key={kid} href={href(ADMIN_PATHS[kid])} onClick={fresh(href(ADMIN_PATHS[kid]))} className="a-sub" title={tx(kid)} aria-current={view === kid ? "page" : undefined}>
                        <span>{tx(kid)}</span>
                      </Link>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          }

          const page = only ?? (item as Exclude<typeof item, "usermgmt">);
          const current = view === page || (page === "pages" && view === "home");
          const count = badge(page);
          return (
            <div key={item}>
              <Link href={href(ADMIN_PATHS[page])} onClick={fresh(href(ADMIN_PATHS[page]))} className="a-nav" title={tx(page)} aria-label={tx(page)} aria-current={current ? "page" : undefined}>
                <span className="a-nav-ic">
                  <Svg d={ADMIN_ICONS[page]} />
                  {count > 0 && !open ? <i className="a-nav-dot" /> : null}
                </span>
                {open ? <b>{tx(page)}</b> : null}
                {count > 0 && open ? <span className="a-pill-badge">{count}</span> : null}
              </Link>
              {page === "pages" && open && current && subPages?.length ? (
                <div className="a-subs">
                  {subPages.filter((page) => page.key !== HOME_SUB || allowed("home")).map((page) => (
                    <Link key={page.key} href={page.href} onClick={fresh(page.href)} className="a-sub" title={page.label} aria-current={page.current ? "page" : undefined}>
                      <span>{page.label}</span>
                      {page.edited ? <i aria-hidden="true" /> : null}
                    </Link>
                  ))}
                </div>
              ) : page === "pages" && open && current && allowed("home") ? (
                <div className="a-subs">
                  <Link href={href(ADMIN_PATHS.home)} onClick={fresh(href(ADMIN_PATHS.home))} className="a-sub" aria-current={view === "home" ? "page" : undefined}>
                    <span>{tx("home")}</span>
                  </Link>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    ));
  };

  if (loading && unreachable) return <ServerUnreachable />;

  return (
    <ToastContext.Provider value={showToast}>
      <div className="adm">
        <a href="#admin-content" className="m-skip">
          {t("site.skip")}
        </a>
        <div className="a-frame">
          <aside className={`a-side${collapsed ? " is-closed" : ""}`}>
            <div className="a-side-glow" aria-hidden="true">
              <b />
              <i />
            </div>
            <div className="a-side-logo">
              <Link href={href(ADMIN_PATHS.overview)} aria-label="m.on">
                <img src={site.logo} alt="m.on" />
              </Link>
              <button type="button" className="a-side-toggle" onClick={toggleSide} aria-label={tx(collapsed ? "expand" : "collapse")} title={tx(collapsed ? "expand" : "collapse")}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d={collapsed !== rtl ? NEXT : PREV} />
                </svg>
              </button>
            </div>
            <nav className="a-side-nav" aria-label={tx("menu")} ref={navRef} onScroll={(event) => (navScroll = event.currentTarget.scrollTop)}>
              {nav(false)}
            </nav>
            <div className="a-side-foot">
              <a href={href("/")} target="_blank" rel="noopener noreferrer" className="a-live" title={tx("openSite")}>
                <span className="a-live-dot">
                  <i />
                  <i />
                </span>
                {!collapsed ? (
                  <>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <b>{tx("liveSite")}</b>
                      <small>
                        {drafts?.lastPublishedAt
                          ? tx("lastPublished", {
                              date: new Date(drafts.lastPublishedAt).toLocaleString(locale === "ar" ? "ar-u-nu-latn" : locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }),
                            })
                          : host && tx("notPublished")}
                      </small>
                    </span>
                    <ExternalIcon />
                  </>
                ) : null}
              </a>
            </div>
          </aside>

          <div className="a-col">
            <header className="a-head">
              <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                <button type="button" className="a-burger a-narrow-only" aria-label={tx("menu")} onClick={() => setDrawer(true)}>
                  <Svg d="M3 6h18M3 12h18M3 18h18" size={18} width={2} />
                </button>
                <img className="a-narrow-only" src={site.logo} alt="m.on" style={{ height: 36, width: "auto" }} />
                <div className="a-crumb a-wide-only">
                  <span style={{ whiteSpace: "nowrap" }}>{tx("brand")}</span>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d={rtl ? PREV : NEXT} />
                  </svg>
                  <b>
                    <bdi>{crumb ?? tx(view)}</bdi>
                  </b>
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <label className="a-search a-wide-only">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#686c65" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                    <path d="M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.35-4.35" />
                  </svg>
                  <input
                    value={query}
                    placeholder={tx("searchAll")}
                    aria-label={tx("searchAll")}
                    onChange={(event) => setQuery(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key !== "Enter" || !query.trim()) return;
                      router.push(`${href(ADMIN_PATHS.orders)}?q=${encodeURIComponent(query.trim())}`);
                      setQuery("");
                    }}
                  />
                  <kbd>↵</kbd>
                </label>
                <div data-a-lang="1" style={{ position: "relative" }}>
                  <button type="button" className="a-lang" aria-haspopup="true" aria-expanded={langOpen} aria-label={tx("language")} onClick={() => setLangOpen((open) => !open)}>
                    <Svg d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20" size={15} />
                    <span>{LOCALE_META[locale].label}</span>
                  </button>
                  {langOpen ? (
                    <div className="a-lang-list">
                      {LOCALES.map((code: Locale) => (
                        <button key={code} type="button" lang={code} aria-current={code === locale} onClick={() => setLocale(code)}>
                          <span>{LOCALE_META[code].label}</span>
                          <small style={{ fontSize: 10.5, fontWeight: 700, color: "var(--a-muted2)" }}>{code.toUpperCase()}</small>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
                {user ? (
                  <div className="a-me">
                    <span className="a-me-av" title={user.email} style={{ background: colour }}>
                      {initials}
                    </span>
                    <span className="a-me-who a-wide-only">
                      <b>{name}</b>
                      <small>{role}</small>
                    </span>
                    <button type="button" className="a-me-out" aria-label={tx("logout")} title={tx("logout")} onClick={() => {
                      forgetSignIn();
                      void signOut().then(() => router.push(`/${locale}/admin/anmelden`));
                    }}>
                      <Svg d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" size={16} width={1.9} />
                    </button>
                  </div>
                ) : null}
                <a className="a-site-sq a-narrow-only" href={href("/")} target="_blank" rel="noopener noreferrer" aria-label={tx("openSite")}>
                  <ExternalIcon colour="currentColor" />
                </a>
              </div>
            </header>
            <main id="admin-content" className="a-main" tabIndex={-1}>
              <div className={wide ? "a-main-in is-wide" : "a-main-in"}>
                {samples.length ? (
                  <div className="a-note is-error" role="alert" style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 14 }} data-testid="company-samples">
                    <span style={{ flex: 1, minWidth: 220 }}>{tx("samplesTitle", { list: samples.join(", ") })}</span>
                    <Link className="a-btn" href={`/${locale}${ADMIN_PATHS.settings}`}>{tx("samplesFix")}</Link>
                  </div>
                ) : null}
                {/* The page itself only in the browser: its amounts are written in
                    the dashboard's language (lib/admin/format.ts reads <html lang>),
                    which the server does not know, so a server copy said
                    "0,00 €" where the browser said "€0.00" (React error #418). */}
                {mounted ? children : <div aria-busy="true" style={{ minHeight: "60vh" }} />}
                {drafts?.count && onSettingsPage ? (
                  <div className="a-publish" role="region" aria-label={tx("unsaved")}>
                    <span>
                      <i />
                      {tx("unsaved")}
                    </span>
                    <div className="a-actions">
                      <button
                        type="button"
                        className="a-btn is-ghost"
                        disabled={publishing.discard.isPending}
                        onClick={() => publishing.discard.mutate(undefined, { onSuccess: () => showToast(tx("discarded")) })}
                      >
                        {tx("discard")}
                      </button>
                      <button
                        type="button"
                        className="a-btn"
                        disabled={publishing.publish.isPending}
                        onClick={() =>
                          publishing.publish.mutate(undefined, {
                            onSuccess: () => showToast(tx("published")),
                            // Say which change blocks the rest: it may sit on another page.
                            onError: (caught) => {
                              const reason = caught instanceof Error ? caught.message : "";
                              const service = reason.match(/^Service "([^"]+)" cannot be published: A service needs a name/)?.[1];
                              showToast(
                                service
                                  ? tx("publishFailedService", { key: service })
                                  : reason
                                    ? tx("publishFailedReason", { reason })
                                    : tx("publishFailed"),
                              );
                            },
                          })
                        }
                      >
                        <Svg d="M5 12l5 5L20 7" size={15} width={2.4} />
                        {tx("publish")}
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            </main>
          </div>
        </div>

        {drawer ? (
          <>
            <button type="button" className="a-drawer-bg" tabIndex={-1} aria-label={tx("close")} onClick={() => setDrawer(false)} />
            <div className="a-drawer" role="dialog" aria-modal="true" aria-label={tx("menu")}>
              <div className="a-drawer-head">
                <img src={site.logo} alt="m.on" />
                <button type="button" className="a-burger" aria-label={tx("close")} onClick={() => setDrawer(false)}>
                  <Svg d="M6 6l12 12M18 6 6 18" size={18} width={2} />
                </button>
              </div>
              <nav className="a-side-nav">{nav(true)}</nav>
            </div>
          </>
        ) : null}

        {toast ? (
          <div className="a-toast" role="status">
            <Svg d="M5 12l5 5L20 7" size={16} width={2.4} />
            {toast}
          </div>
        ) : null}
      </div>
    </ToastContext.Provider>
  );
}

function Svg({ d, size = 18, width = 1.8 }: { d: string; size?: number; width?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

function ExternalIcon({ colour = "#686c65" }: { colour?: string }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={colour} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
    </svg>
  );
}
