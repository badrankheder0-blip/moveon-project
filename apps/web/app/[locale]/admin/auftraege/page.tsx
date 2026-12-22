"use client";

import { PAYMENT_STAGE_LABELS, confirmDeadline, formatDeadline, paymentStageOf, type Locale } from "@mon/core";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";

import { AdminShell } from "@/app/components/admin/AdminShell";
import { DateRangePicker, type DayRange } from "@/app/components/admin/DateRange";
import { ExportButton } from "@/app/components/admin/ExportButton";
import styles from "@/app/components/admin/orders/orders.module.css";
import type { OrderPage, OrderRow } from "@/app/components/admin/orders/types";
import { ORDER_STATUSES, SERVICE_TEXT, STATUS_DOT, STATUS_TEXT, dateTag, money, type OrderStatus } from "@/lib/admin/format";
import { ADMIN_PATHS } from "@/lib/admin/nav";
import { defineText, useText } from "@/lib/admin/text";
import { useApi } from "@/lib/api";
import { LOCALE_META } from "@/lib/i18n/config";
import { useI18n } from "@/lib/i18n/provider";
import { useSiteSettings } from "@/lib/site/useSiteSettings";

/**
 * Orders: every booking, newest first, as the admin prototype lists them —
 * one status list with its counts, a search over name, email, phone, company
 * and reference, the table, and the two downloads (Excel and a printable
 * list). `?q=` (the header search) and `?status=` (the overview's links)
 * arrive pre-filled.
 */

const TEXT = defineText({
  title: { de: "Aufträge", en: "Orders", ar: "الطلبات", tr: "Siparişler" },
  sub: {
    de: "Jede Buchung von der Website, die neueste zuerst.",
    en: "Every booking placed on the site, newest first.",
    ar: "كل الطلبات الواردة عبر الموقع، الأحدث أولاً.",
    tr: "Siteden gelen her rezervasyon, en yenisi önce.",
  },
  all: { de: "Alle", en: "All", ar: "الكل", tr: "Tümü" },
  search: {
    de: "Name, E-Mail, Telefon oder Auftragsnummer suchen",
    en: "Search name, email, phone or order number",
    ar: "ابحث بالاسم أو البريد أو الهاتف أو رقم الطلب",
    tr: "Ad, e-posta, telefon veya sipariş numarası ara",
  },
  col_customer: { de: "Kunde", en: "Customer", ar: "الزبون", tr: "Müşteri" },
  col_services: { de: "Leistungen", en: "Services", ar: "الخدمات", tr: "Hizmetler" },
  col_date: { de: "Einsatztermin", en: "Job date", ar: "موعد التنفيذ", tr: "İş tarihi" },
  col_sent: { de: "Angebot vom", en: "Offer sent", ar: "تاريخ العرض", tr: "Teklif tarihi" },
  st_deposit: PAYMENT_STAGE_LABELS.deposit,
  st_paid: PAYMENT_STAGE_LABELS.paid,
  col_team: { de: "Team", en: "Team", ar: "الفريق", tr: "Ekip" },
  col_total: { de: "Summe", en: "Total", ar: "المجموع", tr: "Toplam" },
  col_status: { de: "Status", en: "Status", ar: "الحالة", tr: "Durum" },
  noOrders: { de: "Keine Aufträge passen zu diesen Filtern.", en: "No orders match these filters.", ar: "لا توجد طلبات مطابقة.", tr: "Bu filtrelere uyan sipariş yok." },
  quoteSent: { de: "Angebot gesendet", en: "Quote sent", ar: "أُرسل عرض السعر", tr: "Teklif gönderildi" },
  noDate: { de: "Kein Termin", en: "No date", ar: "بدون موعد", tr: "Tarih yok" },
  noDateSet: { de: "Termin fehlt", en: "Date missing", ar: "الموعد ناقص", tr: "Tarih eksik" },
  overdue: { de: "Überfällig", en: "Overdue", ar: "متأخر", tr: "Gecikti" },
  overdueTitle: { de: "Zugesagt bis {d}", en: "Promised by {d}", ar: "الموعد الموعود {d}", tr: "Söz verilen: {d}" },
  undatedNote: {
    de: "{n} bestätigte Aufträge haben noch keinen Termin. Öffnen Sie sie und tragen Sie den Termin unter Buchungsangaben → Termin ein.",
    en: "{n} confirmed bookings have no date yet. Open them and set the date under Booking details → Date.",
    ar: "{n} من الطلبات المؤكدة بلا موعد بعد. افتحها وحدّد الموعد من بيانات الحجز ← الموعد.",
    tr: "{n} onaylı siparişin henüz tarihi yok. Açın ve tarihi Rezervasyon bilgileri → Tarih altında girin.",
  },
  unassigned: { de: "Nicht zugewiesen", en: "Not assigned", ar: "غير معيّن", tr: "Atanmadı" },
  toQuote: { de: "Zu bepreisen", en: "To quote", ar: "بانتظار التسعير", tr: "Fiyatlanacak" },
  loadMore: { de: "Weitere Aufträge laden", en: "Load more orders", ar: "تحميل المزيد من الطلبات", tr: "Daha fazla sipariş yükle" },
  loadFailed: { de: "Die Aufträge konnten nicht geladen werden.", en: "The orders could not be loaded.", ar: "تعذّر تحميل الطلبات.", tr: "Siparişler yüklenemedi." },
  dateBy: { de: "Datum nach", en: "Date by", ar: "التاريخ حسب", tr: "Tarih türü" },
  byCreated: { de: "Buchungsdatum", en: "Booking date", ar: "تاريخ الحجز", tr: "Rezervasyon tarihi" },
  byScheduled: { de: "Einsatztermin", en: "Job date", ar: "موعد التنفيذ", tr: "İş tarihi" },
});

