"use client";

import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";

import { OrderRecords, type OrderFile, type OrderNote } from "@/app/components/admin/orders/OrderRecords";
import { SERVICE_TEXT, STATUS_DOT, STATUS_TEXT, dateTag, initialsOf, money, type OrderStatus } from "@/lib/admin/format";
import { ADMIN_PATHS } from "@/lib/admin/nav";
import { defineText, useText } from "@/lib/admin/text";
import { useApi } from "@/lib/api";
import { LOCALE_META } from "@/lib/i18n/config";
import { useI18n } from "@/lib/i18n/provider";

import { DayAvailability } from "./DayAvailability";

const TEXT = defineText({
  close: { de: "Schließen", en: "Close", ar: "إغلاق", tr: "Kapat" },
  prevDay: { de: "Vorheriger Tag", en: "Previous day", ar: "اليوم السابق", tr: "Önceki gün" },
  nextDay: { de: "Nächster Tag", en: "Next day", ar: "اليوم التالي", tr: "Sonraki gün" },
  counts: { de: "{n} Buchung(en) · {m} Besichtigung(en)", en: "{n} booking(s) · {m} site visit(s)", ar: "الحجوزات: {n} · زيارات المعاينة: {m}", tr: "{n} rezervasyon · {m} keşif ziyareti" },
  secDay: { de: "Buchbarkeit", en: "Bookings on this day", ar: "استقبال الحجوزات في هذا اليوم", tr: "Bu gün rezervasyon" },
  secOrders: { de: "Gebuchte Kunden", en: "Booked customers", ar: "الزبائن المحجوزون", tr: "Rezervasyonlu müşteriler" },
  secVisits: { de: "Besichtigungen", en: "Site visits", ar: "زيارات المعاينة", tr: "Keşif ziyaretleri" },
  noOrders: { de: "An diesem Tag ist nichts gebucht.", en: "Nothing is booked on this day.", ar: "لا توجد حجوزات في هذا اليوم.", tr: "Bu gün için rezervasyon yok." },
  loadFailed: { de: "Der Tag konnte nicht geladen werden.", en: "The day could not be loaded.", ar: "تعذّر تحميل بيانات هذا اليوم.", tr: "Gün yüklenemedi." },
  secondDay: { de: "Tag 2", en: "Day 2", ar: "اليوم الثاني", tr: "2. gün" },
  noTime: { de: "ohne Uhrzeit", en: "no time", ar: "بلا وقت", tr: "saatsiz" },
  phone: { de: "Telefon", en: "Phone", ar: "الهاتف", tr: "Telefon" },
  email: { de: "E-Mail", en: "Email", ar: "البريد", tr: "E-posta" },
  from: { de: "Von", en: "From", ar: "من", tr: "Nereden" },
  to: { de: "Nach", en: "To", ar: "إلى", tr: "Nereye" },
  place: { de: "Adresse", en: "Address", ar: "العنوان", tr: "Adres" },
  team: { de: "Team", en: "Team", ar: "الفريق", tr: "Ekip" },
  noTeam: { de: "Noch kein Team", en: "No team yet", ar: "لم يُحدد فريق بعد", tr: "Henüz ekip yok" },
  crew: { de: "{n} Personen", en: "{n} people", ar: "{n, plural, zero {0 أشخاص} one {شخص واحد} two {شخصان} few {# أشخاص} many {# شخصاً} other {# شخص}}", tr: "{n} kişi" },
  total: { de: "Betrag", en: "Amount", ar: "المبلغ", tr: "Tutar" },
  customerNote: { de: "Hinweis des Kunden", en: "Customer's note", ar: "ملاحظة الزبون", tr: "Müşterinin notu" },
  officeNote: { de: "Interne Notiz", en: "Office note", ar: "ملاحظة المكتب", tr: "Ofis notu" },
  openOrder: { de: "Auftrag öffnen", en: "Open order", ar: "فتح الطلب", tr: "Siparişi aç" },
  call: { de: "Anrufen", en: "Call", ar: "اتصال", tr: "Ara" },
  openQuote: { de: "Angebot öffnen", en: "Open quote", ar: "فتح عرض السعر", tr: "Teklifi aç" },
  visitBy: { de: "Besichtigung durch", en: "Visit by", ar: "يزور", tr: "Ziyaret eden" },
  visitNote: { de: "Notiz zur Besichtigung", en: "Visit note", ar: "ملاحظة الزيارة", tr: "Ziyaret notu" },
  q_request: { de: "Anfrage", en: "Request", ar: "طلب جديد", tr: "Talep" },
  q_visit: { de: "Besichtigung", en: "Site visit", ar: "معاينة", tr: "Keşif" },
  q_sent: { de: "Gesendet", en: "Sent", ar: "مُرسل", tr: "Gönderildi" },
  q_accepted: { de: "Angenommen", en: "Accepted", ar: "مقبول", tr: "Kabul edildi" },
  q_declined: { de: "Abgelehnt", en: "Declined", ar: "مرفوض", tr: "Reddedildi" },
});

