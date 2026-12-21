"use client";

import { paymentStageOf, publicHolidayOn } from "@mon/core";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useMemo, useState } from "react";

import { ApiError, useApi } from "@/lib/api";
import { useAccountText } from "@/app/components/account/AccountShell";
import { useMyBookingRequests, useMyOrders, type MyBookingRequest } from "@/app/components/account/data";
import { Icon } from "@/app/components/account/Icon";
import { IC, TIME_WINDOWS, day, money, requestTab, serviceOf, statusPill, tabOf, type Tab } from "@/app/components/account/model";
import { useI18n } from "@/lib/i18n/provider";
import { fetchSigned, saveBlob } from "@/app/components/admin/office-files";
import { findService, textAny, type BookingCatalog } from "@/lib/booking/catalog";
import { AvailabilityMonth } from "@/app/components/booking/AvailabilityCalendar";

const REQUEST_LABEL = {
  request: "stNew",
  visit: "requestVisit",
  sent: "requestSent",
  accepted: "requestAccepted",
  declined: "requestDeclined",
} as const;

/**
 * The customer's bookings in three tabs: upcoming (soonest first), past and
 * cancelled (latest first). The server returns only this customer's orders;
 * status changes arrive live, so a confirmation shows without a reload.
 */
export default function MyBookingsPage() {
  const { locale, t } = useI18n();
  const tx = useAccountText();
  const orders = useMyOrders();
  const requests = useMyBookingRequests();
  const { sdk: api } = useApi();
  // The office's own services (Möbelmontage …) are named from the catalogue.
  const services = useQuery({
    queryKey: ["booking", "services"],
    queryFn: () => api.http.get<{ services: BookingCatalog }>("/api/services"),
    staleTime: 60_000,
  });
  const serviceName = (key: string) =>
    ["moving", "renovation", "cleaning", "disposal"].includes(key)
      ? tx(serviceOf(key).name)
      : textAny(findService(services.data?.services ?? null, key)?.name, locale);
  const [tab, setTab] = useState<Tab>("up");

  const all = useMemo(() => [
    ...(orders.data?.items ?? []).map((order) => ({
      kind: "order" as const,
      tab: tabOf(order),
      date: order.scheduledDate ?? order.createdAt.slice(0, 10),
      order,
    })),
    ...(requests.data?.items ?? []).map((request) => ({
      kind: "request" as const,
      tab: requestTab(request),
      date: request.visitDate ?? request.createdAt.slice(0, 10),
      request,
    })),
  ], [orders.data, requests.data]);
  const rows = useMemo(
    () =>
      all
        .filter((row) => row.tab === tab)
        .sort((a, b) => (tab === "up" ? 1 : -1) * a.date.localeCompare(b.date)),
    [all, tab],
  );
  const loading = orders.isLoading || requests.isLoading;
  const failed = orders.isError || requests.isError;

  const { sdk } = useApi();
  const [answering, setAnswering] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; bad: boolean } | null>(null);

  /** The customer's yes or no to a quote the office sent. */
  // Asked on the page itself (not a browser pop-up): what is accepted, for how much.
  // Accepting also picks the day of the work, so the booking is complete at once.
  const [asked, setAsked] = useState<{ id: string; kind: "accept" | "decline"; date: string; time: string; err: string } | null>(null);
  const tomorrow = new Date(Date.now() + 864e5).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
  const ask = (id: string, kind: "accept" | "decline") => setAsked({ id, kind, date: "", time: TIME_WINDOWS[0]!, err: "" });
  async function answer(request: MyBookingRequest, kind: "accept" | "decline") {
    if (!asked) return;
    if (kind === "accept") {
      if (!asked.date || asked.date < tomorrow) return setAsked({ ...asked, err: tx("acceptPickDay") });
      if (publicHolidayOn(asked.date)) return setAsked({ ...asked, err: t("plan.error.publicHoliday") });
    }
    setAnswering(request.id);
    setNotice(null);
    try {
      await sdk.http.post(`/api/requests/mine/${request.id}/${kind}`, kind === "accept" ? { date: asked.date, time: asked.time.slice(0, 5) } : {});
      setAsked(null);
      setNotice({ text: tx(kind === "accept" ? "quoteDone" : "quoteDeclined"), bad: false });
      await Promise.all([orders.refetch(), requests.refetch()]);
    } catch (caught) {
      // A day that is full or closed: the customer picks another.
      if (caught instanceof ApiError && caught.code === "SLOT_TAKEN") setAsked({ ...asked, err: tx("acceptDayTaken") });
      else {
        setAsked(null);
        setNotice({ text: tx("quoteFailed", { m: caught instanceof ApiError ? caught.message : "—" }), bad: true });
      }
    } finally {
      setAnswering(null);
    }
  }

  /** Cancelling a request the office has not answered with an offer yet. */
  const [cancelling, setCancelling] = useState<{ id: string; reason: string } | null>(null);
  async function offerPdf(request: MyBookingRequest) {
    try {
      saveBlob(await fetchSigned(sdk, `/api/requests/mine/${request.id}/offer.pdf`), `Angebot-${request.number}.pdf`);
    } catch {
      // The row stays as it is; the offer also came by email.
    }
  }

  async function cancelRequest(request: MyBookingRequest, reason: string) {
    setAnswering(request.id);
    setNotice(null);
    try {
      await sdk.http.post(`/api/requests/mine/${request.id}/cancel`, reason.trim() ? { reason: reason.trim() } : {});
      setCancelling(null);
      setNotice({ text: tx("requestCancelled"), bad: false });
      await requests.refetch();
    } catch (caught) {
      setNotice({ text: tx("quoteFailed", { m: caught instanceof ApiError ? caught.message : "—" }), bad: true });
    } finally {
      setAnswering(null);
    }
  }

  const tabs: [Tab, string][] = [
    ["up", tx("upcoming")],
    ["past", tx("past")],
    ["can", tx("cancelledT")],
  ];

  return (
    <>
      <div className="ac-bar is-end">
        <h1 className="ac-h1">{tx("myOrders")}</h1>
        <div className="ac-seg" role="group" aria-label={tx("myOrders")}>
          {tabs.map(([key, label]) => (
            <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}>
              {/* No count while loading or after a failed load: "0" would read as "none". */}
              {label} {loading || failed ? null : <span>{all.filter((row) => row.tab === key).length}</span>}
            </button>
          ))}
        </div>
      </div>

      {notice ? (
        <p role="status" style={{ margin: "0 0 12px", padding: "10px 14px", borderRadius: 10, background: notice.bad ? "#fdecef" : "#eaf4ee", color: notice.bad ? "#b0102b" : "#2f5e47", fontSize: 14, fontWeight: 600 }}>
          {notice.text}
        </p>
      ) : null}

      <div className="ac-list">
        {loading ? <div className="ac-skel" style={{ height: 80, borderRadius: 0 }} /> : null}
        {rows.map((row, i) => {
          if (row.kind === "request") {
            const { request } = row;
            const answerable = request.status === "sent" && (!request.validUntil || request.validUntil >= new Date().toISOString().slice(0, 10));
            const cancellable = request.status === "request" || request.status === "visit";
            const asking = cancelling?.id === request.id;
            return (
              <div key={request.id} className="ac-row" data-rv={String((i % 4) + 1)} style={answerable || cancellable ? { flexWrap: "wrap" } : undefined}>
                <span className="ac-row-ic is-grey"><Icon d={IC.doc} size={20} /></span>
                <span className="ac-row-t">
                  <b>
                    {tx("bookingRequest")}
                    {(() => {
                      const names = (request.services?.length ? request.services : request.service ? [request.service] : []).map(serviceName).filter(Boolean);
                      return names.length ? ` · ${names.join(" + ")}` : "";
                    })()}
                    {request.company ? ` · ${request.company}` : ""}
                  </b>
                  <small>
                    <bdi>{request.reference}</bdi> · {day(row.date, locale)}
                    {request.status === "sent" && request.number !== request.reference ? <> · <bdi>{request.number}</bdi></> : null}
                  </small>
                </span>
                <span className="ac-pill" style={{ background: "#f1f3f5", color: "#4a514d" }}>
                  {tx(request.withdrawnAt ? "requestWithdrawn" : REQUEST_LABEL[request.status] ?? "stNew")}
                </span>
                {request.totalGross !== null ? <b dir="ltr" className="ac-row-sum">{money(request.totalGross, locale)}</b> : null}
                {request.orderId ? (
                  <Link href={`/${locale}/konto/auftraege/${request.orderId}`} aria-label={tx("tracking")}>
                    <Icon d={IC.chevron} size={16} sw={2.2} color="#a0a49c" flip />
                  </Link>
                ) : null}
                {cancellable && !asking ? (
                  <span className="ac-btns" style={{ flexBasis: "100%", justifyContent: "flex-end" }}>
                    <button type="button" className="ac-btn-line" style={{ minHeight: 36, fontSize: 13 }} disabled={answering !== null} onClick={() => setCancelling({ id: request.id, reason: "" })}>
                      {tx("requestCancel")}
                    </button>
                  </span>
                ) : null}
                {cancellable && asking ? (
                  <span style={{ flexBasis: "100%", display: "flex", flexDirection: "column", gap: 10, padding: "12px 14px", borderRadius: 10, background: "#fff6f7" }}>
                    <span style={{ fontSize: 14, color: "#1d2220", lineHeight: 1.5 }}>{tx("requestCancelAsk", { r: request.reference })}</span>
                    <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12.5, fontWeight: 600, color: "#5b625e" }}>
                      {tx("requestCancelReason")}
                      <textarea
                        rows={2}
                        maxLength={500}
                        value={cancelling.reason}
                        onChange={(event) => setCancelling({ id: request.id, reason: event.target.value })}
                        style={{ padding: "8px 10px", border: "1px solid #e3e5de", borderRadius: 8, font: "inherit", fontSize: 14, fontWeight: 400, resize: "vertical" }}
                      />
                    </label>
                    <span className="ac-btns" style={{ justifyContent: "flex-end" }}>
                      <button type="button" className="ac-btn-line" style={{ minHeight: 40 }} disabled={answering !== null} onClick={() => setCancelling(null)}>
                        {tx("requestCancelKeep")}
                      </button>
                      <button type="button" className="ac-btn-red" style={{ minHeight: 40 }} disabled={answering !== null} onClick={() => void cancelRequest(request, cancelling.reason)}>
                        {tx("requestCancelYes")}
                      </button>
                    </span>
                  </span>
                ) : null}
                {answerable && asked?.id !== request.id ? (
                  <span className="ac-btns" style={{ flexBasis: "100%", justifyContent: "flex-end", alignItems: "center" }}>
                    {request.validUntil ? <small style={{ color: "#686c65", marginInlineEnd: "auto" }}>{tx("quoteValid", { d: day(request.validUntil, locale) })}</small> : null}
                    {/* The positions, readable before a binding yes. */}
                    <button type="button" className="ac-btn-line" style={{ minHeight: 40 }} onClick={() => void offerPdf(request)}>
                      <Icon d={IC.download} size={16} sw={1.9} />
                      {tx("offerPdf")}
                    </button>
                    <button type="button" className="ac-btn-line" style={{ minHeight: 40 }} disabled={answering !== null} onClick={() => ask(request.id, "decline")}>
                      {tx("quoteDecline")}
                    </button>
                    <button type="button" className="ac-btn-red" style={{ minHeight: 40 }} disabled={answering !== null} onClick={() => ask(request.id, "accept")}>
                      {tx("quoteAccept")}
                    </button>
                  </span>
                ) : null}
                {answerable && asked?.id === request.id ? (
                  <span role="group" style={{ flexBasis: "100%", display: "flex", flexDirection: "column", gap: 10, padding: "12px 14px", borderRadius: 10, background: asked.kind === "accept" ? "#f3f8f4" : "#fff6f7" }}>
                    <span style={{ fontSize: 14, color: "#1d2220", lineHeight: 1.5 }}>
                      {tx(asked.kind === "accept" ? "quoteAcceptAsk" : "quoteDeclineAsk", { n: request.number, sum: request.totalGross !== null ? money(request.totalGross, locale) : "" })}
                    </span>
                    {asked.kind === "accept" ? (
                      <span style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                        {/* The booking calendar: closed days and holidays are struck through before anyone picks one. */}
                        <span role="group" aria-label={tx("acceptDay")} className="ac-fl" style={{ maxWidth: 380 }}>
                          {tx("acceptDay")}
                          <AvailabilityMonth value={asked.date} onChange={(iso) => setAsked({ ...asked, date: iso, err: "" })} />
                        </span>
                        <label className="ac-fl" style={{ maxWidth: 380 }}>
                          {tx("timeWindow")}
                          <select dir="ltr" value={asked.time} onChange={(event) => setAsked({ ...asked, time: event.target.value, err: "" })}>
                            {TIME_WINDOWS.map((value) => (
                              <option key={value} value={value}>
                                {value}
                              </option>
                            ))}
                          </select>
                        </label>
                      </span>
                    ) : null}
                    {asked.err ? <span role="alert" className="ac-err">{asked.err}</span> : null}
                    <span className="ac-btns" style={{ justifyContent: "flex-end" }}>
                      <button type="button" className="ac-btn-line" style={{ minHeight: 40 }} disabled={answering !== null} onClick={() => setAsked(null)}>
                        {tx("goBack")}
                      </button>
                      <button type="button" className="ac-btn-red" style={{ minHeight: 40 }} disabled={answering !== null} onClick={() => void answer(request, asked.kind)}>
                        {tx(asked.kind === "accept" ? "quoteAcceptYes" : "quoteDeclineYes")}
                      </button>
                    </span>
                  </span>
                ) : null}
              </div>
            );
          }
          const { order } = row;
          const service = serviceOf(order.serviceType);
          const status = statusPill(order.status);
          // The same stage the booking page and the dashboard show.
          const stage = paymentStageOf(order);
          const payStage = stage === "paid" ? "stPaid" : stage === "deposit" ? "stDeposit" : null;
          return (
            <Link key={order.id} href={`/${locale}/konto/auftraege/${order.id}`} className="ac-row" data-rv={String((i % 4) + 1)}>
              <span className="ac-row-ic">
                <Icon d={service.icon} size={20} />
              </span>
              <span className="ac-row-t">
                <b>{tx(service.name)}</b>
                <small>
                  <span dir="ltr">{order.reference}</span> · {day(order.scheduledDate ?? order.createdAt, locale)}
                </small>
                {order.originAddress ? (
                  // Two cleanings of one move (old and new home) look alike without the address.
                  <small className="ac-row-addr" dir="auto">
                    {order.destinationAddress ? `${streetOf(order.originAddress)} → ${streetOf(order.destinationAddress)}` : streetOf(order.originAddress)}
                  </small>
                ) : null}
                {order.status === "cancelled" && Number(order.cancellationFee) > 0 ? (
                  <small className="ac-row-fee">
                    {t("orders.cancellationFee", { values: { amount: money(order.cancellationFee, locale) } })}
                  </small>
                ) : null}
              </span>
              <span className="ac-pill" style={payStage ? { background: "#eaf4ee", color: "#2f5e47" } : { background: status.bg, color: status.color }}>
                {tx(payStage ?? status.label)}
              </span>
              <b dir="ltr" className="ac-row-sum">
                {money(order.totalGross, locale)}
              </b>
              <Icon d={IC.chevron} size={16} sw={2.2} color="#a0a49c" flip />
            </Link>
          );
        })}
        {failed ? (
          <p className="ac-none">
            {tx("loadFailed")}{" "}
            <button type="button" className="au-under" onClick={() => void Promise.all([orders.refetch(), requests.refetch()])}>
              {tx("retry")}
            </button>
          </p>
        ) : null}
        {!loading && !failed && rows.length === 0 ? <p className="ac-none">{tx("noneHere")}</p> : null}
      </div>
    </>
  );
}

/** "Königsallee 1, 40212 Düsseldorf" → "Königsallee 1". */
function streetOf(address: string): string {
  return address.split(/,\s*/)[0] ?? address;
}