type DateField = "created" | "scheduled";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const dayFrom = (value: string | null) => (value && DAY.test(value) ? value : "");

const PAGE = 100;

/** The status pill colours of the orders table (radius 4, as the prototype draws them here). */
const PILL: Record<OrderStatus, { bg: string; fg: string }> = {
  quoted: { bg: "#fbf4e4", fg: "#5c4a00" },
  confirmed: { bg: "#edf5ed", fg: "#3f705a" },
  completed: { bg: "#f5f5f0", fg: "#252b28" },
  cancelled: { bg: "#fff6f6", fg: "#b7122b" },
};

/** `?status=` as the overview and older links write it. */
function statusFrom(value: string | null): OrderStatus | "all" {
  const map: Record<string, OrderStatus> = { new: "quoted", quoted: "quoted", confirmed: "confirmed", done: "completed", completed: "completed", cancelled: "cancelled" };
  return (value && map[value]) || "all";
}

export default function OrdersPage() {
  return (
    <AdminShell view="orders">
      <Suspense fallback={null}>
        <Orders />
      </Suspense>
    </AdminShell>
  );
}

function Orders() {
  const { sdk } = useApi();
  const { locale } = useI18n();
  const tx = useText(TEXT);
  // Settings → Company: a booking still in review past this is overdue.
  const { confirmWithinHours } = useSiteSettings();
  // Shared with the sidebar badges (same key), so it costs no extra request.
  const adminCounts = useQuery({
    queryKey: ["admin", "counts"],
    queryFn: () => sdk.http.get<{ undatedOrders?: number }>("/api/admin/counts"),
    staleTime: 15_000,
  });
  const sx = useText(SERVICE_TEXT);
  const st = useText(STATUS_TEXT);
  const router = useRouter();
  const params = useSearchParams();
  const pathname = usePathname();
  const rtl = LOCALE_META[locale].dir === "rtl";
  const loc = dateTag(locale);

  const [status, setStatus] = useState<OrderStatus | "all">(() => statusFrom(params.get("status")));
  const [q, setQ] = useState(() => params.get("q") ?? "");
  const [search, setSearch] = useState(q.trim());
  const [dateField, setDateField] = useState<DateField>(() => (params.get("date") === "scheduled" ? "scheduled" : "created"));
  const [range, setRange] = useState<DayRange>(() => ({ from: dayFrom(params.get("from")), to: dayFrom(params.get("to")) }));

  /** Everything the address carries, as one comparable string. */
  const addressKey = (values: { q: string; status: string; date: string; from: string; to: string }) =>
    [values.q, values.status, values.date, values.from, values.to].join("|");
  const fromAddress = () =>
    addressKey({
      q: params.get("q") ?? "",
      status: params.get("status") ?? "",
      date: params.get("date") === "scheduled" ? "scheduled" : "",
      from: dayFrom(params.get("from")),
      to: dayFrom(params.get("to")),
    });

  // What this page last wrote into the address, so its own updates are not
  // read back as new input while someone is still typing.
  const written = useRef(fromAddress());

  // The header search lands here with a new ?q= while the page is open.
  useEffect(() => {
    // Not while a row's page is opening: its address has no filters.
    if (pathname !== `/${locale}${ADMIN_PATHS.orders}`) return;
    const key = fromAddress();
    if (key === written.current) return;
    written.current = key;
    const next = params.get("q") ?? "";
    setQ(next);
    setSearch(next.trim());
    setStatus(statusFrom(params.get("status")));
    setDateField(params.get("date") === "scheduled" ? "scheduled" : "created");
    setRange({ from: dayFrom(params.get("from")), to: dayFrom(params.get("to")) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(q.trim()), 250);
    return () => clearTimeout(timer);
  }, [q]);

  // The filters live in the address, so back and a shared link keep them.
  // Only a change of filter writes it: re-running on any other render (the
  // router object changes while a row's page is opening) would pull the
  // browser back to the list.
  const filterKey = `${search}|${status}|${dateField}|${range.from}|${range.to}`;
  const synced = useRef(filterKey);
  useEffect(() => {
    if (filterKey === synced.current) return;
    synced.current = filterKey;
    const query = new URLSearchParams();
    if (search) query.set("q", search);
    if (status !== "all") query.set("status", status);
    if (dateField === "scheduled") query.set("date", "scheduled");
    if (range.from) query.set("from", range.from);
    if (range.to) query.set("to", range.to);
    written.current = addressKey({
      q: search,
      status: status !== "all" ? status : "",
      date: dateField === "scheduled" ? "scheduled" : "",
      from: range.from,
      to: range.to,
    });
    const list = `/${locale}${ADMIN_PATHS.orders}`;
    if (window.location.pathname !== list) return;
    const target = `${list}${query.size ? `?${query}` : ""}`;
    if (target !== `${window.location.pathname}${window.location.search}`) router.replace(target, { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey]);

  /** Status, date range and search together: what the list shows and what the downloads export. */
  const filters = {
    ...(status !== "all" ? { status } : {}),
    ...(search ? { search } : {}),
    ...(range.from || range.to ? { dateField } : {}),
    ...(range.from ? { from: range.from } : {}),
    ...(range.to ? { to: range.to } : {}),
  };

  const fetchPage = (cursor?: string) =>
    sdk.http.get<OrderPage>("/api/orders", {
      limit: PAGE,
      ...filters,
      ...(cursor ? { cursor } : {}),
    });

  const list = useInfiniteQuery({
    queryKey: ["admin", "orders", "list", status, search, dateField, range.from, range.to],
    queryFn: ({ pageParam }) => fetchPage(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor,
    refetchInterval: 30_000,
  });

  const rows = useMemo(() => list.data?.pages.flatMap((p) => p.items) ?? [], [list.data]);
  const counts = list.data?.pages[0]?.counts;

  const serviceName = (key: string) => (key in SERVICE_TEXT ? sx(key as keyof typeof SERVICE_TEXT) : key);
  const jobDate = (o: OrderRow) => [o.scheduledDate, o.scheduledSecondDate].filter((d): d is string => !!d).sort()[0] ?? "";
  // With the year once it is not this year's: "Fr, 14. Mai" could be 2026 or 2027.
  const thisYear = String(new Date().getFullYear());
  const shortDate = (day: string) =>
    new Date(`${day}T12:00:00`).toLocaleDateString(loc, { weekday: "short", day: "numeric", month: "short", ...(day.startsWith(thisYear) ? {} : { year: "numeric" }) });
  const teamOf = (o: OrderRow) => [o.teamName, o.teamArea].filter(Boolean).join(" · ");
  const total = (o: OrderRow) => Number.parseFloat(o.totalGross) || 0;

  const statuses: (OrderStatus | "all")[] = ["all", ...ORDER_STATUSES];

  return (
    <section data-screen-label="Orders" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
        <div>
          <h1 style={{ fontSize: 30, fontWeight: 600, letterSpacing: rtl ? 0 : "-0.9px", lineHeight: 1.2 }}>{tx("title")}</h1>
          <p style={{ color: "#686c65", fontSize: 13, marginTop: 6 }}>{tx("sub")}</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <ExportButton dataset="orders" filters={filters} title={`${tx("title")}${status !== "all" ? ` · ${st(status)}` : ""}`} fileName="orders" />
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 600, color: "#4a514d" }}>
          {tx("col_status")}
          <select
            value={status}
            onChange={(event) => setStatus(statusFrom(event.target.value))}
            style={{ height: 38, padding: "0 10px", paddingInlineEnd: 28, border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", fontSize: 12.5, color: "#252b28" }}
          >
            {statuses.map((id) => (
              <option key={id} value={id}>
                {`${id === "all" ? tx("all") : st(id)}${counts ? ` (${counts[id]})` : ""}`}
              </option>
            ))}
          </select>
        </label>
        <label style={{ flex: "1 1 260px", display: "flex", alignItems: "center", gap: 8, height: 38, padding: "0 12px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff" }}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#686c65" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.35-4.35" />
          </svg>
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={tx("search")}
            aria-label={tx("search")}
            type="search"
            style={{ flex: 1, minWidth: 0, border: 0, outline: "none", background: "transparent", fontSize: 13, boxShadow: "none" }}
          />
        </label>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 600, color: "#4a514d" }}>
          {tx("dateBy")}
          <select
            value={dateField}
            onChange={(event) => setDateField(event.target.value === "scheduled" ? "scheduled" : "created")}
            style={{ height: 38, padding: "0 10px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", fontSize: 12.5, color: "#252b28" }}
          >
            <option value="created">{tx("byCreated")}</option>
            <option value="scheduled">{tx("byScheduled")}</option>
          </select>
        </label>
        <DateRangePicker value={range} onChange={setRange} future={dateField === "scheduled"} />
      </div>

      {list.isError ? <div role="alert" className="a-note is-error">{tx("loadFailed")}</div> : null}
      {(adminCounts.data?.undatedOrders ?? 0) > 0 ? (
        <div role="alert" className="a-note is-error">{tx("undatedNote", { n: adminCounts.data?.undatedOrders ?? 0 })}</div>
      ) : null}

      <div style={{ background: "#ffffff", border: "1px solid #e3e5de", borderRadius: 10, overflow: "hidden", boxShadow: "0 12px 36px #202a2308" }}>
        <div className={`${styles.wideOnly} ${styles.listGrid} ${styles.listHead}`} style={{ gap: 20, padding: "11px 20px", background: "#fafaf7", borderBottom: "1px solid #e3e5de", fontSize: 10.5, fontWeight: 650, letterSpacing: rtl ? 0 : "1.5px", color: "#686c65" }}>
          <span style={{ flex: "1 1 200px" }}>{tx("col_customer")}</span>
          <span style={{ flex: "1 1 120px" }}>{tx("col_services")}</span>
          <span style={{ flex: "0 0 104px", whiteSpace: "nowrap" }}>{tx("col_sent")}</span>
          <span style={{ flex: "0 0 112px" }}>{tx("col_date")}</span>
          <span style={{ flex: "0 0 128px" }}>{tx("col_team")}</span>
          <span style={{ flex: "0 0 92px", textAlign: "end" }}>{tx("col_total")}</span>
          <span style={{ flex: "0 0 128px" }}>{tx("col_status")}</span>
        </div>

        {list.isLoading
          ? Array.from({ length: 6 }, (_, i) => (
              <div key={i} style={{ padding: "15px 20px", borderBottom: "1px solid #eef0ea" }}>
                <div className="a-skel" style={{ height: 36 }} />
              </div>
            ))
          : null}

        {rows.map((o) => {
          // A confirmed order shows how far its payment has come.
          const stage = paymentStageOf(o);
          const payStage = stage ? (`st_${stage}` as const) : null;
          const pill = payStage ? { bg: "#eaf4ee", fg: "#2f5e47" } : PILL[o.status];
          const day = jobDate(o);
          const team = teamOf(o);
          return (
            <button
              key={o.id}
              type="button"
              className={`${styles.row} ${styles.listGrid}`}
              onClick={() => router.push(`/${locale}${ADMIN_PATHS.orders}/${o.id}`)}
              style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px 20px", width: "100%", padding: "15px 20px", border: 0, borderBottom: "1px solid #eef0ea", background: "#ffffff", textAlign: "start", color: "#252b28" }}
            >
              <span style={{ flex: "1 1 200px", minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                <b style={{ fontSize: 13.5, fontWeight: 600, textDecoration: o.status === "cancelled" ? "line-through" : "none" }}>{o.contactName || "—"}</b>
                <small style={{ fontSize: 11.5, color: "#686c65" }}>
                  <bdi dir="ltr">{o.reference}</bdi>
                  {o.company ? ` · ${o.company}` : ""}
                </small>
              </span>
              <span style={{ flex: "1 1 120px", display: "flex", flexWrap: "wrap", gap: 4 }}>
                <span title={serviceName(o.serviceType)} style={{ maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", padding: "3px 7px", borderRadius: 4, background: "#f5f5f0", fontSize: 11, fontWeight: 550 }}>{serviceName(o.serviceType)}</span>
              </span>
              <span style={{ flex: "0 0 104px", fontSize: 12.5, color: o.quoteSentAt ? "#252b28" : "#686c65" }}>
                {o.quoteSentAt ? new Date(o.quoteSentAt).toLocaleDateString(loc, { day: "numeric", month: "short", year: "numeric" }) : "—"}
              </span>
              {day ? (
                <span style={{ flex: "0 0 112px", fontSize: 12.5 }}>{shortDate(day)}</span>
              ) : o.status === "confirmed" ? (
                // Booked work nobody has put in the calendar: the team cannot plan it.
                <span style={{ flex: "0 0 112px", fontSize: 12.5, fontWeight: 650, color: "#b7122b" }}>{tx("noDateSet")}</span>
              ) : (
                <span style={{ flex: "0 0 112px", fontSize: 12.5 }}>{tx("noDate")}</span>
              )}
              <span style={{ flex: "0 0 128px", fontSize: 12.5, color: team ? "#252b28" : "#686c65" }}>{team || tx("unassigned")}</span>
              <span style={{ flex: "0 0 92px", textAlign: "end", fontSize: 13.5, fontWeight: 650, fontVariantNumeric: "tabular-nums" }}>
                <span dir="ltr">{total(o) > 0 ? money(total(o)) : tx("toQuote")}</span>
              </span>
              <span style={{ flex: "0 0 128px", display: "flex", flexWrap: "wrap", gap: 4 }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 9px", borderRadius: 4, background: pill.bg, color: pill.fg, fontSize: 11, fontWeight: 650, whiteSpace: "nowrap" }}>
                  <i style={{ display: "block", width: 6, height: 6, borderRadius: "50%", background: STATUS_DOT[o.status] }} />
                  {payStage ? tx(payStage) : st(o.status)}
                </span>
                {o.status === "quoted"
                  ? (() => {
                      // The customer was promised a confirmation by then.
                      const due = confirmDeadline(o.createdAt, confirmWithinHours);
                      return due.getTime() < Date.now() ? (
                        <span
                          title={tx("overdueTitle", { d: formatDeadline(due, locale as Locale) })}
                          data-testid="order-overdue"
                          style={{ padding: "4px 7px", borderRadius: 4, background: "#fdecef", color: "#b0102b", fontSize: 11, fontWeight: 700, whiteSpace: "nowrap" }}
                        >
                          {tx("overdue")}
                        </span>
                      ) : null;
                    })()
                  : null}
              </span>
            </button>
          );
        })}

        {list.hasNextPage ? (
          <button
            type="button"
            className={styles.loadMore}
            disabled={list.isFetchingNextPage}
            onClick={() => void list.fetchNextPage()}
            style={{ display: "block", width: "100%", padding: "14px 20px", border: 0, background: "#ffffff", color: "#686c65", fontSize: 12.5, fontWeight: 600 }}
          >
            {tx("loadMore")}
          </button>
        ) : null}

        {!list.isLoading && rows.length === 0 ? <p style={{ padding: "44px 20px", textAlign: "center", color: "#686c65", fontSize: 13 }}>{tx("noOrders")}</p> : null}
      </div>
    </section>
  );
}