interface DayOrder {
  id: string;
  reference: string;
  status: OrderStatus;
  serviceType: string;
  customerType: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  company: string | null;
  originAddress: string;
  destinationAddress: string | null;
  scheduledTime: string | null;
  secondDay: boolean;
  crewSize: number;
  totalGross: string;
  customerNote: string | null;
  internalNotes: string | null;
  teamName: string | null;
  notes: OrderNote[];
  files: OrderFile[];
}

interface DayVisit {
  id: string;
  number: string;
  status: "request" | "visit" | "sent" | "accepted" | "declined";
  customerName: string;
  company: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  address: string | null;
  visitTime: string | null;
  visitBy: string | null;
  visitNote: string | null;
}

const PILL: Record<OrderStatus, { bg: string; fg: string }> = {
  quoted: { bg: "#fbf4e4", fg: "#5c4a00" },
  confirmed: { bg: "#edf5ed", fg: "#3f705a" },
  completed: { bg: "#f1f2ee", fg: "#252b28" },
  cancelled: { bg: "#fff6f6", fg: "#b7122b" },
};

const card: CSSProperties = { background: "#ffffff", border: "1px solid #e3e5de", borderRadius: 12, boxShadow: "0 8px 24px #202a2308" };
const actionBtn: CSSProperties = { display: "inline-flex", alignItems: "center", gap: 6, minHeight: 34, padding: "0 12px", border: "1px solid #cfd3cb", borderRadius: 7, background: "#ffffff", color: "#252b28", fontSize: 12, fontWeight: 600, textDecoration: "none", whiteSpace: "nowrap" };

function Icon({ d, size = 15 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const PHONE = "M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z";
const MAIL = "M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM22 6l-10 7L2 6";
const PIN = "M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z";
const TEAM = "M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8";
const EURO = "M18 7a6.5 6.5 0 1 0 0 10M4 10h9M4 14h9";
const OPEN = "M14 3h7v7M10 14 21 3M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5";

function Info({ icon, label, children }: { icon: string; label: string; children: ReactNode }) {
  return (
    <div style={{ display: "flex", gap: 9, alignItems: "flex-start", minWidth: 0 }}>
      <span style={{ width: 28, height: 28, borderRadius: 7, background: "#f5f5f0", color: "#4a514d", display: "grid", placeItems: "center", flex: "none" }}>
        <Icon d={icon} size={14} />
      </span>
      <span style={{ display: "flex", flexDirection: "column", gap: 1, minWidth: 0 }}>
        <small style={{ fontSize: 10.5, color: "#686c65", fontWeight: 600 }}>{label}</small>
        <span style={{ fontSize: 12.5, color: "#252b28", overflowWrap: "anywhere", minWidth: 0 }}>{children}</span>
      </span>
    </div>
  );
}

function SectionTitle({ title, count }: { title: string; count?: number }) {
  return (
    <h3 style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13.5, fontWeight: 650 }}>
      {title}
      {count ? <span style={{ padding: "1px 8px", borderRadius: 999, background: "#252b28", color: "#ffffff", fontSize: 11, fontVariantNumeric: "tabular-nums" }}>{count}</span> : null}
    </h3>
  );
}

