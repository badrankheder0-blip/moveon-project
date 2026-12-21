"use client";

import { confirmDeadline, formatDeadline, paymentStageOf, publicHolidayOn, type Locale } from "@mon/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState, type ChangeEvent } from "react";

import { BookingSummary } from "@/app/components/account/BookingSummary";
import { useAccountText, useFlash } from "@/app/components/account/AccountShell";
import { fetchSigned, saveBlob } from "@/app/components/admin/office-files";
import { accountKeys, useMyClaims, useMyInvoices, useMyReviews } from "@/app/components/account/data";
import { Icon, Truck } from "@/app/components/account/Icon";
import {
  IC,
  RED,
  TIME_WINDOWS,
  claimPill,
  dateLocale,
  day,
  longDay,
  money,
  priceLines,
  serviceOf,
  statusPill,
  tabOf,
  todayIso,
  trackOf,
  truckIndex,
  windowOf,
  type AccountOrder,
} from "@/app/components/account/model";
import { ApiError, useApi } from "@/lib/api";
import { useI18n } from "@/lib/i18n/provider";
import { useLiveOrder } from "@/lib/live/useLiveData";
import { localName } from "@/lib/booking/lookups";
import { lineParams } from "@/lib/booking/line-params";
import { useSiteSettings } from "@/lib/site/useSiteSettings";
import { AvailabilityMonth } from "@/app/components/booking/AvailabilityCalendar";

/**
 * One booking, as the prototype's order page draws it: the status tracker,
 * the schedule, the addresses and the price, then what the customer can do —
 * ask for another date, open the invoice, cancel — and, once the job is done,
 * rate it and report damage.
 *
 * Everything shown is the server's: the price lines are the stored breakdown
 * (never recomputed here), the date-change request is the one the office
 * approves or declines in the dashboard, and the tracker follows the order's
 * live status.
 */
