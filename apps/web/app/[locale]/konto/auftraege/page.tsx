"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { useAccountText } from "@/app/components/account/AccountShell";
import { useMyBookingRequests, useMyOrders, type MyBookingRequest } from "@/app/components/account/data";
import { Icon } from "@/app/components/account/Icon";
import { IC, day, money, serviceOf, statusPill, tabOf, type Tab } from "@/app/components/account/model";
import { useI18n } from "@/lib/i18n/provider";

const REQUEST_LABEL = {
  request: "stNew",
  visit: "requestVisit",
  sent: "requestSent",
  accepted: "requestAccepted",
  declined: "requestDeclined",
} as const;

function requestTab(request: MyBookingRequest): Tab {
  if (request.status === "declined") return "can";
  if (request.status === "accepted") return "past";
  return "up";
}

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

      <div className="ac-list">
        {loading ? <div className="ac-skel" style={{ height: 80, borderRadius: 0 }} /> : null}
        {rows.map((row, i) => {
          if (row.kind === "request") {
            const { request } = row;
            return (
              <div key={request.id} className="ac-row" data-rv={String((i % 4) + 1)}>
                <span className="ac-row-ic is-grey"><Icon d={IC.doc} size={20} /></span>
                <span className="ac-row-t">
                  <b>{tx("bookingRequest")}{request.company ? ` · ${request.company}` : ""}</b>
                  <small>
                    <bdi>{request.reference}</bdi> · {day(row.date, locale)}
                    {request.status === "sent" && request.number !== request.reference ? <> · <bdi>{request.number}</bdi></> : null}
                  </small>
                </span>
                <span className="ac-pill" style={{ background: "#f1f3f5", color: "#4a514d" }}>
                  {tx(REQUEST_LABEL[request.status] ?? "stNew")}
                </span>
                {request.totalGross !== null ? <b dir="ltr" className="ac-row-sum">{money(request.totalGross, locale)}</b> : null}
                {request.orderId ? (
                  <Link href={`/${locale}/konto/auftraege/${request.orderId}`} aria-label={tx("tracking")}>
                    <Icon d={IC.chevron} size={16} sw={2.2} color="#a0a49c" flip />
                  </Link>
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