const shiftDay = (date: string, delta: number) => {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + delta);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function DayPanel({ date, canEditDay, onDay, onClose }: { date: string; canEditDay: boolean; onDay: (date: string) => void; onClose: () => void }) {
  const { sdk, can } = useApi();
  const { locale } = useI18n();
  const tx = useText(TEXT);
  const st = useText(STATUS_TEXT);
  const sx = useText(SERVICE_TEXT);
  const router = useRouter();
  const loc = dateTag(locale);
  const rtl = LOCALE_META[locale].dir === "rtl";
  const canWrite = can("orders.write");
  const body = useRef<HTMLDivElement>(null);

  const day = useQuery({
    queryKey: ["admin", "orders", "day", date],
    queryFn: () => sdk.http.get<{ date: string; orders: DayOrder[]; visits: DayVisit[] }>("/api/orders/day", { date }),
  });

  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRef.current();
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, []);
  useEffect(() => {
    body.current?.scrollTo({ top: 0 });
  }, [date]);

  const title = new Date(`${date}T12:00:00`).toLocaleDateString(loc, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const orders = day.data?.orders ?? [];
  const visits = day.data?.visits ?? [];
  const serviceName = (key: string) => (key in SERVICE_TEXT ? sx(key as keyof typeof SERVICE_TEXT) : key);
  const navBtn: CSSProperties = { width: 34, height: 34, display: "grid", placeItems: "center", border: "1px solid #e3e5de", borderRadius: 8, background: "#ffffff", color: "#252b28", padding: 0, flex: "none" };

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 900, background: "#1d222066", backdropFilter: "blur(2px)", WebkitBackdropFilter: "blur(2px)" }}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
        style={{ position: "absolute", insetBlock: 0, insetInlineEnd: 0, width: "min(780px, 100vw)", background: "#f7f7f3", display: "flex", flexDirection: "column", boxShadow: "0 0 80px #0000004d" }}
      >
        <header style={{ display: "flex", alignItems: "center", gap: 10, padding: "14px 18px", background: "#ffffff", borderBottom: "1px solid #e3e5de" }}>
          <button type="button" aria-label={tx("prevDay")} title={tx("prevDay")} onClick={() => onDay(shiftDay(date, -1))} style={navBtn}>
            <Icon d={rtl ? "M9 18l6-6-6-6" : "M15 18l-6-6 6-6"} />
          </button>
          <button type="button" aria-label={tx("nextDay")} title={tx("nextDay")} onClick={() => onDay(shiftDay(date, 1))} style={navBtn}>
            <Icon d={rtl ? "M15 18l-6-6 6-6" : "M9 18l6-6-6-6"} />
          </button>
          <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
            <h2 style={{ fontSize: 17, fontWeight: 650 }}>{title}</h2>
            <small style={{ fontSize: 12, color: "#686c65" }}>{day.data ? tx("counts", { n: orders.length, m: visits.length }) : " "}</small>
          </span>
          <button type="button" aria-label={tx("close")} onClick={onClose} style={{ ...navBtn, border: 0, background: "#f1f2ee" }}>
            <Icon d="M6 6l12 12M18 6 6 18" size={14} />
          </button>
        </header>

        <div ref={body} style={{ flex: 1, overflowY: "auto", padding: 18, display: "flex", flexDirection: "column", gap: 18 }}>
          <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <SectionTitle title={tx("secDay")} />
            <DayAvailability key={date} date={date} canEdit={canEditDay} />
          </section>

          {day.isError ? <div role="alert" className="a-note is-error">{tx("loadFailed")}</div> : null}
          {day.isLoading ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div className="a-skel" style={{ height: 120 }} />
              <div className="a-skel" style={{ height: 120 }} />
            </div>
          ) : null}

          {day.data ? (
            <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <SectionTitle title={tx("secOrders")} count={orders.length} />
              {orders.length === 0 ? <p style={{ ...card, padding: "26px 18px", textAlign: "center", color: "#686c65", fontSize: 13 }}>{tx("noOrders")}</p> : null}
              {orders.map((order) => {
                const pill = PILL[order.status];
                const time = order.secondDay ? tx("secondDay") : order.scheduledTime ? order.scheduledTime.slice(0, 5) : tx("noTime");
                const who = order.company || order.contactName;
                return (
                  <article key={order.id} data-order={order.reference} style={{ ...card, overflow: "hidden" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 16px", borderBottom: "1px solid #eef0ea" }}>
                      <span style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", minWidth: 58, height: 46, padding: "0 6px", borderRadius: 9, background: order.secondDay ? "#eef2fb" : "#252b28", color: order.secondDay ? "#3d5a99" : "#ffffff", fontSize: order.scheduledTime && !order.secondDay ? 15 : 11.5, fontWeight: 700, fontVariantNumeric: "tabular-nums", flex: "none", textAlign: "center" }}>
                        <bdi>{time}</bdi>
                      </span>
                      <span style={{ width: 38, height: 38, borderRadius: "50%", background: "#fde8ec", color: "#b7122b", display: "grid", placeItems: "center", fontSize: 12.5, fontWeight: 700, flex: "none" }}>{initialsOf(order.contactName)}</span>
                      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                        <b style={{ fontSize: 14.5, fontWeight: 650, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          <bdi>{who}</bdi>
                        </b>
                        <small style={{ fontSize: 12, color: "#686c65" }}>
                          {order.company ? (
                            <>
                              <bdi>{order.contactName}</bdi> ·{" "}
                            </>
                          ) : null}
                          {serviceName(order.serviceType)} · <bdi dir="ltr" style={{ whiteSpace: "nowrap" }}>{order.reference}</bdi>
                        </small>
                      </span>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "4px 10px", borderRadius: 999, background: pill.bg, color: pill.fg, fontSize: 11, fontWeight: 650, whiteSpace: "nowrap", flex: "none" }}>
                        <i style={{ width: 6, height: 6, borderRadius: "50%", background: STATUS_DOT[order.status] }} />
                        {st(order.status)}
                      </span>
                    </div>

                    <div style={{ padding: "14px 16px", display: "flex", flexDirection: "column", gap: 14 }}>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,210px),1fr))", gap: 12 }}>
                        <Info icon={PHONE} label={tx("phone")}>
                          <a href={`tel:${order.contactPhone.replace(/\s+/g, "")}`} style={{ color: "#252b28" }}>
                            <bdi dir="ltr">{order.contactPhone}</bdi>
                          </a>
                        </Info>
                        <Info icon={MAIL} label={tx("email")}>
                          <a href={`mailto:${order.contactEmail}`} title={order.contactEmail} style={{ display: "block", color: "#252b28", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            <bdi dir="ltr">{order.contactEmail}</bdi>
                          </a>
                        </Info>
                        <Info icon={PIN} label={order.destinationAddress ? tx("from") : tx("place")}>
                          <bdi>{order.originAddress}</bdi>
                        </Info>
                        {order.destinationAddress ? (
                          <Info icon={PIN} label={tx("to")}>
                            <bdi>{order.destinationAddress}</bdi>
                          </Info>
                        ) : null}
                        <Info icon={TEAM} label={tx("team")}>
                          {order.teamName ? <bdi>{order.teamName}</bdi> : <span style={{ color: "#686c65" }}>{tx("noTeam")}</span>} · {tx("crew", { n: order.crewSize })}
                        </Info>
                        <Info icon={EURO} label={tx("total")}>
                          <b dir="ltr" style={{ fontVariantNumeric: "tabular-nums" }}>
                            {money(order.totalGross)}
                          </b>
                        </Info>
                      </div>

                      {order.customerNote?.trim() || order.internalNotes?.trim() ? (
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,240px),1fr))", gap: 10 }}>
                          {order.customerNote?.trim() ? (
                            <div style={{ padding: "9px 12px", borderRadius: 8, background: "#f5f7fb", border: "1px solid #e2e8f3", fontSize: 12.5 }}>
                              <small style={{ display: "block", fontSize: 10.5, fontWeight: 650, color: "#3d5a99", marginBottom: 3 }}>{tx("customerNote")}</small>
                              <div dir="auto" style={{ whiteSpace: "pre-line", textAlign: "start" }}>
                                {order.customerNote}
                              </div>
                            </div>
                          ) : null}
                          {order.internalNotes?.trim() ? (
                            <div style={{ padding: "9px 12px", borderRadius: 8, background: "#fbf8ef", border: "1px solid #efe5c8", fontSize: 12.5 }}>
                              <small style={{ display: "block", fontSize: 10.5, fontWeight: 650, color: "#7a6206", marginBottom: 3 }}>{tx("officeNote")}</small>
                              <div dir="auto" style={{ whiteSpace: "pre-line", textAlign: "start" }}>
                                {order.internalNotes}
                              </div>
                            </div>
                          ) : null}
                        </div>
                      ) : null}

                      <div style={{ paddingTop: 12, borderTop: "1px dashed #e3e5de" }}>
                        <OrderRecords orderId={order.id} day={date} canWrite={canWrite} initial={{ notes: order.notes, files: order.files }} />
                      </div>

                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
                        <a href={`tel:${order.contactPhone.replace(/\s+/g, "")}`} style={actionBtn}>
                          <Icon d={PHONE} size={13} />
                          {tx("call")}
                        </a>
                        <button type="button" onClick={() => router.push(`/${locale}${ADMIN_PATHS.orders}/${order.id}`)} style={{ ...actionBtn, border: "1px solid #252b28", background: "#252b28", color: "#ffffff" }}>
                          <Icon d={OPEN} size={13} />
                          {tx("openOrder")}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </section>
          ) : null}

          {visits.length ? (
            <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <SectionTitle title={tx("secVisits")} count={visits.length} />
              {visits.map((visit) => (
                <article key={visit.id} data-visit={visit.number} style={{ ...card, padding: "14px 16px", display: "flex", flexDirection: "column", gap: 12, borderInlineStart: "4px solid #3d5a99" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                    <span style={{ display: "grid", placeItems: "center", minWidth: 58, height: 40, padding: "0 6px", borderRadius: 9, background: "#eef2fb", color: "#3d5a99", fontSize: visit.visitTime ? 14 : 11.5, fontWeight: 700, fontVariantNumeric: "tabular-nums", flex: "none" }}>
                      <bdi>{visit.visitTime || tx("noTime")}</bdi>
                    </span>
                    <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                      <b style={{ fontSize: 14, fontWeight: 650 }}>
                        <bdi>{visit.company || visit.customerName}</bdi>
                      </b>
                      <small style={{ fontSize: 12, color: "#686c65" }}>
                        {visit.company ? (
                          <>
                            <bdi>{visit.customerName}</bdi> ·{" "}
                          </>
                        ) : null}
                        <bdi dir="ltr">{visit.number}</bdi> · {tx(`q_${visit.status}`)}
                      </small>
                    </span>
                    <button type="button" onClick={() => router.push(`/${locale}${ADMIN_PATHS.quotes}?id=${visit.id}`)} style={actionBtn}>
                      <Icon d={OPEN} size={13} />
                      {tx("openQuote")}
                    </button>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,210px),1fr))", gap: 12 }}>
                    {visit.customerPhone ? (
                      <Info icon={PHONE} label={tx("phone")}>
                        <a href={`tel:${visit.customerPhone.replace(/\s+/g, "")}`} style={{ color: "#252b28" }}>
                          <bdi dir="ltr">{visit.customerPhone}</bdi>
                        </a>
                      </Info>
                    ) : null}
                    {visit.customerEmail ? (
                      <Info icon={MAIL} label={tx("email")}>
                        <bdi dir="ltr">{visit.customerEmail}</bdi>
                      </Info>
                    ) : null}
                    {visit.address ? (
                      <Info icon={PIN} label={tx("place")}>
                        <bdi>{visit.address}</bdi>
                      </Info>
                    ) : null}
                    {visit.visitBy ? (
                      <Info icon={TEAM} label={tx("visitBy")}>
                        <bdi>{visit.visitBy}</bdi>
                      </Info>
                    ) : null}
                  </div>
                  {visit.visitNote?.trim() ? (
                    <div style={{ padding: "9px 12px", borderRadius: 8, background: "#f5f7fb", border: "1px solid #e2e8f3", fontSize: 12.5 }}>
                      <small style={{ display: "block", fontSize: 10.5, fontWeight: 650, color: "#3d5a99", marginBottom: 3 }}>{tx("visitNote")}</small>
                      <div dir="auto" style={{ whiteSpace: "pre-line", textAlign: "start" }}>
                        {visit.visitNote}
                      </div>
                    </div>
                  ) : null}
                </article>
              ))}
            </section>
          ) : null}
        </div>
      </aside>
    </div>
  );
}