export default function AccountOrderPage() {
  const { id } = useParams<{ id: string }>();
  const { sdk } = useApi();
  const { locale, t } = useI18n();
  const tx = useAccountText();
  const say = useFlash();
  const queryClient = useQueryClient();
  const { confirmWithinHours } = useSiteSettings();

  const detail = useLiveOrder(id);
  const invoices = useMyInvoices();
  const order = (detail.data as AccountOrder | undefined) ?? null;

  const [cancelling, setCancelling] = useState(false);
  const [cancelPrompt, setCancelPrompt] = useState<{ fee: string; freeHours?: number; changed?: boolean } | null>(null);
  const [cancelClosed, setCancelClosed] = useState(false);
  const [downloadingQuote, setDownloadingQuote] = useState(false);
  const [paying, setPaying] = useState(false);
  const online = useQuery({
    queryKey: ["payments", "online", "config"],
    queryFn: () => sdk.http.get<{ enabled: boolean }>("/api/payments/online/config"),
    staleTime: 5 * 60_000,
  });
  // Back from Stripe: what the payment page said. The booking itself shows the
  // payment once Stripe's webhook has confirmed it.
  const [returned, setReturned] = useState<"success" | "cancelled" | null>(null);
  useEffect(() => {
    const answer = new URLSearchParams(window.location.search).get("payment");
    if (answer === "success" || answer === "cancelled") setReturned(answer);
  }, []);

  async function payOnline() {
    if (!order) return;
    setPaying(true);
    try {
      // Booked with other services: the deposit is one payment for all of them.
      const orderIds = order.bundle
        ? order.bundle.orders.filter((entry) => entry.status === "confirmed" || entry.status === "completed").map((entry) => entry.id).slice(0, 5)
        : [order.id];
      const { url } = await sdk.http.post<{ url: string | null }>("/api/payments/online/checkout", { orderIds: orderIds.length ? orderIds : [order.id], locale });
      if (url) window.location.assign(url);
      else setPaying(false);
    } catch {
      setPaying(false);
      say(tx("payOnlineFailed"));
    }
  }
  const [change, setChange] = useState<{ date: string; time: string; note: string; err: string; busy: boolean } | null>(null);

  const back = (
    <Link href={`/${locale}/konto/auftraege`} className="ac-back">
      <Icon d={IC.back} size={15} sw={2.2} flip />
      {tx("myOrders")}
    </Link>
  );

  if (detail.isLoading) {
    return (
      <>
        {back}
        <div className="ac-skel" style={{ height: 90, borderRadius: 14 }} />
        <div className="ac-skel" style={{ height: 170 }} />
        <div className="ac-skel" style={{ height: 320 }} />
      </>
    );
  }

  if (!order) {
    // Only a 404 means there is no such booking. Anything else (the server
    // failing, the network dropping) must not tell the customer it is gone.
    const missing = !detail.isError || (detail.error instanceof ApiError && detail.error.status === 404);
    return (
      <>
        {back}
        <p className="ac-none is-boxed">
          {missing ? (
            tx("notFound")
          ) : (
            <>
              {tx("loadFailed")}{" "}
              <button type="button" className="au-under" onClick={() => void detail.refetch()}>
                {tx("retry")}
              </button>
            </>
          )}
        </p>
      </>
    );
  }

  const today = todayIso();
  const service = serviceOf(order.serviceType);
  const confirmDue = confirmDeadline(order.createdAt, confirmWithinHours);
  const status = statusPill(order.status);
  const steps = trackOf(order, locale, tx("pending"), today);
  const at = truckIndex(steps);
  const upcoming = tabOf(order, today) === "up";
  const cancelAllowed = upcoming && !cancelClosed;
  const cancelledWithFee = order.status === "cancelled" && Number(order.cancellationFee) > 0;
  // After a cancellation: what was paid against the fee, so the customer knows whether money comes back.
  const settleC = order.status === "cancelled"
    ? Math.round((Number(order.paidAmount) || 0) * 100) - Math.round((Number(order.cancellationFee) || 0) * 100)
    : 0;
  // paidAmount is net of refunds; what came back already is shown beside it.
  const refundedC = Math.round((Number(order.refundedAmount) || 0) * 100);
  const cancelSettle =
    order.status !== "cancelled"
      ? ""
      : settleC === 0 && refundedC > 0
        ? t("orders.cancelRefunded", {
            values: { paid: money(((Number(order.paidAmount) || 0) + refundedC / 100).toFixed(2), locale), amount: money((refundedC / 100).toFixed(2), locale) },
          })
        : (Number(order.paidAmount) > 0 || cancelledWithFee) && settleC !== 0
          ? t(settleC > 0 ? "orders.cancelRefund" : "orders.cancelOpen", {
              values: { paid: money(order.paidAmount, locale), amount: money(Math.abs(settleC) / 100, locale) },
            })
          : "";
  const invoice = invoices.data?.invoices.find((entry) => entry.orderId === order.id) ?? null;

  // The latest date-change request decides the note under the title.
  const request = order.dateRequests?.[0] ?? null;
  const requestWhen = request
    ? tx("changeWhen", { date: day(request.requestedDate, locale), time: request.requestedTime ?? "" }).replace(/[,،]\s*$/, "")
    : "";
  const note =
    order.status === "cancelled"
      ? { text: tx("isCancelled"), bg: "#fff1f3" }
      : request?.status === "approved"
        ? { text: `${tx("changeOk")}: ${requestWhen}`, bg: "#e9f5ee" }
        : request?.status === "declined"
          ? { text: tx("changeNo"), bg: "#fff6f6" }
          : request
            ? { text: `${tx("changeNote")}: ${requestWhen}`, bg: "#f1f3f5" }
            : order.status === "quoted"
              ? // Still in review: by when the office has promised to confirm (Settings → Company);
                // once that time has passed, no promise of a day already gone.
                { text: confirmDue.getTime() > Date.now() ? tx("confirmBy", { deadline: formatDeadline(confirmDue, locale as Locale) }) : tx("stillChecking"), bg: "#f1f3f5" }
              : null;

  const slot = windowOf(order.scheduledTime);
  const days = [
    order.scheduledDate
      ? {
          name: tx(service.name),
          when: `${longDay(order.scheduledDate, locale)}${slot ? ` · \u2066${slot}\u2069` : ""}${order.status === "cancelled" ? ` · ${tx("stCancelled")}` : ""}`,
          icon: service.icon,
        }
      : null,
    order.scheduledSecondDate ? { name: tx(service.name), when: longDay(order.scheduledSecondDate, locale), icon: service.icon } : null,
  ].filter((entry): entry is { name: string; when: string; icon: string } => entry !== null);

  const address = [
    { label: order.destinationAddress ? tx("from") : tx("addrOnly"), value: order.originAddress, color: RED },
    ...(order.destinationAddress ? [{ label: tx("to"), value: order.destinationAddress, color: "#1d2220" }] : []),
  ];

  const bookedItems = (order.items ?? []).filter((item) => Number.isInteger(item.count) && item.count > 0);
  const byArea = order.serviceType === "moving" && (order.areaSqm ?? 0) > 0 && !bookedItems.length;
  const price = priceLines(order);
  // This booking's own PDF, always the one the dashboard prints: the same lines and amounts.
  const downloadableQuote = price.lines.length > 0;
  const confirmedOrDone = order.status === "confirmed" || order.status === "completed";
  const totalC = Math.round((Number(order.totalGross) || 0) * 100);
  const depositC = Math.round((Number(order.depositAmount) || 0) * 100);
  const paidC = Math.round((Number(order.paidAmount) || 0) * 100);
  const openC = Math.max(totalC - paidC, 0);
  // What is still to pay: the price, or after a cancellation the fee.
  const dueC = order.status === "cancelled" ? Math.max(Math.round((Number(order.cancellationFee) || 0) * 100) - paidC, 0) : openC;
  // A confirmed booking pays its deposit first. A combined booking pays one
  // deposit for all its services, under its own number: that is in its overview.
  const depositOpen = order.status === "confirmed" && depositC > paidC;
  const transferC = depositOpen ? (order.bundle ? 0 : depositC - paidC) : dueC;
  const eur = (c: number) => money((c / 100).toFixed(2), locale);
  // The same stages as the dashboard: confirmed, deposit received, paid in full.
  const stage = paymentStageOf(order);
  const payStage = stage === "paid" ? "stPaid" : stage === "deposit" ? "stDeposit" : null;
  const netC = Math.round((Number(order.price?.netAmount ?? order.netAmount) || 0) * 100);
  const numberTag = dateLocale(locale);
  const fmtParams = (params: Record<string, unknown>) => lineParams(params, locale);
  const lineLabel = (key: string, params: Record<string, unknown>) =>
    key === "line.custom" && params.label ? String(params.label) : t(`line.${key.replace(/^line\./, "")}`, { values: fmtParams(params) });
  const lineRate = (key: string, params: Record<string, unknown>) => {
    // A line from an accepted offer: its quantity and net unit price, as the offer listed them.
    const qty = Number(params.qty);
    const unitNet = Number(params.unitNet);
    if (params.qty !== undefined && Number.isFinite(qty) && Number.isFinite(unitNet)) return `${qty !== 1 ? `${qty} × ` : ""}${money(unitNet, locale)} (${tx("net")})`;
    if (key === "line.custom" || Object.keys(params).length === 0) return "";
    const caption = `line.${key.replace(/^line\./, "")}.caption`;
    const text = t(caption, { values: fmtParams(params) });
    return text === caption || /\{\w+\}/.test(text) ? "" : text;
  };

  function showCancellationError(caught: unknown) {
    if (caught instanceof ApiError && caught.code === "CANCELLATION_WINDOW_CLOSED") {
      setCancelPrompt(null);
      setCancelClosed(true);
      say(tx("cancelClosed"), true);
    } else {
      say(tx("errGeneric"), true);
    }
  }

  async function openCancellation() {
    if (!order || cancelling) return;
    setCancelling(true);
    try {
      setCancelPrompt(await sdk.orders.cancellationFee(order.id));
      setChange(null);
    } catch (caught) {
      showCancellationError(caught);
    } finally {
      setCancelling(false);
    }
  }

  async function cancel() {
    if (!order || !cancelPrompt || cancelling) return;
    setCancelling(true);
    try {
      await sdk.orders.cancel(order.id, undefined, cancelPrompt.fee);
      setCancelPrompt(null);
      say(tx("cancelledMsg"));
      await Promise.all([detail.refetch(), queryClient.invalidateQueries({ queryKey: ["orders"] })]);
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "CANCELLATION_FEE_CHANGED") {
        const current = caught.details as { fee: string };
        setCancelPrompt({ ...current, changed: true });
      } else {
        showCancellationError(caught);
      }
    } finally {
      setCancelling(false);
    }
  }

  async function downloadQuote() {
    if (!order) return;
    setDownloadingQuote(true);
    try {
      const file = await fetchSigned(sdk, `/api/orders/${order.id}/quote.pdf`);
      saveBlob(file, `${order.status === "cancelled" ? "Stornobestaetigung" : order.status === "confirmed" || order.status === "completed" ? "Auftragsbestaetigung" : "Angebot"}-${order.reference}.pdf`);
    } catch {
      say(tx("quoteDownloadFailed"), true);
    } finally {
      setDownloadingQuote(false);
    }
  }

  async function downloadInvoice(invoice: { id: string; number: string }) {
    try {
      const file = await fetchSigned(sdk, `/api/invoices/mine/${invoice.id}/pdf`);
      saveBlob(file, `Rechnung_${invoice.number}.pdf`);
    } catch {
      say(tx("invoiceDownloadFailed"), true);
    }
  }

  async function downloadOverview() {
    if (!order?.bundle) return;
    try {
      const file = await fetchSigned(sdk, `/api/orders/bundles/${order.bundle.id}/overview.pdf`);
      saveBlob(file, `Buchungsuebersicht-${order.bundle.reference}.pdf`);
    } catch {
      say(tx("quoteDownloadFailed"), true);
    }
  }

  async function sendChange() {
    if (!order || !change) return;
    if (!change.date || change.date <= today) {
      setChange({ ...change, err: tx("chooseDate") });
      return;
    }
    if (publicHolidayOn(change.date)) {
      setChange({ ...change, err: t("plan.error.publicHoliday") });
      return;
    }
    setChange({ ...change, busy: true, err: "" });
    try {
      await sdk.http.post(`/api/orders/${order.id}/date-change`, {
        date: change.date,
        time: change.time,
        ...(change.note.trim() ? { reason: change.note.trim() } : {}),
      });
      setChange(null);
      say(tx("changeSent"));
      await detail.refetch();
    } catch (caught) {
      let err = tx("errGeneric");
      if (caught instanceof ApiError) {
        if (caught.code === "SLOT_TAKEN") err = t("plan.error.publicHoliday");
        if (caught.status === 422) err = tx("chooseDate");
      }
      setChange({ ...change, busy: false, err });
    }
  }

  const currentWindow = slot;

  return (
    <>
      {back}

      <div className="ac-o-head">
        <div>
          <h1>{tx(service.name)}</h1>
          <small>
            <span dir="ltr">{order.reference}</span> · {tx("created")} {day(order.createdAt, locale)}
          </small>
        </div>
        <span className="ac-pill" style={payStage ? { background: "#eaf4ee", color: "#2f5e47" } : { background: status.bg, color: status.color }}>
          {tx(payStage ?? status.label)}
        </span>
      </div>

      {note ? (
        <p className="ac-note" style={{ background: note.bg }}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9.5" />
            <path d="M12 7.5v5.5M12 16.5h.01" />
          </svg>
          {note.text}
        </p>
      ) : null}
      {cancelledWithFee ? (
        <p className="ac-note" style={{ background: "#fff1f3" }}>
          {t("orders.cancellationFee", { values: { amount: money(order.cancellationFee, locale) } })}
        </p>
      ) : null}
      {cancelSettle ? (
        <p className="ac-note" style={{ background: "#fff1f3" }}>
          {cancelSettle}
        </p>
      ) : null}

      <div className="ac-track" data-rv="1">
        <b className="ac-label">{tx("tracking")}</b>
        <div className="ac-track-truck">
          <Truck position={at >= 0 ? `calc((100% + 8px) * ${at} / ${steps.length} + 17px)` : null} />
        </div>
        <ol className="ac-steps">
          {steps.map((step, i) => {
            const lit = step.done || step.current;
            return (
              <li key={step.label} aria-current={step.current ? "step" : undefined}>
                <span
                  className="ac-dot"
                  style={{
                    borderColor: lit ? RED : "#d6d9d1",
                    background: step.done ? RED : "#ffffff",
                    color: step.done ? "#ffffff" : step.current ? RED : "#a0a49c",
                    boxShadow: step.current ? "0 0 0 6px #d716351f" : "none",
                  }}
                >
                  <Icon d={step.icon} size={15} sw={2.4} />
                </span>
                {i < steps.length - 1 ? <span className="ac-line" style={{ background: step.lineOn ? RED : "#e3e5de" }} /> : null}
                <span>
                  <b style={{ color: lit ? "#1d2220" : "#686c65" }}>{tx(step.label)}</b>
                  <small>{step.sub}</small>
                </span>
              </li>
            );
          })}
        </ol>
      </div>

      <div className="ac-grid">
        <div className="ac-col">
          <div className="ac-card" style={{ gap: 12 }}>
            <b className="ac-label">{tx("schedule")}</b>
            {days.map((entry) => (
              <div className="ac-day" key={entry.when}>
                <span>
                  <Icon d={entry.icon} size={18} />
                </span>
                <span>
                  <b>{entry.name}</b>
                  <small>{entry.when}</small>
                </span>
              </div>
            ))}
            {days.length === 0 ? <small style={{ fontSize: 13, color: "#5b625e" }}>{tx("pending")}</small> : null}
          </div>
          <div className="ac-card" style={{ gap: 14 }}>
            <b className="ac-label">{tx("addresses")}</b>
            {address.map((entry) => (
              <div className="ac-addr" key={entry.label}>
                <span style={{ borderColor: entry.color }} />
                <span>
                  <small>{entry.label}</small>
                  <span dir="auto">{entry.value}</span>
                </span>
              </div>
            ))}
          </div>
          <BookingSummary order={order} />
          {bookedItems.length || byArea ? (
            <section className="ac-card" style={{ gap: 12 }} aria-label={t("plan.overview.inventory")}>
              <b className="ac-label">{t("plan.overview.inventory")}</b>
              {byArea ? (
                <div className="ac-line-item">
                  <bdi>{t("line.area.caption", { values: { sqm: String(order.areaSqm) } })}</bdi>
                </div>
              ) : (
                <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                  {bookedItems.map((item) => (
                    <li className="ac-line-item" key={item.id} style={{ overflowWrap: "anywhere" }}>
                      <bdi>{item.name && item.name !== item.id ? localName(item, locale) : t("plan.overview.items")}</bdi>
                      <bdi dir="ltr" style={{ flexShrink: 0 }}>× {item.count}</bdi>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : null}
        </div>

        <div className="ac-card" style={{ gap: 10 }}>
          <b className="ac-label">{tx("price")}</b>
          {price.lines.map((line, i) => (
            <div className="ac-line-item" key={`${line.key}-${i}`}>
              <span>
                <span>{lineLabel(line.key, line.params)}</span>
                {/* The prototype's rates were English and set LTR; ours are in the page's language. */}
                {lineRate(line.key, line.params) ? <small dir="auto">{lineRate(line.key, line.params)}</small> : null}
              </span>
              <b dir="ltr">{money(line.gross, locale)}</b>
            </div>
          ))}
          {!price.includesVat ? (
            <div className="ac-line-item">
              <span>
                <span>{t("calc.vat", { values: { rate: order.vatRate } })}</span>
              </span>
              <b dir="ltr">{money(order.vatAmount, locale)}</b>
            </div>
          ) : null}
          {price.discount ? (
            <div className="ac-disc">
              <span>
                {tx("discount")}
                {price.discount.code ? ` · ${price.discount.code}` : ""}
              </span>
              <b dir="ltr">−{money(price.discount.gross, locale)}</b>
            </div>
          ) : null}
          {/* After a cancellation the price is history, not something to pay. */}
          <div className="ac-total" style={order.status === "cancelled" ? { color: "#5b625e" } : undefined}>
            <b>{tx(order.status === "cancelled" ? "totalBefore" : "total")}</b>
            <b dir="ltr" style={order.status === "cancelled" ? { color: "#5b625e", textDecoration: "line-through" } : undefined}>
              {money(order.totalGross, locale)}
            </b>
          </div>
          {price.includesVat ? (
            <small className="ac-vat">
              {tx("net")} <span dir="ltr">{eur(netC)}</span> · {tx("vatIncl", { rate: Number.parseFloat(order.vatRate).toLocaleString(numberTag) })} · <span dir="ltr">{money(order.vatAmount, locale)}</span>
            </small>
          ) : null}
          {order.status !== "cancelled" && (depositC > 0 || paidC > 0) ? (
            <div className="ac-paybox" data-testid="pay-summary">
              {depositC > 0 ? (
                <div className="ac-line-item">
                  <span>
                    <span>{tx(order.bundle ? "depositShare" : "depositLabel")}</span>
                    {!confirmedOrDone ? <small>{tx("depositAfterConfirm")}</small> : null}
                  </span>
                  <b dir="ltr">{eur(depositC)}</b>
                </div>
              ) : null}
              <div className="ac-line-item">
                <span>
                  <span>{tx("paidSoFar")}</span>
                </span>
                <b dir="ltr" style={{ color: paidC > 0 ? "#2f6b4c" : undefined }}>{eur(paidC)}</b>
              </div>
              <div className="ac-line-item">
                <span>
                  <span>
                    <b>{tx("stillOpen")}</b>
                  </span>
                </span>
                <b dir="ltr">{eur(openC)}</b>
              </div>
            </div>
          ) : null}
          {order.payByTransfer && transferC > 0 ? (
            <div className="ac-paybox" data-testid="pay-transfer">
              <b style={{ fontSize: 13 }}>{tx("transferTitle")}</b>
              {(
                [
                  [depositOpen ? tx("depositLabel") : tx("transferAmount"), eur(transferC)],
                  [tx("transferHolder"), order.payByTransfer.holder],
                  ["IBAN", order.payByTransfer.iban],
                  ...(order.payByTransfer.bic ? [["BIC", order.payByTransfer.bic]] : []),
                  ...(order.payByTransfer.bank ? [[tx("transferBank"), order.payByTransfer.bank]] : []),
                  [tx("transferRef"), order.payByTransfer.reference],
                ] as [string, string][]
              ).map(([name, value]) => (
                <div key={name} className="ac-line-item">
                  <span>
                    <span>{name}</span>
                  </span>
                  <b dir="ltr" style={{ userSelect: "all" }}>{value}</b>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      {returned ? (
        <p className="ac-flash" role="status">{tx(returned === "success" ? "payReturnedOk" : "payReturnedCancelled")}</p>
      ) : null}

      {upcoming || invoice || downloadableQuote || payable(order, online.data?.enabled) ? (
        <div className="ac-actions">
          {payable(order, online.data?.enabled) ? (
            <button type="button" className="ac-act is-red" disabled={paying} onClick={() => void payOnline()}>
              {tx(Number(order.paidAmount ?? 0) === 0 && Number(order.depositAmount ?? 0) > 0 ? "payDeposit" : "payOnline")}
            </button>
          ) : null}
          {upcoming ? (
            <button
              type="button"
              className="ac-act is-red"
              onClick={() => {
                setCancelPrompt(null);
                setChange({
                  // The booked day when still ahead; else nothing picked yet (a pre-chosen day might be closed).
                  date: order.scheduledDate && order.scheduledDate > today ? order.scheduledDate : "",
                  time: TIME_WINDOWS.includes(currentWindow) ? currentWindow : TIME_WINDOWS[0]!,
                  note: "",
                  err: "",
                  busy: false,
                });
              }}
            >
              <Icon d={IC.calendar} size={16} sw={1.9} />
              {tx("changeDate")}
            </button>
          ) : null}
          {invoice ? (
            <button type="button" className="ac-act" onClick={() => void downloadInvoice(invoice)}>
              <Icon d={IC.doc} size={16} sw={1.9} />
              {tx("downloadInvoice")}
            </button>
          ) : null}
          {downloadableQuote ? (
            <button type="button" className="ac-act" disabled={downloadingQuote} onClick={() => void downloadQuote()}>
              <Icon d={IC.download} size={16} sw={1.9} />
              {tx(order.status === "cancelled" ? "downloadCancellation" : confirmedOrDone ? "downloadConfirmation" : "downloadQuote")}
            </button>
          ) : null}
          {order.bundle ? (
            <button type="button" className="ac-act" onClick={() => void downloadOverview()}>
              <Icon d={IC.download} size={16} sw={1.9} />
              {tx("downloadOverview", { r: order.bundle.reference })}
            </button>
          ) : null}
          {withdrawable(order) ? (
            // The withdrawal function (§ 356a BGB): during the 14 days after
            // booking, one click away from the booking itself.
            <Link className="ac-act" href={`/${locale}/widerruf?ref=${encodeURIComponent(order.reference)}`}>
              {tx("withdraw")}
            </Link>
          ) : null}
          {cancelAllowed ? (
            <button type="button" className="ac-act is-cancel" disabled={cancelling || cancelPrompt !== null} onClick={() => void openCancellation()}>
              {tx("cancelBooking")}
            </button>
          ) : null}
        </div>
      ) : null}

      {cancelAllowed && cancelPrompt ? (
        <section className="ac-panel is-red" aria-labelledby="cancel-title">
          <div className="ac-panel-head">
            <h2 id="cancel-title" className="ac-panel-title">{tx("cancelBooking")}</h2>
            {cancelPrompt.changed ? <p role="alert">{tx("cancelFeeChanged")}</p> : null}
            <p>
              {Number(cancelPrompt.fee) > 0
                ? tx("confirmCancelWithFee", { amount: money(cancelPrompt.fee, locale), hours: String(cancelPrompt.freeHours ?? 48) })
                : tx("confirmCancelFree")}
            </p>
          </div>
          <div className="ac-btns">
            <button type="button" className="ac-btn-line" disabled={cancelling} autoFocus onClick={() => setCancelPrompt(null)}>
              {tx("keepBooking")}
            </button>
            <button type="button" className="ac-btn-red" disabled={cancelling} onClick={() => void cancel()}>
              {Number(cancelPrompt.fee) > 0
                ? tx("cancelAcceptFee", { amount: money(cancelPrompt.fee, locale) })
                : t("orders.cancelConfirm")}
            </button>
          </div>
        </section>
      ) : null}

      {change ? (
        <div className="ac-panel is-red">
          <b className="ac-panel-title">{tx("changeTitle")}</b>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {/* The booking calendar, so a closed day cannot be asked for; a two-day job needs its next day open too. */}
            <span role="group" aria-label={tx("newDate")} className="ac-fl" style={{ maxWidth: 380 }}>
              {tx("newDate")}
              <AvailabilityMonth value={change.date} twoDays={Boolean(order.scheduledSecondDate)} onChange={(iso) => setChange({ ...change, date: iso, err: "" })} />
            </span>
            <label className="ac-fl" style={{ maxWidth: 380 }}>
              {tx("timeWindow")}
              <select dir="ltr" value={change.time} onChange={(event) => setChange({ ...change, time: event.target.value, err: "" })}>
                {TIME_WINDOWS.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="ac-fl">
            {tx("noteForTeam")}
            <textarea rows={3} maxLength={1000} value={change.note} onChange={(event) => setChange({ ...change, note: event.target.value })} />
          </label>
          {change.err ? <p role="alert" className="ac-err">{change.err}</p> : null}
          <div className="ac-btns">
            <button type="button" className="ac-btn-red" disabled={change.busy} onClick={() => void sendChange()}>
              {tx("sendRequest")}
            </button>
            <button type="button" className="ac-btn-line" onClick={() => setChange(null)}>
              {tx("cancel")}
            </button>
          </div>
        </div>
      ) : null}

      {order.status === "completed" ? <ReviewCard orderId={order.id} /> : null}
      {order.status === "completed" || order.status === "confirmed" ? <DamageCard orderId={order.id} /> : null}
    </>
  );
}

// ── "How did we do?" ─────────────────────────────────────────────────────

function ReviewCard({ orderId }: { orderId: string }) {
  const { sdk } = useApi();
  const tx = useAccountText();
  const say = useFlash();
  const queryClient = useQueryClient();
  const reviews = useMyReviews();

  const [stars, setStars] = useState(0);
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const mine = reviews.data?.items.find((item) => item.orderId === orderId) ?? null;

  async function send() {
    if (!stars) return setErr(tx("rvNeedStars"));
    if (text.trim().length < 3) return setErr(tx("rvNeedText"));
    setBusy(true);
    setErr("");
    try {
      await sdk.http.post("/api/reviews", { orderId, rating: stars, comment: text.trim() });
      say(tx("rvThanks"));
      await queryClient.invalidateQueries({ queryKey: accountKeys.reviews });
    } catch (caught) {
      setErr(caught instanceof ApiError && caught.code === "RATE_LIMITED" ? tx("errRate") : tx("errGeneric"));
    } finally {
      setBusy(false);
    }
  }

  if (reviews.isLoading) return null;

  const pill = mine?.isPublished
    ? { label: tx("rvPub"), bg: "#e9f5ee", fg: "#2f6b4c" }
    : mine?.hiddenAt
      ? { label: tx("rvHidden"), bg: "#f1f3f5", fg: "#4a514d" }
      : { label: tx("rvWait"), bg: "#f1f3f5", fg: "#4a514d" };

  return (
    <div className="ac-panel" id="review">
      <div className="ac-panel-head">
        <b className="ac-panel-title">{tx("rvTitle")}</b>
        <p>{tx("rvSub")}</p>
      </div>

      {mine ? (
        <div className="ac-myrv">
          <div>
            <span style={{ display: "flex", gap: 2 }} role="img" aria-label={`${mine.rating}/5`}>
              {[1, 2, 3, 4, 5].map((n) => (
                <Icon key={n} d={IC.star} size={18} fill={n <= mine.rating ? "#ffcb08" : "#d9dcd4"} />
              ))}
            </span>
            <span className="ac-pill" style={{ background: pill.bg, color: pill.fg }}>
              {pill.label}
            </span>
          </div>
          {mine.comment ? <p>{mine.comment}</p> : null}
          {mine.adminReply ? (
            <div className="ac-reply">
              <b>{tx("rvReply")}</b>
              <span dir="auto">{mine.adminReply}</span>
            </div>
          ) : null}
        </div>
      ) : (
        <>
          <div className="ac-stars" role="radiogroup" aria-label={tx("rvTitle")}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={stars === n}
                aria-label={String(n)}
                className={n <= stars ? "is-on" : undefined}
                onClick={() => {
                  setStars(n);
                  setErr("");
                }}
              >
                <Icon d={IC.star} size={30} fill="currentColor" />
              </button>
            ))}
          </div>
          <textarea
            className="ac-textarea"
            rows={3}
            maxLength={2000}
            value={text}
            placeholder={tx("rvPh")}
            onChange={(event) => {
              setText(event.target.value);
              setErr("");
            }}
          />
          {err ? <p role="alert" className="ac-err">{err}</p> : null}
          <div style={{ display: "flex" }}>
            <button type="button" className="ac-btn-red" disabled={busy} onClick={() => void send()}>
              {tx("rvSend")}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

// ── "Something damaged?" ─────────────────────────────────────────────────

/** Large phone photos are scaled to 1600px JPEG before upload, as the prototype scales them. */
async function shrink(file: File): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * k);
    canvas.height = Math.round(bitmap.height * k);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
    return blob ?? file;
  } catch {
    return file;
  }
}

function DamageCard({ orderId }: { orderId: string }) {
  const { sdk } = useApi();
  const { locale } = useI18n();
  const tx = useAccountText();
  const say = useFlash();
  const queryClient = useQueryClient();
  const claims = useMyClaims();

  // Photos are offered only where the API can store them.
  const uploads = useQuery({
    queryKey: ["account", "claim-photos"],
    queryFn: () => sdk.http.get<{ enabled: boolean }>("/api/claims/photos"),
    staleTime: 10 * 60_000,
  });

  const [form, setForm] = useState<{ item: string; desc: string; photos: string[]; err: string; busy: boolean; uploading: boolean } | null>(null);

  const mine = (claims.data?.claims ?? []).filter((claim) => claim.orderId === orderId);

  async function addPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !form) return;
    setForm({ ...form, uploading: true, err: "" });
    try {
      const body = new FormData();
      body.append("file", await shrink(file), "photo.jpg");
      const { url } = await sdk.http.post<{ url: string }>("/api/claims/photos", body, { timeoutMs: 60_000 });
      setForm((current) => (current ? { ...current, photos: [...current.photos, url].slice(0, 4), uploading: false } : current));
    } catch {
      setForm((current) => (current ? { ...current, uploading: false, err: tx("dmPhotoFail") } : current));
    }
  }

  async function send() {
    if (!form) return;
    if (!form.item.trim() || !form.desc.trim()) {
      setForm({ ...form, err: tx("dmNeed") });
      return;
    }
    setForm({ ...form, busy: true, err: "" });
    try {
      await sdk.http.post("/api/claims", {
        orderId,
        item: form.item.trim(),
        description: form.desc.trim(),
        ...(form.photos.length ? { photos: form.photos } : {}),
      });
      setForm(null);
      say(tx("dmSent"));
      await queryClient.invalidateQueries({ queryKey: accountKeys.claims });
    } catch (caught) {
      setForm((current) =>
        current ? { ...current, busy: false, err: caught instanceof ApiError && caught.code === "RATE_LIMITED" ? tx("errRate") : tx("errGeneric") } : current,
      );
    }
  }

  return (
    <div className="ac-panel">
      <div className="ac-dm-head">
        <div>
          <b className="ac-panel-title">{tx("dmTitle")}</b>
          <p>{tx("dmSub")}</p>
        </div>
        {!form ? (
          <button type="button" className="ac-dm-open" onClick={() => setForm({ item: "", desc: "", photos: [], err: "", busy: false, uploading: false })}>
            <Icon d={IC.shield} size={16} sw={1.9} />
            {tx("dmOpen")}
          </button>
        ) : null}
      </div>

      {mine.length ? (
        <div className="ac-claims">
          {mine.map((claim) => {
            const pill = claimPill(claim.status);
            return (
              <div className="ac-claim" key={claim.id}>
                <span>
                  <b>{claim.item}</b>
                  <small>
                    {tx("dmReported")} {day(claim.createdAt, locale)}
                  </small>
                </span>
                <span className="ac-pill" style={{ background: pill.bg, color: pill.color }}>
                  {tx(pill.label)}
                </span>
              </div>
            );
          })}
        </div>
      ) : null}

      {form ? (
        <>
          <label className="ac-fl">
            {tx("dmItem")}
            <input value={form.item} maxLength={200} dir="auto" onChange={(event) => setForm({ ...form, item: event.target.value, err: "" })} />
          </label>
          <label className="ac-fl">
            {tx("dmDesc")}
            <textarea rows={3} maxLength={4000} value={form.desc} onChange={(event) => setForm({ ...form, desc: event.target.value, err: "" })} />
          </label>
          {uploads.data?.enabled ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
              <span style={{ fontSize: 12.5, fontWeight: 600 }}>{tx("dmPhotos")}</span>
              <div className="ac-photos">
                {form.photos.map((url, i) => (
                  <span className="ac-photo" key={url}>
                    <img src={url} alt="" />
                    <button
                      type="button"
                      aria-label={tx("remove")}
                      onClick={() => setForm({ ...form, photos: form.photos.filter((_, j) => j !== i) })}
                    >
                      <Icon d={IC.close} size={12} sw={2.6} />
                    </button>
                  </span>
                ))}
                {form.photos.length < 4 ? (
                  <label className="ac-addphoto" aria-busy={form.uploading}>
                    <Icon d={IC.camera} size={20} sw={1.9} />
                    {form.uploading ? tx("loading") : tx("dmAddPhoto")}
                    <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" disabled={form.uploading} onChange={(event) => void addPhoto(event)} />
                  </label>
                ) : null}
              </div>
            </div>
          ) : null}
          {form.err ? <p role="alert" className="ac-err">{form.err}</p> : null}
          <div className="ac-btns">
            <button type="button" className="ac-btn-red" disabled={form.busy || form.uploading} onClick={() => void send()}>
              {tx("dmSend")}
            </button>
            <button type="button" className="ac-btn-line" onClick={() => setForm(null)}>
              {tx("cancel")}
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}

/** Within the 14-day withdrawal period after booking, and not already ended. */
function withdrawable(order: AccountOrder): boolean {
  if (order.status === "cancelled" || order.status === "completed") return false;
  const booked = new Date(order.createdAt).getTime();
  return Number.isFinite(booked) && Date.now() - booked <= 15 * 86_400_000;
}

/** Something is still open on the booking and the business takes online payment. */
function payable(order: AccountOrder, enabled: boolean | undefined): boolean {
  // Once the office has confirmed the booking.
  if (!enabled || (order.status !== "confirmed" && order.status !== "completed")) return false;
  return Number(order.totalGross) - Number(order.paidAmount ?? 0) > 0.004;
}
