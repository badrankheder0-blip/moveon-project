"use client";

import { useMemo, useState } from "react";

import { useAccountText } from "@/app/components/account/AccountShell";
import { useMyInvoices, useMyOrders } from "@/app/components/account/data";
import { Icon } from "@/app/components/account/Icon";
import { IC, day, invoicePill, money, serviceOf } from "@/app/components/account/model";
import { fetchSigned, saveBlob } from "@/app/components/admin/office-files";
import { useApi } from "@/lib/api";
import { useI18n } from "@/lib/i18n/provider";

/**
 * The customer's invoices, once the office has sent them (drafts stay the
 * office's). Each downloads as the PDF the office sends.
 */
export default function AccountInvoicesPage() {
  const { locale } = useI18n();
  const tx = useAccountText();
  const { sdk } = useApi();
  const invoices = useMyInvoices();
  const [busy, setBusy] = useState("");
  const [failed, setFailed] = useState(false);

  const download = async (invoice: { id: string; number: string }) => {
    setBusy(invoice.id);
    setFailed(false);
    try {
      saveBlob(await fetchSigned(sdk, `/api/invoices/mine/${invoice.id}/pdf`), `Rechnung_${invoice.number}.pdf`);
    } catch {
      setFailed(true);
    } finally {
      setBusy("");
    }
  };
  const orders = useMyOrders();

  const serviceByOrder = useMemo(
    () => new Map((orders.data?.items ?? []).map((order) => [order.id, order.serviceType])),
    [orders.data],
  );
  const rows = invoices.data?.invoices ?? [];

  return (
    <>
      <h1 className="ac-h1">{tx("invoices")}</h1>
      <div className="ac-list">
        {invoices.isLoading ? <div className="ac-skel" style={{ height: 80, borderRadius: 0 }} /> : null}
        {rows.map((invoice, i) => {
          const pill = invoicePill(invoice.status);
          const type = serviceByOrder.get(invoice.orderId);
          return (
            <div key={invoice.id} className="ac-row" data-rv={String((i % 4) + 1)}>
              <span className="ac-row-ic is-grey">
                <Icon d={IC.doc} size={20} />
              </span>
              <span className="ac-row-t">
                <b dir="ltr">{invoice.number}</b>
                <small>
                  {type ? tx(serviceOf(type).name) : <span dir="ltr">{invoice.orderReference}</span>} · {day(invoice.issueDate, locale)}
                </small>
              </span>
              <span className="ac-pill" style={{ background: pill.bg, color: pill.color }}>
                {tx(pill.label)}
              </span>
              <b dir="ltr" className="ac-row-sum" style={{ fontWeight: 700 }}>
                {money(invoice.totalGross, locale)}
              </b>
              <button type="button" className="ac-dl" disabled={busy === invoice.id} onClick={() => void download(invoice)} aria-label={tx("downloadInvoice")} title={tx("downloadInvoice")} style={{ opacity: busy === invoice.id ? 0.5 : 1 }}>
                <Icon d={IC.download} size={16} sw={2} />
              </button>
            </div>
          );
        })}
        {failed ? <p className="ac-none" role="alert" style={{ color: "#b7122b" }}>{tx("invoiceDownloadFailed")}</p> : null}
        {invoices.isError ? (
          <p className="ac-none">
            {tx("loadFailed")}{" "}
            <button type="button" className="au-under" onClick={() => void invoices.refetch()}>
              {tx("retry")}
            </button>
          </p>
        ) : null}
        {!invoices.isLoading && !invoices.isError && rows.length === 0 ? <p className="ac-none">{tx("noInvoices")}</p> : null}
      </div>
    </>
  );
}
