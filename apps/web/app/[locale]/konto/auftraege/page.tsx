"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { ApiError, useApi } from "@/lib/api";
import { useAccountText } from "@/app/components/account/AccountShell";
import { useMyBookingRequests, useMyOrders, type MyBookingRequest } from "@/app/components/account/data";
import { Icon } from "@/app/components/account/Icon";
import { IC, day, money, requestTab, serviceOf, statusPill, tabOf, type Tab } from "@/app/components/account/model";
import { useI18n } from "@/lib/i18n/provider";
import { findService, textAny, type BookingCatalog } from "@/lib/booking/catalog";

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
  async function answer(request: MyBookingRequest, kind: "accept" | "decline") {
    const sum = request.totalGross !== null ? money(request.totalGross, locale) : "";
    if (!window.confirm(tx(kind === "accept" ? "quoteAcceptAsk" : "quoteDeclineAsk", { n: request.number, sum }))) return;
    setAnswering(request.id);
    setNotice(null);
    try {
      await sdk.http.post(`/api/requests/mine/${request.id}/${kind}`, {});
      setNotice({ text: tx(kind === "accept" ? "quoteDone" : "quoteDeclined"), bad: false });
      await Promise.all([orders.refetch(), requests.refetch()]);
    } catch (caught) {
      setNotice({ text: tx("quoteFailed", { m: caught instanceof ApiError ? caught.message : "—" }), bad: true });
    } finally {
      setAnswering(null);
    }
  }

  /** Cancelling a request the office has not answered with an offer yet. */
  const [cancelling, setCancelling] = useState<{ id: string; reason: string } | null>(null);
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
              {label} <span>{all.filter((row) => row.tab === key).length}</span>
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
                    {request.service && serviceName(request.service) ? ` · ${serviceName(request.service)}` : ""}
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
                {answerable ? (
                  <span className="ac-btns" style={{ flexBasis: "100%", justifyContent: "flex-end", alignItems: "center" }}>
                    {request.validUntil ? <small style={{ color: "#737870", marginInlineEnd: "auto" }}>{tx("quoteValid", { d: day(request.validUntil, locale) })}</small> : null}
                    <button type="button" className="ac-btn-line" style={{ minHeight: 40 }} disabled={answering !== null} onClick={() => void answer(request, "decline")}>
                      {tx("quoteDecline")}
                    </button>
                    <button type="button" className="ac-btn-red" style={{ minHeight: 40 }} disabled={answering !== null} onClick={() => void answer(request, "accept")}>
                      {tx("quoteAccept")}
                    </button>
                  </span>
                ) : null}
              </div>
            );
          }
          const { order } = row;
          const service = serviceOf(order.serviceType);
          const status = statusPill(order.status);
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
                {order.status === "cancelled" && Number(order.cancellationFee) > 0 ? (
                  <small className="ac-row-fee">
                    {t("orders.cancellationFee", { values: { amount: money(order.cancellationFee, locale) } })}
                  </small>
                ) : null}
              </span>
              <span className="ac-pill" style={{ background: status.bg, color: status.color }}>
                {tx(status.label)}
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
